# auction-quiz

일일 주택 경매 권리분석 퀴즈 프론트엔드 (React + Vite SPA)

## 프런트엔드 진입점

- `/index.html`: React + Vite SPA 진입점 (`/src/main.tsx` → `src/App.tsx`).
- `npm run dev`: Vite 개발 서버를 실행합니다 (`http://localhost:3000`).
- `npm run build` (`npm run build:pages`): 프로덕션 번들을 빌드합니다.
- `npm run lint`: TypeScript 타입 검증(`tsc --noEmit`)을 실행합니다.

## 사용자 인증 (`Supabase Auth`)

- **Project URL**: `https://wxrqseanitmsdgbcdwxj.supabase.co`
- **카카오 · Google · GitHub OAuth**, **이메일·비밀번호**, **익명 게스트 + 닉네임 바로 시작**을 지원합니다.
- 최초 진입 시 익명 게스트 세션이 자동 발급되며, 이후 정식 계정으로 로그인·전환할 경우 `POST /api/account/merge-guest`를 통해 풀이·관심·의견·랭킹·일차 진행도·닉네임이 병합됩니다.

---

## Android WebView 앱 개발자 연동 가이드

웹뷰가 사용자에게 노출되기 전까지 앱 네이티브 로딩(스플래시) 화면을 유지하고, 광고·뒤로가기·외부 브라우저·푸시 알림을 연동하기 위한 표준 인터페이스입니다.

### 1. 웹뷰 로딩 완료 시그널 (`onWebAppReady` / `auction-quiz-web-ready`)

웹 앱은 인증 세션 확인(`authReady && !anonIssuing`)과 초기 화면 렌더링(로그인 모달 또는 초기 퀴즈 문항 로드 완료 + 2프레임 페인트)이 끝난 시점에 **1회** 완료 신호를 전달합니다. (네트워크 지연 등으로 6초 이상 걸릴 경우 `stage: "timeout"` 안전 폴백이 자동 발송됩니다.)

#### 권장 구현 방식 (`WebView`는 `INVISIBLE`로 시작)

> **주의**: 초기 로딩 중 `WebView.visibility`는 `View.GONE`이 아니라 **`View.INVISIBLE`** 로 두어야 브라우저 레이아웃과 `requestAnimationFrame`이 정상 동작하여 `onWebAppReady`가 즉시 호출됩니다.

1. **JavaScript Bridge 메서드 (권장)**: `window.AuctionQuizApp.onWebAppReady(payloadJson)`
   - 호환 별칭: `onWebReady(payloadJson)`, `hideLoading()` (`onWebAppReady` 미구현 시 폴백 호출)
2. **DOM CustomEvent**: `window`에 `"auction-quiz-web-ready"` 이벤트 발행 (`event.detail`에 동일 payload 포함)
3. **상태 조회용 전역 객체/함수**:
   - `window.__AUCTION_QUIZ_WEB_READY__` (완료 전 `undefined`, 완료 후 payload 객체)
   - `window.isAuctionQuizWebReady(): boolean`

#### 전달 Payload JSON 스펙

```json
{
  "ready": true,
  "stage": "quiz_ready",
  "view": "quiz",
  "authenticated": true,
  "questionCount": 5,
  "forced": false,
  "timestamp": "2026-12-25T22:25:00.000Z"
}
```

| 필드 | 타입 | 설명 |
| --- | --- | --- |
| `ready` | `boolean` | 항상 `true` |
| `stage` | `"quiz_ready" \| "auth_required" \| "timeout"` | `quiz_ready`: 퀴즈 화면 페인트 완료<br>`auth_required`: 로그인/닉네임 입력 화면 페인트 완료<br>`timeout`: 6초 안전 타임아웃 도달 |
| `view` | `string` | 현재 활성 뷰 (`"quiz"`, `"login"` 등) |
| `authenticated` | `boolean` | 퀴즈 접근 가능 세션 준비 여부 |
| `questionCount` | `number` | 초기 로드된 문항 수 |
| `forced` | `boolean` | 타임아웃 강제 완료 여부 (`false` 정상 / `true` 타임아웃) |
| `timestamp` | `string` | ISO-8601 시각 |

#### Android (Kotlin) 연동 예시

```kotlin
// 레이아웃: FrameLayout 안에 WebView(visibility = View.INVISIBLE)와 네이티브 LoadingOverlay(visibility = View.VISIBLE) 배치

class AuctionQuizAppBridge(
    private val onReadyOnMain: (payloadJson: String) -> Unit,
    private val onExitApp: () -> Unit,
    private val onOpenExternalUrl: (url: String) -> Unit,
) {
    @JavascriptInterface
    fun onWebAppReady(payloadJson: String) {
        Handler(Looper.getMainLooper()).post {
            onReadyOnMain(payloadJson)
        }
    }

    @JavascriptInterface
    fun exitApp() {
        Handler(Looper.getMainLooper()).post { onExitApp() }
    }

    @JavascriptInterface
    fun openExternalUrl(url: String) {
        Handler(Looper.getMainLooper()).post { onOpenExternalUrl(url) }
    }
}

// Activity / Fragment 초기화 시 안전 타임아웃(예: 8~10초)도 함께 두는 것을 권장합니다.
private fun revealWebView() {
    if (webView.visibility == View.VISIBLE) return
    webView.visibility = View.VISIBLE
    nativeLoadingOverlay.animate()
        .alpha(0f)
        .setDuration(180)
        .withEndAction { nativeLoadingOverlay.visibility = View.GONE }
        .start()
}
```

> WebView 설정 시 `webView.addJavascriptInterface(bridge, "AuctionQuizApp")`를 `loadUrl(...)` 호출 **전**에 등록해 주세요.

---

### 2. 광고 브리지 (`window.AuctionQuizAds` & `auction-quiz-ad-event`)

관리자 전체 광고(`globalEnabled`)와 사용자 개인 광고(`userAdModeEnabled`)가 모두 `ON`이고 해당 광고 유형(`adTypes.interstitial`)이 허용된 경우, `다음 일차` 버튼 클릭 시 화면을 즉시 전환하지 않고 전면 광고 종료 이벤트를 기다린 뒤 일차를 전환합니다.

- **앱 브리지 객체 (`window.AuctionQuizAds`)**:
  - `showInterstitial(placement: String)` (현재 사용 placement: `"next_day"`)
  - `showRewarded(placement: String)`
- **네이티브 → 웹 결과 이벤트 (`auction-quiz-ad-event`)**:

```kotlin
val script = """
  window.dispatchEvent(new CustomEvent('auction-quiz-ad-event', {
    detail: {
      type: 'interstitial', // 'interstitial' | 'rewarded'
      placement: '$placement',
      status: '$status',    // 아래 상태값 참고
      error: ${if (error == null) "null" else "'$error'"}
    }
  }));
""".trimIndent()
webView.evaluateJavascript(script, null)
```

- **진행 상태(`status`)**: `"loading"`, `"loaded"`, `"shown"`, `"opened"`, `"impression"`, `"clicked"` (대기 유지, 전환 안 함)
- **종료 상태(`status`)**: `"closed"`, `"dismissed"`, `"completed"`, `"finished"`, `"failed"`, `"error"`, `"load_failed"`, `"show_failed"`, `"not_ready"`, `"unavailable"`, `"skipped"`, `"disabled"`, `"timeout"` 또는 `error != null` → **이 시점에 다음 일차 화면으로 전환 실행**

---

### 3. 안드로이드 뒤로가기 이벤트 (`onAndroidBackPressed` / `auction-quiz-back`)

웹 내부 모달·드로어·학습 카드 뒤집기·서브 화면 상태를 우선 닫고, 최상위 화면에서 2초 내 2회 연속 뒤로가기 시 앱 종료를 호출합니다.

- **지원 호출 방식 (중 택 1)**:
  1. JS 함수 직접 호출 (반환값 `true`: 웹에서 소비함 / `false`: 앱 기본 처리):
     - `window.onAndroidBackPressed()`
     - `window.AuctionQuizBackHandler.onBackPressed()`
  2. Window CustomEvent: `"auction-quiz-back"` (또는 `"backbutton"`, `"android-back"`, `"hardwareBackPress"`)
  3. Android WebView `goBack()` (`popstate` 히스토리 가드 내장)
- **앱 종료 브리지**: `window.AuctionQuizApp.exitApp()` (2회 연속 뒤로가기 확인 시 호출)

```kotlin
// Activity onBackPressed / OnBackPressedCallback 예시
webView.evaluateJavascript("window.onAndroidBackPressed && window.onAndroidBackPressed()") { result ->
    if (result != "true") {
        // 웹에서 처리할 항목이 없고 exitApp도 호출되지 않은 경우 기본 종료 처리
    }
}
```

---

### 4. 외부 브라우저 이동 (`openExternalUrl` / `target="_blank"`)

- 개인정보처리방침·앱 다운로드 URL 등 모든 외부 링크는 `target="_blank" rel="noopener noreferrer"` 및 외부 브라우저 열기 헬퍼를 통해 호출됩니다.
- `window.AuctionQuizApp.openExternalUrl(url: String)`(또는 `openExternalBrowser`, `openBrowser`)가 등록되어 있으면 네이티브 브리지를 우선 호출하며, 미등록 시 `window.open(url, "_blank", "noopener,noreferrer")`로 열립니다.
- WebView `WebViewClient.shouldOverrideUrlLoading` 및 `WebChromeClient.onCreateWindow`에서도 외부 도메인은 `Intent(Intent.ACTION_VIEW, uri)`로 외부 브라우저를 열어주시기 바랍니다.

---

### 5. FCM 푸시 · 기기 브리지 (`window.AuctionQuizApp`)

- **브리지 메서드**: `getDeviceId()`, `getDeviceInfo()`, `getFcmToken()`, `hasNotificationPermission()`, `requestNotificationPermission()`, `subscribeTopic(topic)`, `unsubscribeTopic(topic)`, `openNotificationSettings()`
- **네이티브 → 웹 이벤트**:
  - `"auction-quiz-device-ready"`: 기기 정보 준비 완료 (`detail`: `device` 객체 또는 `AndroidDeviceInfo`)
  - `"auction-quiz-fcm-token"`: `{ fcmToken, device }`
  - `"auction-quiz-permission-changed"`: `{ granted, device }`
  - `"auction-quiz-topic-changed"`: `{ action: "subscribe" | "unsubscribe", topic, success, error }`
  - `"auction-quiz-push-received"`: `{ id, title, body, data, targetUrl, source: "received" | "notification_tap" }`

---

### 6. Google Play 결제 브리지 · `ITEM_ALREADY_OWNED` 복구 이벤트 (`window.AuctionQuizBilling`)

`onPurchasesUpdated` 또는 `launchBillingFlow`에서 `ITEM_ALREADY_OWNED`(응답 코드 `7`)가 발생하면 Android 네이티브가 메인 스레드(`mainHandler.post`)에서 중복 호출 방지 가드와 함께 `queryPurchasesAsync(INAPP + SUBS)`를 조회하고, 선택한 옵션 메타데이터를 유지한 채 아래 이벤트를 발행합니다. 두 이벤트 모두 통합 이벤트(`auction-quiz-billing-event`)로도 함께 발행됩니다.

- **`auction-quiz-billing-purchases`**
  ```json
  {
    "success": true,
    "purchases": [],
    "error": null,
    "reason": "item_already_owned",
    "productId": "quiz_magnifier_10",
    "responseCode": 7
  }
  ```
  - `reason`: `"item_already_owned" | "query" | "resume_sync"`
- **`auction-quiz-billing-purchase`**
  ```json
  {
    "status": "already_owned",
    "purchase": null,
    "error": "ITEM_ALREADY_OWNED",
    "responseCode": 7,
    "reason": "item_already_owned",
    "productId": "quiz_magnifier_10",
    "purchases": []
  }
  ```

- **React 연동 처리 (`useAndroidBilling` + `MagnifierPurchaseSheet` + `PurchaseHistorySheet`)**
  - `window.AuctionQuizBilling.queryPurchases()`는 `isReady()` 체크 없이 언제든 `INAPP`·`SUBS` 로컬 캐시 보유 내역을 최대한 수집해 `auction-quiz-billing-purchases` (`{ success, purchases, error, reason: "query" }`)로 즉시 전달합니다.
  - `useAndroidBilling` 훅이 두 이벤트와 `auction-quiz-billing-event` 미러 발행을 짧은 시간 창으로 중복 제거하고, `lastPurchaseEvent` (`alreadyOwned`, `reason`, `responseCode`, `purchases`, 옵션 메타데이터), `lastOwnedPurchasesEvent`, `queryingOwned` 상태를 노출합니다.
  - `MagnifierPurchaseSheet`는 `alreadyOwned` 수신 시 `purchases`가 이미 포함된 경우 중복 `queryPurchases()` 호출 없이 해당 `purchaseToken`으로 `POST /api/iap/purchases/sync`를 호출해 원장(`iap_purchases`) 상태를 확인합니다. `canceled`·환불 건은 재지급 없이 종료 상태로 안내합니다.
  - `MagnifierPurchaseSheet`는 `auction-quiz-billing-event` 카드를 유지한 채 바로 아래에 `grant` 호출 진단 카드를 함께 표시합니다.
    - 차단/분기 사유: `alreadyOwned` → `POST /api/iap/purchases/sync` 분기, `ok`·`purchaseToken`·`accessToken` 누락, 중복 토큰(`handledTokensRef`), 결제 취소(`cancelled`), 보유 목록 이벤트(`isPurchasesListEvent`) 분류 여부
    - 핵심 판별 값: `호출 API`, `이벤트`, `ok`, `purchaseToken`(마스킹), `alreadyOwned`, `cancelled`, `hasAccessToken`, `alreadyHandled`, `status`, `reason`, `responseCode`
    - 요청/응답 원본: `POST /api/iap/quota/grant` 또는 `POST /api/iap/purchases/sync` 호출 시 요청 Payload와 백엔드 응답/에러 JSON을 기본 펼쳐진 상태로 출력하며, 콘솔에도 `auction-quiz-billing-event` 수신 및 `grant` 요청·응답 로그를 남깁니다.
  - **결제 완료 이벤트(`auction-quiz-billing-event`) 점검 주의사항**: `status` / `state` / `type` / `action` / `result`가 모두 비어 있으면서 `purchases` 배열과 `success`(boolean) 또는 `reason`(`query` / `resume_sync` / `item_already_owned`)이 함께 오면 목록 이벤트(`isPurchasesListEvent`)로 분류되어 `grant`가 호출되지 않습니다. 정상 결제 완료 이벤트에는 `purchaseToken`과 함께 `status: "purchased"`(또는 `"success"`), `ok: true`(또는 `success: true`)를 포함해 전달하는 것을 권장합니다.
  - `PurchaseHistorySheet`에서는 앱 환경일 때 헤더의 `캐시 조회` 버튼으로 언제든 `queryPurchases()`를 직접 실행해 최신 로컬 보유 내역을 확인하고 서버 검증에 반영할 수 있습니다.

---

## 백엔드 API 명세서 참조 (`auction-quiz-api` v1.60.0)

프론트엔드 및 Android 클라이언트 작업 시 아래 공식 API 문서 및 OpenAPI 명세서를 기준으로 연동합니다.

- **API Base URL**: `https://auction-quiz-api.unbone80.workers.dev`
- **OpenAPI 3.1 명세서 (최신 JSON)**: `https://auction-quiz-api.unbone80.workers.dev/api/openapi.json`
- **인터랙티브 API 문서**: `https://auction-quiz-api.unbone80.workers.dev/docs`
- **API 저장소**: `https://github.com/angularJS80/auction-quiz-api`

### 주요 업데이트 이력 요약 (`v1.47.0` ~ `v1.85.0`)

- **v1.85.0 — Google Play 토큰 동기화 API (`POST /api/iap/purchases/sync`) 및 단일 구매 원장 통합**:
  - `POST /api/iap/purchases/sync`: 프론트엔드에서 전달받은 `purchase_token`을 Google Play Developer API로 실시간 조회하여 DB 원장에 동기화하며, 취소·환불된 건은 재지급 없이 종료 상태(`canceled`)로 확정.
  - 단일 구매 원장 통합 (`iap_purchases`): 기존 대기/로그 테이블에 중복 기록되던 결제 내역을 `purchase_token` 기준의 단일 구매 원장 테이블(`iap_purchases`)로 통합하여 멱등성 보장.
  - 사용량/쿼터 로그 분리 (`user_usage_quota_logs`): 구매 이력 기록을 제거하고 실제 이용 횟수 차감 및 사용량 로그 전용으로 정리.
  - 프론트엔드 연동 가이드: 캐시 복구 및 단건 결제 분리 처리(Single Purchase Separation & Cache Recovery) 표준화.
- **v1.83.0 — Google Play 소모(`consume`) · 확정(`acknowledge`) 서버 처리**:
  - `GET /api/iap/purchases/unconsumed`, `GET /api/admin/iap/purchases/unconsumed`: `isAcknowledged`, `acknowledgementStatus`, `summary.unacknowledgedCount` 상태 보강
  - `POST /api/iap/purchases/consume`, `POST /api/iap/purchases/acknowledge`: 서버에서 Google Play 실제 소모/확정 요청 및 DB 갱신
  - `POST /api/admin/iap/purchases/consume`: `mode: "both"`, `dryRun: true` 미리보기 및 일괄 정리 지원
- **v1.60.0 — 오답노트 개별·선택 삭제**:
  - `DELETE /api/submissions`: 선택한 문항 ID 배열(`questionIds`, 비로그인 시 `userKey`)의 오답 기록 삭제
  - `DELETE /api/submissions/{questionId}`: 단일 문항 오답 기록 삭제
- **v1.58.0 — 문항별 의견 여부(`isComment`) 동기화**:
  - `QuestionItem`(`/api/db/questions`, `/api/questions/bundle`, `/api/questions/{id}`)에 `isComment: boolean` 포함
  - `POST /api/questions/{id}/comments` 및 `DELETE /api/comments/{id}` 응답에 최신 `isComment` 반환
- **v1.56.0 ~ v1.57.0 — 전체·개인·유형별 광고 제어**:
  - `GET /api/ad-mode`: 전체 `enabled`, `testMode`, `adTypes`, `effectiveAdTypes`, 사용자별 `userAdModeEnabled`, 최종 `effectiveEnabled` 조회
  - `GET/PUT/PATCH/POST /api/admin/ad-mode`: 관리자 전체 광고·테스트 모드·광고 유형별(`banner`, `interstitial`, `rewarded`, `rewarded_interstitial`, `native`, `app_open`) 설정
  - `GET/PUT/PATCH/POST /api/admin/users/{userKey}/ad-mode`: 특정 사용자 개인 광고 On/Off 제어
- **v1.50.0+ — FCM 알림 · 앱 버전 관리 · 일차별 진행도**:
  - `/api/fcm/topics`, `/api/fcm/settings`, `/api/fcm/tokens`, `/api/admin/fcm/status`, `/api/admin/fcm/run-reminders`
  - `GET /api/app-version`, `GET/POST/PUT /api/admin/app-version`, `DELETE /api/admin/app-version/{id}`
  - `GET /api/quiz/days/progress` (`/api/submissions/days`), `POST/DELETE /api/submissions/reset`
- **v1.47.0 ~ v1.49.0 — 경량 캐싱 · 익명 JWT · 게스트 병합**:
  - `GET /api/cache/meta` (`ETag`/`304`), `GET /api/questions/bundle` (`?sinceUpdatedAt=`, `deletedIds`, `304`), `POST /api/account/merge-guest`

---

## 프론트엔드 로컬 우선(Local-First) 동기화 흐름

1. **조회**: IndexedDB(`auction_quiz_local_bank_v1`)에서 1차 조회하고, 비어 있거나 누락된 문항(신규 관심 문제·`누구나 문제`·푸시 문항)만 백엔드(`/api/db/questions`, `/api/questions/{id}`)로 폴백해 로컬에 병합합니다.
2. **동기화 (일 1회 KST 자동 + 메뉴 `문제 업데이트` 수동)**:
   - 1단계: `GET /api/cache/meta` (`If-None-Match` → `304` 또는 `serverUpdatedAt` 동일 시 종료)
   - 2단계: `GET /api/questions/bundle?sinceUpdatedAt=<ISO>` (변경분 병합 + `deletedIds` 삭제, `noChanges: true` 시 생략)
   - 3단계: 최초/전체 동기화 또는 스키마 업그레이드 시 `GET /api/questions/bundle` (`If-None-Match` → `304`)
