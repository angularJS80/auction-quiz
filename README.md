# auction-quiz
일일 주택 경매 권리분석 퀴즈 프론트엔드

## 백엔드 API 명세서 참조 (`auction-quiz-api`)

프론트엔드 작업 시 아래 공식 API 문서 및 명세서를 기준으로 연동 상태를 확인합니다.

- **API Base URL**: `https://auction-quiz-api.unbone80.workers.dev`
- **OpenAPI 3.1 명세서 (JSON)**: `https://auction-quiz-api.unbone80.workers.dev/openapi.json` (또는 `/api/openapi.json`)
- **인터랙티브 API 문서**: `https://auction-quiz-api.unbone80.workers.dev/docs` (또는 `/`)
- **API 저장소**: `https://github.com/angularJS80/auction-quiz-api`

### 주요 엔드포인트 (v1.2.0 기준)

1. **`GET /health`** — 서비스 상태 확인
   - 응답 `200`: `{ "ok": true, "service": "auction-quiz-api" }`

2. **`GET /api/questions`** — 퀴즈 문제은행 조회
   - 선택 쿼리 파라미터:
     - `day` (`1`~`365`): 지정 시 해당 일차 순환 문항만 슬라이스 반환
     - `limit` (정수, 기본 `5`): 반환 문항 수 제한
   - 응답 `200`:
     - `{ "ok": true, "title": "...", "mode": "365-day-cyclic-bank", "total": 60, "questions": [ { "id": "q_1", "no": 1, "level": "하", "topic": "...", "q": "...", "options": [...], "answer": 0, "explain": "..." } ] }`

3. **`POST /api/submit`** — 퀴즈 답안 제출 저장 (Cloudflare D1 `submissions` 테이블)
   - 요청 형식 (`application/json`, `camelCase` 및 `snake_case` 모두 지원):
     - `userKey` (`user_key`, string, **필수**): 사용자 고유 식별 키 (공백 불가)
     - `questionId` (`question_id`, string, **필수**): 퀴즈 문항 ID (`GET /api/questions`의 `id`, 예: `"q_1"`)
     - `selectedOption` (`selected_option`, string, **필수**): 선택한 보기 값 (공백 불가)
     - `isCorrect` (`is_correct`, boolean | integer | string, 선택, 기본값 `false`): `true`, `1`, `'1'`, `'true'`는 `1`(정답), 그 외는 `0`(오답)으로 저장
     - `source` (`"web"` | `"android"`, 선택, 기본값 `"android"`): `'web'`이면 `'web'`, 그 외는 `'android'`로 정규화
   - 응답:
     - `200`: `{ "ok": true, "id": <row_id> }`
     - `400`: `{ "ok": false, "error": "userKey, questionId, selectedOption 값이 필요합니다." }`
     - `500`: `{ "ok": false, "error": "요청 처리 중 오류가 발생했습니다.", "detail": "..." }`

4. **`GET /openapi.json`** — OpenAPI 3.1.0 JSON 명세서 조회

