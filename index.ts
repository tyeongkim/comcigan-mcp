#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { version } from './package.json';
import { getTimetable, searchSchool } from './src/comcigan.js';

const server = new McpServer({
  name: 'comcigan-mcp',
  version,
});

server.registerTool(
  'search_school',
  {
    description: 'Search for schools registered on Comcigan by name',
    inputSchema: z.object({
      keyword: z
        .string()
        .describe("School name to search (e.g. '서울고', '한영중')"),
    }),
  },
  async ({ keyword }) => {
    try {
      const schools = await searchSchool(keyword);
      if (schools.length === 0) {
        return {
          content: [{ type: 'text', text: 'No results found.' }],
        };
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(schools, null, 2),
          },
        ],
      };
    } catch (e) {
      return {
        content: [
          {
            type: 'text',
            text: `School search failed: ${e instanceof Error ? e.message : String(e)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

server.registerTool(
  'get_timetable',
  {
    description:
      'Retrieve timetable by school code. Use search_school first to get the code.',
    inputSchema: z.object({
      schoolCode: z
        .number()
        .describe('School code (code value from search_school result)'),
      grade: z
        .number()
        .min(1)
        .max(3)
        .optional()
        .describe('Grade (1-3). Returns all grades if omitted'),
      classNum: z
        .number()
        .min(1)
        .optional()
        .describe('Class number. Returns all classes if omitted'),
    }),
  },
  async ({ schoolCode, grade, classNum }) => {
    try {
      const timetable = await getTimetable(schoolCode, grade, classNum);
      if (timetable.length === 0) {
        return {
          content: [{ type: 'text', text: 'No timetable data found.' }],
        };
      }

      const formatted = timetable
        .map((ct) => {
          let text = `\nGrade ${ct.grade}, Class ${ct.class}\n`;
          for (const [day, entries] of Object.entries(ct.days)) {
            if (entries.length === 0) continue;
            text += `  ${day}: `;
            text += entries
              .map((e, i) => {
                let cell = `Period ${i + 1}: ${e.subject}(${e.teacher})`;
                if (e.changed) {
                  cell += ` [Changed from: ${e.originalSubject}(${e.originalTeacher})]`;
                }
                return cell;
              })
              .join(', ');
            text += '\n';
          }
          return text;
        })
        .join('\n');

      return {
        content: [{ type: 'text', text: formatted }],
      };
    } catch (e) {
      return {
        content: [
          {
            type: 'text',
            text: `Timetable lookup failed: ${e instanceof Error ? e.message : String(e)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
