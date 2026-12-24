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

## 백엔드 API 명세서 참조 (`auction-quiz-api` v1.49.0)

프론트엔드 작업 시 아래 공식 API 문서 및 명세서를 기준으로 연동 상태를 확인합니다.

- **API Base URL**: `https://auction-quiz-api.unbone80.workers.dev`
- **OpenAPI 3.1 명세서 (최신 JSON)**: `https://auction-quiz-api.unbone80.workers.dev/api/openapi.json` (`/openapi.json`은 캐시될 수 있음)
- **인터랙티브 API 문서**: `https://auction-quiz-api.unbone80.workers.dev/docs` (또는 `/`)
- **API 저장소**: `https://github.com/angularJS80/auction-quiz-api`

---

### 🚀 주요 변경사항: 경량 메타 · ETag/304 · 증분 번들 동기화 (v1.47.0)

D1·KV 읽기를 최소화하기 위한 4가지 캐싱 구조가 반영되었으며 프론트엔드 IndexedDB 동기화(`src/utils/questionBank.ts`)에 연동 완료되었습니다.
- **공개 경량 메타 (`GET /api/cache/meta`)**: D1 읽기 없이 `cache_meta`(인메모리 60초 TTL)의 `version`, `serverUpdatedAt`, `questionsServerUpdatedAt`, `glossaryServerUpdatedAt`, `lastDeletedAt`, `questionsCount`, `glossaryCount`, `etag` 반환 (`ETag`/`If-None-Match` → `304`).
- **경량 공용 번들 (`GET /api/questions/bundle`)**: 사용자별 제출 필드(`isSubmitted`, `selectedOption*`, `submittedAt`, `submissionIsCorrect`)를 제외한 순수 문항 번들 제공. `If-None-Match` 일치 시 `304 Not Modified` 즉시 반환.
- **증분 동기화 (`?sinceUpdatedAt=<ISO>`)**: 변경·추가된 문항과 `deletedIds`(`questions_deleted_log`)만 반환하며, 변경이 없으면 `noChanges: true`로 대용량 KV 읽기를 생략합니다.
- **CORS 헤더**: `Access-Control-Allow-Headers`에 `If-None-Match`, `Access-Control-Expose-Headers: ETag` 지원.
- **일관된 버전 갱신**: 문항 추가·수정·삭제·시드·리셋·보기 섞기·AI 출제·학습 정보 생성 및 `POST /api/admin/cache/sync-kv` 시 `questionsServerUpdatedAt`, `version`, `etag`, `questions_deleted_log` 자동 갱신.

### 🚀 주요 변경사항: 익명 JWT · 읽기 전용 랭크 조회 · 미활동 필터 (v1.49.0)

- **읽기 전용 `GET /api/rank/me`**: DB에 없는 `userKey` 조회 시 `user_ranks` 행을 생성하지 않고 기본값(0P, Lv1, `position: null`)만 반환.
- **미활동 유령 행 필터 (`GET /api/rank/leaderboard`)**: 기본값에서 0점·미활동·무닉네임 행을 제외하며, 관리자 확인 시 `?includeInactive=true` 지원.
- **비인증 `u_...` 게스트 구분**: 프로필이 없는 `u_...` 임시 키는 `provider: "guest"`, `isAnonymous: true`로 구분 반환.
- **익명 사용자 지원 (`GET /api/me`, `GET /api/rank/leaderboard`)**: Supabase 익명 JWT(`is_anonymous: true`) 수용, `isAnonymous`·`provider` 응답 필드 추가(익명 유저는 항상 `isAdmin: false`).
- **비인증 폴백 닉네임 (`POST /api/grade`, `POST /api/submit`)**: 선택 필드 `nickname` 지원 (`user_ranks.display_name`이 비어 있을 때만 저장).
- **게스트 → 정식 계정 병합 (`POST /api/account/merge-guest`)**: 정식 로그인 JWT로 `fromUserKey` 전달 시 풀이·관심·반응·댓글·랭킹·일차 진행도·알림·닉네임 승계.
- **관리자 사용자 완전 제거 (`POST /api/admin/users/delete`, `DELETE /api/admin/users/{userKey}`)**: 활동 초기화(`reset-activity`)와 달리 프로필·닉네임 점유·알림까지 D1 전체 삭제(Supabase Auth 계정은 대시보드에서 별도 삭제).

---

### 주요 엔드포인트 상세 (v1.49.0 기준)

1. **`GET /health`** — 서비스 상태 확인
   - 응답 `200`: `{ "ok": true, "service": "auction-quiz-api" }`

2. **`GET /api/cache/meta`** — 공개 경량 캐시 메타 조회 (`ETag`/`If-None-Match` → `304`)

3. **`GET /api/questions/bundle`** — 경량 공용 문제 번들 및 증분 동기화 (`?sinceUpdatedAt=<ISO>`, `ETag`/`If-None-Match` → `304`)

4. **`GET /api/db/questions`** — 퀴즈 문제은행 조회 (비인증 `?category=all` 응답 `ETag`/`Cache-Control` 지원)

5. **`GET /api/questions/{id}`** — 단건 문제 조회 (푸시 알림 딥링크 최적화)

6. **`POST /api/questions`** — 사용자 **누구나 문제** 등록 (별도 인증 불필요)

7. **`POST /api/questions/{id}/study-info`** — 문항별 학습하기 정보(`studyInfo`) 즉시 AI 생성 및 조회

8. **용어 사전 엔드포인트 (`/api/glossary*`)**
   - `GET /api/glossary`, `POST /api/glossary/lookup`, `GET /api/glossary/{term}`

9. **`POST /api/submit` / `POST /api/grade`** — 답안 제출 및 채점 (단일 진실 공급원)

10. **랭킹 및 진행도 (`/api/rank/*`, `/api/quiz/days/progress`)**

11. **관리자용 엔드포인트 (`/api/admin/*`, `Authorization: Bearer <Supabase JWT>` 필수)**
    - **`GET /api/admin/cache/status`**: KV 바인딩 연결 여부 및 `cache_meta`(`version`, `etag`, `lastDeletedAt`, 적재 건수, 실행자) 조회
    - **`POST /api/admin/cache/sync-kv`**: D1 전체 문제(제출 필드 제외)·용어 사전을 KV(`questions_bundle`, `glossary_bundle`, `cache_meta`)에 수동 적재 (`401`/`403`/`500`/`503`)
    - `GET /api/admin/questions/stats`, `GET /api/admin/schema-status`, `POST /api/admin/init-questions`, `POST /api/admin/questions/ai-generate`, `POST /api/admin/questions/shuffle-answers`
    - `GET/PUT/PATCH /api/admin/questions/ai-auto-config`, `.../run-now`
    - `GET/PUT/PATCH /api/admin/questions/study-info-auto-config`, `.../run-now`
    - `GET/PUT/PATCH /api/admin/glossary/auto-config`, `.../run-now`
    - **`POST /api/admin/users/reset-activity` / `POST /api/admin/users/delete` / `DELETE /api/admin/users/{userKey}`**: 사용자 활동 초기화 및 D1 전체 제거
    - `GET/POST /api/admin/glossary`, `POST /api/admin/glossary/extract-from-questions`

12. **`GET /api/openapi.json`** — OpenAPI 3.1.0 JSON 명세서 조회

---

## 프론트엔드 로컬 우선(Local-First) 동기화 흐름

1. **조회**: IndexedDB(`auction_quiz_local_bank_v1`)에서 1차 조회하고, 비어 있거나 누락된 문항(신규 관심 문제·`누구나 문제`·푸시 문항)만 백엔드(`/api/db/questions`, `/api/questions/{id}`)로 폴백해 로컬에 병합합니다.
2. **동기화 (일 1회 KST 자동 + 메뉴 `문제 업데이트` 수동)**:
   - 1단계: `GET /api/cache/meta` (`If-None-Match` → `304` 또는 `serverUpdatedAt` 동일 시 종료)
   - 2단계: `GET /api/questions/bundle?sinceUpdatedAt=<ISO>` (변경분 병합 + `deletedIds` 삭제, `noChanges: true` 시 생략)
   - 3단계: 최초/전체 동기화 시 `GET /api/questions/bundle` (`If-None-Match` → `304`)





