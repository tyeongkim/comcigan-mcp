import iconv from 'iconv-lite';

const BASE_URL = 'http://comci.net:4082';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

const RegExes = {
  MainRoute: /(?<=\.\/)\d+(?=\?\d+l)/,
  SearchRoute: /(?<=\?)\d+(?=l)/,
  TimetableRoute: /(?<=')\d+(?=_')/,
  TeacherCode: /(?<=성명=Q성명\(자료\.자료)\d+/,
  OriginalCode: /(?<=원자료=Q자료\(자료\.자료)\d+/,
  DayCode: /(?<=일일자료=Q자료\(자료\.자료)\d+/,
  SubjectCode: /(?<=자료\.자료)\d+(?=\[sb\])/,
  WhiteSpace: /\0+$/,
};

interface RouteData {
  mainRoute: string;
  searchRoute: string;
  timetableRoute: string;
  teacherCode: string;
  originalCode: string;
  dayCode: string;
  subjectCode: string;
}

export interface School {
  code: number;
  name: string;
  region: string;
}

export interface TimetableEntry {
  subject: string;
  teacher: string;
  changed: boolean;
  originalSubject?: string;
  originalTeacher?: string;
}

export interface ClassTimetable {
  grade: number;
  class: number;
  days: Record<string, TimetableEntry[]>;
}

const WEEKDAYS = ['월', '화', '수', '목', '금'] as const;

let cachedRouteData: RouteData | null = null;
let cacheDate = 0;

async function fetchPage(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return iconv.decode(buf, 'euc-kr');
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  return res.text();
}

function parseResponse<T = Record<string, unknown>>(str: string): T {
  return JSON.parse(str.replace(RegExes.WhiteSpace, ''));
}

async function getRouteData(): Promise<RouteData> {
  const today = new Date().getDate();
  if (cachedRouteData && cacheDate === today) return cachedRouteData;

  const html = await fetchPage(`${BASE_URL}/st`);

  const extract = (regex: RegExp, name: string): string => {
    const match = regex.exec(html);
    if (!match) throw new Error(`Failed to extract ${name} from comcigan page`);
    return match[0];
  };

  cachedRouteData = {
    mainRoute: extract(RegExes.MainRoute, 'mainRoute'),
    searchRoute: extract(RegExes.SearchRoute, 'searchRoute'),
    timetableRoute: extract(RegExes.TimetableRoute, 'timetableRoute'),
    teacherCode: extract(RegExes.TeacherCode, 'teacherCode'),
    originalCode: extract(RegExes.OriginalCode, 'originalCode'),
    dayCode: extract(RegExes.DayCode, 'dayCode'),
    subjectCode: extract(RegExes.SubjectCode, 'subjectCode'),
  };
  cacheDate = today;
  return cachedRouteData;
}

function encodeEUCKR(str: string): string {
  return [...iconv.encode(str, 'euc-kr')]
    .map((v) => `%${v.toString(16).toUpperCase().padStart(2, '0')}`)
    .join('');
}

interface CellValue {
  code: number;
  changed: boolean;
}

function parseCellValue(val: unknown): CellValue {
  if (typeof val === 'number') {
    return { code: val, changed: false };
  }
  if (typeof val === 'string') {
    if (val.startsWith('>')) {
      return { code: Number.parseInt(val.slice(1), 10) || 0, changed: true };
    }

    return { code: Number.parseInt(val, 10) || 0, changed: false };
  }

  return { code: 0, changed: false };
}

export async function searchSchool(keyword: string): Promise<School[]> {
  const { mainRoute, searchRoute } = await getRouteData();
  const url = `${BASE_URL}/${mainRoute}?${searchRoute}l${encodeEUCKR(keyword)}`;
  const text = await fetchText(url);
  const data = parseResponse<{
    학교검색: [number, string, string, number][];
  }>(text);

  return data.학교검색.map(([, region, name, code]) => ({
    code,
    name,
    region,
  }));
}

export async function getTimetable(
  schoolCode: number,
  grade?: number,
  classNum?: number,
): Promise<ClassTimetable[]> {
  const routes = await getRouteData();
  const encoded = Buffer.from(
    `${routes.timetableRoute}_${schoolCode}_0_1`,
  ).toString('base64');
  const url = `${BASE_URL}/${routes.mainRoute}_T?${encoded}`;
  const text = await fetchText(url);

  if (text.length < 18) {
    throw new Error('시간표 데이터를 찾을 수 없습니다.');
  }

  const data = parseResponse<Record<string, unknown>>(text);

  const teachers = (data[`자료${routes.teacherCode}`] ?? []) as Array<string>;
  const subjects = (data[`자료${routes.subjectCode}`] ?? []) as Array<string>;
  const classCount = (data.학급수 ?? []) as Array<number>;
  const now = (data[`자료${routes.dayCode}`] ?? []) as Array<
    Array<Array<Array<unknown>>>
  >;
  const original = (data[`자료${routes.originalCode}`] ?? []) as Array<
    Array<Array<Array<unknown>>>
  >;

  const teachersLen =
    teachers.length > 1 ? Math.floor(Math.log10(teachers.length - 1)) + 1 : 1;
  const divisor = 10 ** (teachersLen + 1);
  const modulus = 10 ** teachersLen;

  const getSubject = (code: number): string =>
    code ? (subjects[Math.floor(code / divisor)] ?? '') : '';
  const getTeacher = (code: number): string =>
    code ? (teachers[code % modulus] ?? '') : '';

  const results: Array<ClassTimetable> = [];

  const gradeStart = grade ?? 1;
  const gradeEnd = grade ?? 3;

  for (let g = gradeStart; g <= gradeEnd; g++) {
    const gradeData = now[g];
    if (!gradeData) continue;
    const maxClass = classCount[g] ?? 0;
    const classStart = classNum ?? 1;
    const classEnd = classNum ?? maxClass;

    for (let c = classStart; c <= classEnd; c++) {
      const classData = gradeData[c];
      if (!classData) continue;

      const days: Record<string, Array<TimetableEntry>> = {};

      for (let d = 1; d <= 5; d++) {
        const dayEntries: Array<TimetableEntry> = [];
        const dayData = classData[d];
        if (!dayData) continue;

        const periodCount = dayData.length;
        for (let p = 1; p < periodCount; p++) {
          const nowCell = parseCellValue(dayData[p]);
          const origCell = parseCellValue(original[g]?.[c]?.[d]?.[p]);

          if (nowCell.code === 0) continue;

          const changed = nowCell.changed || nowCell.code !== origCell.code;
          const entry: TimetableEntry = {
            subject: getSubject(nowCell.code),
            teacher: getTeacher(nowCell.code),
            changed,
          };

          if (changed && origCell.code > 0) {
            entry.originalSubject = getSubject(origCell.code);
            entry.originalTeacher = getTeacher(origCell.code);
          }

          dayEntries.push(entry);
        }

        const weekday = WEEKDAYS[d - 1];
        if (weekday) days[weekday] = dayEntries;
      }

      results.push({ grade: g, class: c, days });
    }
  }

  return results;
}
