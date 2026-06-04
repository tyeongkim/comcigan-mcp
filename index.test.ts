import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { getTimetable, searchSchool } from './src/comcigan.js';

// --- Mock data ---

const MOCK_PAGE_SOURCE = `
<script language='JavaScript'>
function school_ra(sc){$.ajax({ url:'./36179?17384l'+sc});}
function sc_data(sc,sc2,r,nw){var sc3='./36179?'+btoa(s7+'_'+da1+'_'+r);
sc_data('73629_',sc,r,'0');}
var 성명=Q성명(자료.자료446);
var 원자료=Q자료(자료.자료481);
var 일일자료=Q자료(자료.자료147);
자료.자료492[sb]
</script>
`;

const MOCK_SEARCH_RESPONSE = JSON.stringify({
  학교검색: [
    [1, '서울', '서울고등학교', 75444],
    [2, '서울', '서울중학교', 75445],
  ],
});

const MOCK_TIMETABLE_RESPONSE = JSON.stringify({
  학급수: [0, 3, 3, 3],
  자료446: ['', '김교사', '이교사', '박교사'],
  자료492: ['', '수학', '영어', '국어', '과학', '체육'],
  자료147: [
    null,
    [
      null,
      [
        null,
        [null, 301, 502, 201, 0, 0],
        [null, 502, 301, 0, 0, 0],
        [null, 201, 301, 502, 0, 0],
        [null, 301, 201, 502, 0, 0],
        [null, 502, 301, 201, 0, 0],
      ],
    ],
  ],
  자료481: [
    null,
    [
      null,
      [
        null,
        [null, 301, 502, 201, 0, 0],
        [null, 502, 301, 0, 0, 0],
        [null, 201, 301, 502, 0, 0],
        [null, 301, 201, 502, 0, 0],
        [null, 502, 301, 201, 0, 0],
      ],
    ],
  ],
});

const MOCK_TIMETABLE_CHANGED_RESPONSE = JSON.stringify({
  학급수: [0, 2, 0, 0],
  자료446: ['', '김교사', '이교사', '박교사'],
  자료492: ['', '수학', '영어', '국어', '과학'],
  자료147: [
    null,
    [
      null,
      [
        null,
        [null, '>301', 502, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
      ],
    ],
  ],
  자료481: [
    null,
    [
      null,
      [
        null,
        [null, 201, 502, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
        [null, 0, 0, 0, 0, 0],
      ],
    ],
  ],
});

// --- Fetch mock setup ---

let fetchCallLog: Array<string> = [];
let fetchResponses: Map<string, { body: string; encoding?: string }> =
  new Map();

// Properly mock fetch to handle both arrayBuffer and text responses
function setupFetchMock(): void {
  fetchCallLog = [];
  fetchResponses = new Map();

  const iconv = require('iconv-lite');

  globalThis.fetch = mock(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString();
    fetchCallLog.push(url);

    const matched = [...fetchResponses.entries()].find(([pattern]) =>
      url.includes(pattern),
    );

    if (!matched) {
      return new Response('', { status: 404 });
    }

    const [, config] = matched;

    if (config.encoding === 'euc-kr') {
      const encoded: Buffer = iconv.encode(config.body, 'euc-kr');

      return new Response(encoded, { status: 200 });
    }

    return new Response(config.body, { status: 200 });
  }) as unknown as typeof fetch;
}

// --- Tests ---

describe('comcigan API', () => {
  beforeEach(() => {
    // Reset module-level cache by re-importing would be complex,
    // so we just set up fresh mocks each time
    setupFetchMock();
  });

  describe('searchSchool', () => {
    test('학교 이름으로 검색하면 학교 목록을 반환한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('?17384l', { body: MOCK_SEARCH_RESPONSE });

      const results = await searchSchool('서울');

      expect(results).toHaveLength(2);
      expect(results[0]).toEqual({
        code: 75444,
        name: '서울고등학교',
        region: '서울',
      });
      expect(results[1]).toEqual({
        code: 75445,
        name: '서울중학교',
        region: '서울',
      });
    });

    test('검색 결과가 없으면 빈 배열을 반환한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('?17384l', {
        body: JSON.stringify({ 학교검색: [] }),
      });

      const results = await searchSchool('없는학교');

      expect(results).toEqual([]);
    });
  });

  describe('getTimetable', () => {
    test('학교 코드로 시간표를 조회한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('_T?', { body: MOCK_TIMETABLE_RESPONSE });

      const results = await getTimetable(75444, 1, 1);

      expect(results).toHaveLength(1);
      expect(results[0]?.grade).toBe(1);
      expect(results[0]?.class).toBe(1);
      expect(results[0]?.days).toBeDefined();

      // 월요일 시간표 확인
      const monday = results[0]?.days.월;
      expect(monday).toBeDefined();
      expect(monday?.length).toBeGreaterThan(0);

      // 각 항목에 subject, teacher, changed 필드가 있는지 확인
      for (const entry of monday ?? []) {
        expect(entry).toHaveProperty('subject');
        expect(entry).toHaveProperty('teacher');
        expect(entry).toHaveProperty('changed');
      }
    });

    test('변경된 시간표가 있으면 changed=true와 원래 정보를 포함한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('_T?', {
        body: MOCK_TIMETABLE_CHANGED_RESPONSE,
      });

      const results = await getTimetable(75444, 1, 1);
      const monday = results[0]?.days.월;

      const changedEntry = monday?.find((e) => e.changed);
      expect(changedEntry).toBeDefined();
      if (changedEntry) {
        expect(changedEntry.originalSubject).toBeDefined();
        expect(changedEntry.originalTeacher).toBeDefined();
      }
    });

    test('">" 접두사가 있는 셀은 변경된 시간표로 인식한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('_T?', {
        body: MOCK_TIMETABLE_CHANGED_RESPONSE,
      });

      const results = await getTimetable(75444, 1, 1);
      const monday = results[0]?.days.월;

      expect(monday).toBeDefined();
      expect(monday?.[0]?.changed).toBe(true);
      expect(monday?.[0]?.subject).toBe('국어');
      expect(monday?.[0]?.teacher).toBe('김교사');
      expect(monday?.[0]?.originalSubject).toBe('영어');
      expect(monday?.[0]?.originalTeacher).toBe('김교사');
    });

    test('데이터가 없으면 에러를 던진다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('_T?', { body: '' });

      expect(getTimetable(99999, 1, 1)).rejects.toThrow(
        '시간표 데이터를 찾을 수 없습니다.',
      );
    });

    test('학년/반 미지정시 전체 데이터를 반환한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('_T?', { body: MOCK_TIMETABLE_RESPONSE });

      const results = await getTimetable(75444);

      // 1학년 1반만 mock 데이터에 있으므로 1개
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results[0]?.grade).toBe(1);
      expect(results[0]?.class).toBe(1);
    });
  });

  describe('route data parsing', () => {
    test('컴시간 페이지에서 추출한 라우트 데이터로 올바른 URL을 구성한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('?17384l', { body: MOCK_SEARCH_RESPONSE });

      await searchSchool('테스트');

      // 검색 URL에 mainRoute(36179)와 searchRoute(17384)가 포함되어야 함
      const searchCall = fetchCallLog.find((url) => url.includes('?17384l'));
      expect(searchCall).toBeDefined();
      expect(searchCall).toContain('36179');
      expect(searchCall).toContain('17384');
    });
  });

  describe('encoding', () => {
    test('EUC-KR 인코딩된 페이지를 올바르게 디코딩한다', async () => {
      fetchResponses.set('/st', {
        body: MOCK_PAGE_SOURCE,
        encoding: 'euc-kr',
      });
      fetchResponses.set('?17384l', { body: MOCK_SEARCH_RESPONSE });

      // 한글 키워드로 검색 시 EUC-KR 인코딩이 적용되는지 확인
      await searchSchool('서울');

      const searchCall = fetchCallLog.find((url) => url.includes('?17384l'));
      expect(searchCall).toBeDefined();
      // EUC-KR 인코딩된 '%' 패턴이 URL에 포함되어야 함
      expect(searchCall).toContain('%');
    });
  });
});
