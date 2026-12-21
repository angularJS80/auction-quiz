# auction-quiz
일일 주택 경매 권리분석 퀴즈 프론트엔드

## 프런트엔드 진입점

- `/index.html`: React 기본 진입점입니다.
- `/react.html`: React 프리뷰 진입점입니다.
- `/legacy.html`: 기존 바닐라 JavaScript 앱을 보존한 대체 진입점입니다.
- `npm run dev`: React 기본 진입점 개발 서버를 실행합니다.
- `npm run dev:react`: React 프리뷰를 별도 포트로 실행합니다.
- `npm run dev:legacy`: 바닐라 앱을 별도 포트로 실행합니다.
- `npm run build:pages`: React 기본/프리뷰와 바닐라 진입점을 모두 빌드합니다.

기본 `/` 경로는 React 앱을 사용하며, 기존 바닐라 앱은 `/legacy.html`로 접근할 수 있습니다.
React 프리뷰는 바닐라 앱과 공용 테마 및 분할 CSS(`public/styles/theme.css`, `layout.css`, `components.css`)를 사용합니다.
React 소스는 `src/App.tsx`, `src/components`, `src/api.ts`, `src/types.ts`로 나뉘어 점진 이전 중입니다.

## 사용자 인증 (`Supabase Auth`)

- **Project URL**: `https://glbthfxfitadxwimmdat.supabase.co`
- 이메일·비밀번호 기반 **로그인 / 회원가입 / 비밀번호 재설정 / 로그아웃**을 지원하며, 로그인 상태에서는 `userKey`(`sb_<user_id>`)로 퀴즈 답안 제출 및 누구나 문제 등록이 연결됩니다.
- Supabase 프로젝트에서 이메일 인증(`Confirm email`)이 켜져 있는 경우, 가입 후 메일함의 인증 링크를 클릭하면 로그인할 수 있습니다. (배포 도메인 및 미리보기 URL을 Supabase Dashboard → Authentication → URL Configuration의 Redirect URLs에 등록해 두면 인증 후 해당 페이지로 바로 돌아옵니다.)

## 백엔드 API 명세서 참조 (`auction-quiz-api`)

프론트엔드 작업 시 아래 공식 API 문서 및 명세서를 기준으로 연동 상태를 확인합니다.

- **API Base URL**: `https://auction-quiz-api.unbone80.workers.dev`
- **OpenAPI 3.1 명세서 (JSON)**: `https://auction-quiz-api.unbone80.workers.dev/openapi.json` (또는 `/api/openapi.json`)
- **인터랙티브 API 문서**: `https://auction-quiz-api.unbone80.workers.dev/docs` (또는 `/`)
- **API 저장소**: `https://github.com/angularJS80/auction-quiz-api`

### 주요 엔드포인트 (v1.11.0 기준)

1. **`GET /health`** — 서비스 상태 확인
   - 응답 `200`: `{ "ok": true, "service": "auction-quiz-api" }`

2. **`GET /api/db/questions`** — 퀴즈 문제은행 조회 (**D1 SQLite DB 기반, 현재 프론트엔드 사용**)
   - 선택 쿼리 파라미터:
     - `category` (`all` | `essential` | `anyone`, 기본 `all`): 전체 / 필수 문제 / 누구나 문제 필터링
     - `day` (`1`~`365`): 지정 시 해당 일차 순환 문항만 슬라이스 반환
     - `limit` (정수, 기본 `5`): 반환 문항 수 제한
     - `includeStats` (`true` 전달 시 각 문항별 `stats` 포함, `&source=all|web|android`)
   - 응답 `200`:
     - `{ "ok": true, "dataSource": "db", "title": "...", "mode": "365-day-cyclic-bank", "total": 61, "questions": [ { "id": "q_1", "no": 1, "category": "essential", "categoryLabel": "필수 문제", "authorKey": "admin", "level": "하", "topic": "...", "q": "...", "options": [...], "answer": 0, "explain": "..." } ] }`

3. **`POST /api/questions`** — 사용자 **누구나 문제** 등록 (별도 인증 불필요)
   - 요청 형식 (`application/json`): `userKey` (선택), `level` (`하`|`중`|`상`, 기본 `중`), `topic` (필수), `q` (필수), `options` (2개 이상 배열, 필수), `answer` (정답 인덱스, 필수), `explain` (선택)
   - 서버에서 `category: "anyone"`(`categoryLabel: "누구나 문제"`)을 고정 부여해 D1에 저장 (`201`)

4. **`POST /api/submit`** — 퀴즈 답안 제출 저장 (Cloudflare D1 `submissions` 테이블)
   - 요청 형식 (`application/json`, `camelCase` 및 `snake_case` 모두 지원):
     - `userKey` (`user_key`, string, **필수**): 사용자 고유 식별 키 (공백 불가)
     - `questionId` (`question_id`, string, **필수**): 퀴즈 문항 ID (`GET /api/db/questions`의 `id`, 예: `"q_1"`)
     - `selectedOption` (`selected_option`, string, **필수**): 선택한 보기 값 (공백 불가)
     - `isCorrect` (`is_correct`, boolean | integer | string, 선택, 기본값 `false`): `true`, `1`, `'1'`, `'true'`는 `1`(정답), 그 외는 `0`(오답)으로 저장
     - `source` (`"web"` | `"android"`, 선택, 기본값 `"android"`): `'web'`이면 `'web'`, 그 외는 `'android'`로 정규화
   - 응답:
     - `200`: `{ "ok": true, "id": <row_id> }`
     - `400`: `{ "ok": false, "error": "userKey, questionId, selectedOption 값이 필요합니다." }`
     - `500`: `{ "ok": false, "error": "요청 처리 중 오류가 발생했습니다.", "detail": "..." }`

5. **관리자용 엔드포인트 (`/api/admin/*`)**
   - `GET /api/admin/questions/stats`: 전체 문항 및 보기별 답변 선택 카운트·정답률 통계 조회 (`?category=all|essential|anyone`, `?source=all|web|android`, `?day`, `?limit` 지원)
   - `GET /api/admin/schema-status`: D1 `questions` 테이블 상태 확인
   - `POST /api/admin/init-questions`: 테이블 생성 및 선택적 초기 60문항 시드 적재 (`{ "seed": true }`)
   - `POST /api/admin/questions`: 새 문항 추가
   - `PATCH / PUT /api/admin/questions/{id}`: 기존 문항 수정 및 `category` 승격(`essential`)
   - `POST /api/admin/questions/reset`: DB 전체 문항 초기화 (`reseed: true` 복구 / `false` 비우기)

6. **`GET /openapi.json`** — OpenAPI 3.1.0 JSON 명세서 조회

