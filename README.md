# comcigan-mcp

컴시간알리미 시간표 데이터를 제공하는 MCP 서버입니다.

## MCP 설정

```json
{
  "mcpServers": {
    "comcigan": {
      "command": "npx",
      "args": ["-y", "comcigan-mcp"]
    }
  }
}
```

## 제공 도구

### `search_school`

학교 이름으로 검색합니다.

```
keyword: "서울고"
```

### `get_timetable`

학교 코드로 시간표를 조회합니다. `search_school` 결과의 `code` 값을 사용합니다.

```
schoolCode: 75444
grade: 1        # (선택) 학년
classNum: 3     # (선택) 반
```

## 테스트

```bash
bun test
```
