# auction-quiz
일일 주택 경매 권리분석 퀴즈 프론트엔드

## 프런트엔드 진입점

- `/index.html`: 기존 바닐라 JavaScript 앱의 기본 진입점입니다.
- `/react.html`: 점진 이전을 위한 별도 React 프리뷰 진입점입니다.
- `npm run dev`: 바닐라 기본 앱 개발 서버를 실행합니다.
- `npm run dev:react`: React 프리뷰를 별도 포트로 실행합니다.
- `npm run build:pages`: 바닐라 기본 앱과 React 프리뷰를 모두 빌드합니다.

기본 `/` 경로는 기존 바닐라 디자인을 유지하며, React 프리뷰는 `/react.html`로 직접 접근합니다.
React 프리뷰는 바닐라 앱과 공용 테마 및 분할 CSS(`public/styles/theme.css`, `layout.css`, `components.css`)를 사용합니다.
React 소스는 `src/App.tsx`, `src/components`, `src/api.ts`, `src/types.ts`로 나뉘어 점진 이전 중입니다.

## 사용자 인증 (`Supabase Auth`)

- **Project URL**: `https://glbthfxfitadxwimmdat.supabase.co`
- 이메일·비밀번호 기반 **로그인 / 회원가입 / 비밀번호 재설정 / 로그아웃**을 지원하며, 로그인 상태에서는 `userKey`(`sb_<user_id>`)로 퀴즈 답안 제출 및 누구나 문제 등록이 연결됩니다.
- Supabase 프로젝트에서 이메일 인증(`Confirm email`)이 켜져 있는 경우, 가입 후 메일함의 인증 링크를 클릭하면 로그인할 수 있습니다. (배포 도메인 및 미리보기 URL을 Supabase Dashboard → Authentication → URL Configuration의 Redirect URLs에 등록해 두면 인증 후 해당 페이지로 바로 돌아옵니다.)

## 백엔드 API 명세서 참조 (`auction-quiz-api` v1.45.0)

프론트엔드 작업 시 아래 공식 API 문서 및 명세서를 기준으로 연동 상태를 확인합니다.

- **API Base URL**: `https://auction-quiz-api.unbone80.workers.dev`
- **OpenAPI 3.1 명세서 (JSON)**: `https://auction-quiz-api.unbone80.workers.dev/openapi.json` (또는 `/api/openapi.json`)
- **인터랙티브 API 문서**: `https://auction-quiz-api.unbone80.workers.dev/docs` (또는 `/`)
- **API 저장소**: `https://github.com/angularJS80/auction-quiz-api`

---

### 🚀 주요 변경사항: 최근 문제 및 학습 용어 KV 전략 (v1.45.0)

최근 문제 및 경매·법률 학습 용어 조회 성능 극대화와 AI 생성 비용 절감을 위해 **Cloudflare KV 기반 캐싱·저장 전략**이 전면 도입되었습니다.
- **KV 캐시 연동**: 자주 조회되는 최근 문제, 학습하기 정보(`studyInfo`), 법률 용어 사전(`glossary`) 항목은 KV 스토어에 우선 캐싱되어 초고속 응답을 제공합니다.
- **미등록 용어 AI 자동 생성**: 사용자가 용어를 검색하거나 문제 풀이 시 미등록 용어인 경우 Gemini AI를 통해 즉시 생성되어 KV 및 D1 DB에 동시 저장(`generated: true`)됩니다.

---

### 주요 엔드포인트 상세 (v1.45.0 기준)

1. **`GET /health`** — 서비스 상태 확인
   - 응답 `200`: `{ "ok": true, "service": "auction-quiz-api" }`

2. **`GET /api/db/questions`** — 퀴즈 문제은행 조회 (D1 SQLite DB 기반)
   - 선택 쿼리 파라미터:
     - `category` (`all` | `essential` | `anyone`, 기본 `all`): 전체 / 필수 문제 / 누구나 문제 필터링
     - `day` (`1`~`365`): 지정 시 해당 일차 순환 문항만 슬라이스 반환
     - `limit` (정수, 기본 `5`): 반환 문항 수 제한
     - `includeStats` (`true` 전달 시 각 문항별 `stats` 포함, `&source=all|web|android`)

3. **`GET /api/questions/{id}`** — 단건 문제 조회 (푸시 알림 딥링크 및 최근 문제 최적화)

4. **`POST /api/questions`** — 사용자 **누구나 문제** 등록 (별도 인증 불필요)
   - 서버에서 `category: "anyone"` 고정 부여 및 저장 (`201`)

5. **`POST /api/questions/{id}/study-info`** — 문항별 학습하기 정보(`studyInfo`) 즉시 AI 생성 및 조회 (**KV 캐시 연동**)

6. **용어 사전 및 KV 학습 용어 엔드포인트 (`/api/glossary*`)**
   - **`GET /api/glossary`**: 경매·법률 용어 사전 목록 조회 또는 용어 단건 검색 (KV 캐시 연동, 미등록 시 AI 자동 생성 및 저장)
   - **`POST /api/glossary/lookup`**: 용어 사전 단건 조회 및 미등록 시 AI 생성·저장 (`cached: true` / `generated: true`)
   - **`GET /api/glossary/{term}`**: 경로 파라미터 기반 용어 사전 단건 조회 (KV 최적화)

7. **`POST /api/submit`** — 퀴즈 답안 제출 저장 (Cloudflare D1 `submissions` 테이블)
   - 요청 형식 (`application/json`): `userKey`, `questionId`, `selectedOption`, `isCorrect`, `source` (`web` | `android`)

8. **랭킹 및 진행도 (`/api/rank/*`, `/api/quiz/days/progress`)**
   - 전체 랭킹, 내 티어/연속 학습일, 일차별 풀이 진행도 조회

9. **관리자용 엔드포인트 (`/api/admin/*`)**
   - `GET /api/admin/questions/stats`: 답변 선택 통계 조회
   - `GET /api/admin/schema-status`: D1 `questions` 테이블 상태 확인
   - `POST /api/admin/init-questions`: 테이블 생성 및 시드 적재
   - `POST /api/admin/questions/ai-generate`: Gemini AI 퀴즈 자동 생성
   - `GET /api/admin/glossary` / `POST /api/admin/glossary/extract-from-questions`: 용어 사전 관리 및 문제별 용어 추출

10. **`GET /openapi.json`** — OpenAPI 3.1.0 JSON 명세서 조회


