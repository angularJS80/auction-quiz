    const QUESTIONS_PER_DAY = 5;
    const WRONG_KEY = "auction_365_wrong_daily5_v1";
    const ANS_KEY = "auction_365_ans_daily5_v1";
    const SUBMITTED_KEY = "auction_365_submitted_daily5_v1";
    const GRADED_KEY = "auction_365_graded_daily5_v1";
    const USER_KEY_STORAGE = "auction_quiz_user_key_v1";
    const API_BASE = "https://auction-quiz-api.unbone80.workers.dev";
    const QUESTIONS_URL = API_BASE + "/api/db/questions";
    const CREATE_ANYONE_URL = API_BASE + "/api/questions";
    const STATS_URL = API_BASE + "/api/admin/questions/stats";
    const SUBMIT_URL = API_BASE + "/api/submit";
    const GRADE_URL = API_BASE + "/api/grade";
    const FAVORITES_URL = API_BASE + "/api/favorites";
    const QUESTION_FAVORITE_BASE_URL = API_BASE + "/api/questions";
    const QUESTION_STUDY_INFO_BASE_URL = API_BASE + "/api/questions";
    const AUTH_ME_URL = API_BASE + "/api/me";
    const NICKNAME_CHECK_URL = API_BASE + "/api/nicknames/check";
    const PROFILE_URL = API_BASE + "/api/profile";
    const PROFILE_NICKNAME_URL = API_BASE + "/api/profile/nickname";
    const RANK_ME_URL = API_BASE + "/api/rank/me";
    const RANK_TIERS_URL = API_BASE + "/api/rank/tiers";
    const RANK_LEADERBOARD_URL = API_BASE + "/api/rank/leaderboard";
    const USER_RESET_ACTIVITY_URL = API_BASE + "/api/admin/users/reset-activity";
    const SUPABASE_URL = "https://glbthfxfitadxwimmdat.supabase.co";
    const SUPABASE_KEY = "sb_publishable_ZCnepEI6erhNsr9_flD1HA_F1zP1ULD";

    function getDay365(d) {
      const start = new Date(d.getFullYear(), 0, 1);
      const diff = Math.floor((d - start) / 86400000) + 1;
      return ((diff - 1) % 365) + 1;
    }

    const QUIZ_DIFF_KEY = "auction_365_quiz_diff_mode_v1";
    const QUIZ_ACTIVE_DAY_KEY = "auction_quiz_active_day_v1";
    const todayDay = 1;
    let activeDay = (function () {
      try {
        const saved = parseInt(localStorage.getItem(QUIZ_ACTIVE_DAY_KEY) || "", 10);
        if (Number.isInteger(saved) && saved >= 1 && saved <= 365) return saved;
      } catch (e) {}
      return 1;
    })();
    let bank = [];
    let bankIsServerSliced = false;
    let currentRankDifficulty = null;
    let bankRequestSeq = 0;
    let quizDiffMode = (function () {
      try {
        const saved = localStorage.getItem(QUIZ_DIFF_KEY);
        if (saved === "rank" || saved === "all" || saved === "하" || saved === "중" || saved === "상") return saved;
      } catch (e) {}
      return "rank";
    })();

    const daySelect = document.getElementById("daySelect");
    const daySelectWrap = document.getElementById("daySelectWrap");
    const dayTodayIndicator = document.getElementById("dayTodayIndicator");
    const quizMetaVault = document.getElementById("quizMetaVault");
    const scoreLabel = document.getElementById("scoreLabel");
    const sourceLabel = document.getElementById("sourceLabel");
    const quizList = document.getElementById("quizList");
    const wrongList = document.getElementById("wrongList");
    const wrongCount = document.getElementById("wrongCount");

    function readStorage(k, fallback) {
      try {
        const v = localStorage.getItem(k);
        return v ? JSON.parse(v) : fallback;
      } catch (e) {
        return fallback;
      }
    }

    function writeStorage(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {}
    }

    let authSession = null;
    const AUTH_SESSION_STORAGE_KEY = "auction_quiz_auth_session_v1";
    const AUTH_REMEMBER_STORAGE_KEY = "auction_quiz_auth_remember_v1";
    const AUTH_OAUTH_REMEMBER_PENDING_KEY = "auction_quiz_auth_oauth_remember_pending_v1";
    const AUTH_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
    let authRefreshTimer = null;

    function getRememberPreference() {
      try {
        return localStorage.getItem(AUTH_REMEMBER_STORAGE_KEY) === "1";
      } catch (e) {
        return false;
      }
    }

    function setRememberPreference(enabled) {
      try {
        if (enabled) {
          localStorage.setItem(AUTH_REMEMBER_STORAGE_KEY, "1");
        } else {
          localStorage.removeItem(AUTH_REMEMBER_STORAGE_KEY);
        }
      } catch (e) {}
    }

    function getAuthSessionStorage() {
      return getRememberPreference() ? localStorage : sessionStorage;
    }

    function persistAuthSession() {
      try {
        if (authSession) {
          getAuthSessionStorage().setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(authSession));
        }
      } catch (e) {}
    }

    function clearPersistedAuthSessions() {
      try {
        localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
        sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      } catch (e) {}
    }

    function restoreAuthSession() {
      try {
        const raw = (getRememberPreference() ? localStorage : sessionStorage).getItem(AUTH_SESSION_STORAGE_KEY);
        if (!raw) return false;
        const session = JSON.parse(raw);
        if (!session || !session.access_token || !session.user) return false;
        authSession = session;
        return true;
      } catch (e) {
        return false;
      }
    }

    function getOrCreateUserKey() {
      if (authSession && authSession.user && authSession.user.id) {
        return "sb_" + authSession.user.id;
      }
      try {
        let key = localStorage.getItem(USER_KEY_STORAGE);
        if (!key) {
          key = "u_" + (crypto.randomUUID ? crypto.randomUUID() : (Date.now() + "_" + Math.random().toString(36).slice(2, 10)));
          localStorage.setItem(USER_KEY_STORAGE, key);
        }
        return key;
      } catch (e) {
        return "u_fallback";
      }
    }

    function detectSource() {
      const ua = navigator.userAgent || "";
      if (/Android|wv/i.test(ua)) return "android";
      return "web";
    }

    const ADMIN_SUB = "ee449ea3-1621-440e-b9df-05f8a213ef02";

    function parseJwtPayload(token) {
      if (!token || typeof token !== "string") return null;
      const parts = token.split(".");
      if (parts.length < 2) return null;
      try {
        let base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (base64.length % 4) base64 += "=";
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const json = new TextDecoder().decode(bytes);
        return JSON.parse(json);
      } catch (e) {
        return null;
      }
    }

    function isAdminUser() {
      const token = authSession && authSession.access_token ? authSession.access_token : "";
      const payload = parseJwtPayload(token);
      return Boolean(payload && payload.sub === ADMIN_SUB);
    }

    function getAuthHeaders(extra) {
      const headers = Object.assign({}, extra || {});
      if (authSession && authSession.access_token) {
        headers.Authorization = "Bearer " + authSession.access_token;
      }
      return headers;
    }

    async function sendSubmission(payload, opts) {
      try {
        const res = await fetch(SUBMIT_URL, {
          method: "POST",
          headers: getAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
          keepalive: Boolean(opts && opts.keepalive),
        });
        if (!res.ok) {
          console.warn("제출 API 응답 오류:", res.status);
        }
      } catch (err) {
        console.warn("제출 API 전송 실패:", err);
      }
    }

    let wrongNotes = readStorage(WRONG_KEY, []);
    let answered = readStorage(ANS_KEY, {});
    let submittedAnswers = readStorage(SUBMITTED_KEY, {});
    let gradedQuestions = readStorage(GRADED_KEY, {});

    for (let i = 1; i <= 365; i++) {
      const op = document.createElement("option");
      op.value = String(i);
      op.title = i + "일차";
      op.textContent = "D" + i;
      if (i === todayDay) {
        op.style.fontWeight = "bold";
      }
      daySelect.appendChild(op);
    }

    function esc(s) {
      return String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function pickQuestionsForDay(day) {
      if (!Array.isArray(bank) || bank.length === 0) return [];
      if (quizCategory === "favorites" || bankIsServerSliced) {
        return bank.map(function (q, idx) {
          return {
            slot: idx,
            idx: idx,
            no: q.no ?? (idx + 1),
            total: bank.length,
            item: q
          };
        });
      }
      const count = Math.min(QUESTIONS_PER_DAY, bank.length);
      const startIdx = ((day - 1) * count) % bank.length;
      const list = [];
      for (let slot = 0; slot < count; slot++) {
        const idx = (startIdx + slot) % bank.length;
        list.push({
          slot: slot,
          idx: idx,
          no: bank[idx].no ?? (idx + 1),
          total: bank.length,
          item: bank[idx]
        });
      }
      return list;
    }

    function renderWrong() {
      const cntStr = String(wrongNotes.length);
      if (wrongCount) wrongCount.textContent = cntStr;
      const wrongModalCount = document.getElementById("wrongModalCount");
      if (wrongModalCount) wrongModalCount.textContent = cntStr;
      const openWrongNoteBtn = document.getElementById("openWrongNoteBtn");
      if (openWrongNoteBtn) openWrongNoteBtn.classList.toggle("has-items", wrongNotes.length > 0);
      if (!wrongList) return;
      if (!wrongNotes.length) {
        wrongList.innerHTML = '<div class="stats-empty" style="padding:28px 14px;">아직 기록된 오답이 없습니다.</div>';
        return;
      }
      const html = wrongNotes.slice().reverse().map(function (w, reverseIndex) {
        const dayPrefix = w.day === "관심" ? "관심" : ("Day " + esc(w.day));
        const sourceIndex = wrongNotes.length - 1 - reverseIndex;
        return '<div class="wrong-item" style="margin-bottom:8px; border-radius:10px; background:var(--surface); border:1px solid var(--border);">' +
          '<button type="button" class="wrong-delete-btn" data-wrong-index="' + sourceIndex + '" title="이 오답 삭제" aria-label="이 오답 삭제"><svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg></button>' +
          '<div style="color:var(--text); font-weight:600; line-height:1.45;"><span style="color:var(--primary); font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace; margin-right:6px;">[' + dayPrefix + ' · #' + esc(w.no) + ']</span>' + esc(w.q) + '</div>' +
          (w.picked ? '<div style="color:var(--bad-text); margin-top:6px; font-weight:600; font-size:0.82rem;">내 선택: ' + esc(w.picked) + '</div>' : '') +
          '<div style="color:var(--ok-text); margin-top:4px; font-weight:600; font-size:0.83rem;">정답: ' + esc(w.ans) + '</div>' +
          (w.ex ? '<div style="color:var(--muted); margin-top:4px; font-size:0.8rem; line-height:1.45;">' + esc(w.ex) + '</div>' : '') +
        '</div>';
      }).join("");
      wrongList.innerHTML = html;
    }

    let quizCategory = "essential";
    let favoriteIds = [];

    function getQuestionFavId(item, fallbackIdx) {
      if (!item) return "";
      return String(item.id ?? ("q_" + (item.no ?? ((fallbackIdx || 0) + 1))));
    }

    function getUserFavoriteStorageKey(userId) {
      return "auction_365_favs_" + userId;
    }

    function updateFavoriteUI() {
      const user = authSession && authSession.user ? authSession.user : null;
      const favCatBtn = document.getElementById("favCatBtn");
      const favCountBadge = document.getElementById("favCountBadge");
      if (favCatBtn) {
        favCatBtn.classList.toggle("hidden", !user);
      }
      if (favCountBadge) {
        favCountBadge.textContent = String(favoriteIds.length);
      }
    }

    let lastSyncedFavToken = "";
    let favoriteSyncPromise = null;

    async function syncFavoritesFromBackend(force, opts) {
      const user = authSession && authSession.user ? authSession.user : null;
      const token = authSession && authSession.access_token ? authSession.access_token : "";
      if (!user || !user.id || !token) return;
      if (!force && lastSyncedFavToken === token && favoriteSyncPromise) {
        return favoriteSyncPromise;
      }
      if (!force && lastSyncedFavToken === token) {
        return;
      }
      lastSyncedFavToken = token;
      favoriteSyncPromise = (async function () {
        try {
          const res = await fetch(FAVORITES_URL, {
            method: "GET",
            cache: "no-store",
            headers: getAuthHeaders(),
          });
          if (!res.ok) return;
          const data = await res.json();
          const list = Array.isArray(data && data.favoriteIds)
            ? data.favoriteIds
            : (Array.isArray(data && data.favorites) ? data.favorites : null);
          if (!list) return;
          if (!authSession || authSession.access_token !== token) return;
          favoriteIds = Array.from(new Set(list.map(String)));
          writeStorage(getUserFavoriteStorageKey(user.id), favoriteIds);
          updateFavoriteUI();
          if (quizCategory === "favorites" && !(opts && opts.fromLoadBank)) {
            loadBank();
          } else if (Array.isArray(bank) && bank.length > 0) {
            render();
          }
        } catch (err) {
          console.warn("백엔드 관심 목록 조회 대기 중:", err);
        } finally {
          favoriteSyncPromise = null;
        }
      })();
      return favoriteSyncPromise;
    }

    function syncFavoritesFromAuthSession() {
      const user = authSession && authSession.user ? authSession.user : null;
      if (!user || !user.id) {
        lastSyncedFavToken = "";
        favoriteSyncPromise = null;
        favoriteIds = [];
        updateFavoriteUI();
        return;
      }
      const metaFavs = user.user_metadata && Array.isArray(user.user_metadata.favorite_ids)
        ? user.user_metadata.favorite_ids.map(String)
        : null;
      const localFavs = readStorage(getUserFavoriteStorageKey(user.id), []);
      if (metaFavs !== null) {
        favoriteIds = Array.from(new Set(metaFavs));
        writeStorage(getUserFavoriteStorageKey(user.id), favoriteIds);
      } else {
        favoriteIds = Array.isArray(localFavs) ? Array.from(new Set(localFavs.map(String))) : [];
      }
      updateFavoriteUI();
      syncFavoritesFromBackend(false);
    }

    async function saveFavoritesToSupabaseFallback(nextIds) {
      if (!authSession || !authSession.access_token || !authSession.user) return;
      try {
        const res = await supabaseAuthRequest("/user", {
          method: "PUT",
          token: authSession.access_token,
          body: { data: { favorite_ids: nextIds } },
        });
        if (res && res.id && authSession) {
          authSession.user = res;
        } else if (res && res.user && authSession) {
          authSession.user = res.user;
        } else if (authSession && authSession.user) {
          authSession.user.user_metadata = Object.assign({}, authSession.user.user_metadata || {}, { favorite_ids: nextIds.slice() });
        }
      } catch (err) {
        console.warn("관심 문제 보조 저장 실패:", err);
      }
    }

    async function saveFavoriteToggleToBackend(qid, shouldFavorite, nextIds) {
      if (!authSession || !authSession.access_token || !authSession.user) return;
      const userId = authSession.user.id;
      try {
        const res = await fetch(
          QUESTION_FAVORITE_BASE_URL + "/" + encodeURIComponent(qid) + "/favorite",
          {
            method: "POST",
            headers: getAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ favorite: shouldFavorite }),
          }
        );
        if (!res.ok) {
          throw new Error("HTTP " + res.status);
        }
        const data = await res.json();
        if (data && typeof data.favoriteCount === "number" && Number.isFinite(data.favoriteCount)) {
          bank.forEach(function (q, idx) {
            if (getQuestionFavId(q, idx) === qid) {
              q.favoriteCount = Math.max(0, data.favoriteCount);
            }
          });
        }
        if (data && Array.isArray(data.favoriteIds)) {
          favoriteIds = Array.from(new Set(data.favoriteIds.map(String)));
          writeStorage(getUserFavoriteStorageKey(userId), favoriteIds);
          updateFavoriteUI();
        } else if (data && typeof data.isFavorite === "boolean") {
          const has = favoriteIds.includes(qid);
          if (data.isFavorite && !has) {
            favoriteIds = favoriteIds.concat([qid]);
          } else if (!data.isFavorite && has) {
            favoriteIds = favoriteIds.filter(function (id) { return id !== qid; });
          }
          writeStorage(getUserFavoriteStorageKey(userId), favoriteIds);
          updateFavoriteUI();
        }
        if (Array.isArray(bank) && bank.length > 0) {
          render();
        }
      } catch (err) {
        console.warn("백엔드 관심 저장 실패, 보조 저장소로 동기화:", err);
        await saveFavoritesToSupabaseFallback(nextIds);
      }
    }

    function getQuestionInterestCount(item, isFav) {
      if (item) {
        const raw = item.favoriteCount ?? item.favoritesCount ?? item.bookmarkCount ?? item.interestCount;
        if (typeof raw === "number" && Number.isFinite(raw)) {
          return Math.max(0, raw);
        }
      }
      return isFav ? 1 : 0;
    }

    function toggleFavoriteQuestion(qid) {
      const user = authSession && authSession.user ? authSession.user : null;
      if (!user || !user.id || !qid) return;
      const exists = favoriteIds.includes(qid);
      const shouldFavorite = !exists;
      if (exists) {
        favoriteIds = favoriteIds.filter(function (id) { return id !== qid; });
      } else {
        favoriteIds = favoriteIds.concat([qid]);
      }
      const delta = exists ? -1 : 1;
      bank.forEach(function (q, idx) {
        if (getQuestionFavId(q, idx) === qid) {
          ["favoriteCount", "favoritesCount", "bookmarkCount", "interestCount"].forEach(function (k) {
            if (typeof q[k] === "number" && Number.isFinite(q[k])) {
              q[k] = Math.max(0, q[k] + delta);
            }
          });
        }
      });
      writeStorage(getUserFavoriteStorageKey(user.id), favoriteIds);
      updateFavoriteUI();
      if (quizCategory === "favorites") {
        bank = bank.filter(function (q, idx) {
          return favoriteIds.includes(getQuestionFavId(q, idx));
        });
        if (currentQuizIndex >= bank.length) {
          currentQuizIndex = Math.max(0, bank.length - 1);
        }
      }
      render();
      saveFavoriteToggleToBackend(qid, shouldFavorite, favoriteIds.slice());
    }

    function renderRightsBadges(qText) {
      if (!qText) return '';
      const badges = [];
      if (/말소기준권리/i.test(qText)) badges.push('<span class="rights-badge key">⚖️ 말소기준권리</span>');
      if (/대항력/i.test(qText)) badges.push('<span class="rights-badge success">🛡️ 대항력</span>');
      if (/확정일자/i.test(qText)) badges.push('<span class="rights-badge">📅 확정일자</span>');
      if (/근저당권|저당권/i.test(qText)) badges.push('<span class="rights-badge">🏠 근저당권</span>');
      if (/가압류|압류/i.test(qText)) badges.push('<span class="rights-badge">⚠️ 가압류·압류</span>');
      if (/가처분|가등기/i.test(qText)) badges.push('<span class="rights-badge danger">🚨 가등기·가처분</span>');
      if (/소액임차인|최우선변제/i.test(qText)) badges.push('<span class="rights-badge success">💰 소액임차인</span>');
      if (/소멸|인수/i.test(qText)) badges.push('<span class="rights-badge key">🔄 소멸·인수</span>');
      if (badges.length === 0) {
        badges.push('<span class="rights-badge">🏠 권리분석 실전</span>');
      }
      return '<div class="rights-timeline">' + badges.join("") + '</div>';
    }

    function getAnswerStorageKey(entry) {
      const qid = entry.item && entry.item.id ? entry.item.id : entry.idx;
      if (quizCategory === "favorites") return "fav_" + qid;
      return activeDay + "_" + qid;
    }

    function readAnsweredForEntry(entry) {
      const idKey = getAnswerStorageKey(entry);
      if (answered[idKey] !== undefined) return answered[idKey];
      if (quizCategory === "essential" && !bankIsServerSliced) {
        const legacyKey = activeDay + "_" + entry.idx;
        if (answered[legacyKey] !== undefined) return answered[legacyKey];
      }
      return undefined;
    }

    function isEntryGraded(entry) {
      if (!entry) return false;
      const idKey = getAnswerStorageKey(entry);
      if (gradedQuestions[idKey]) return true;
      if (quizCategory === "essential" && !bankIsServerSliced) {
        const legacyKey = activeDay + "_" + entry.idx;
        if (gradedQuestions[legacyKey]) return true;
      }
      return false;
    }

    function isSetGraded(dayItems) {
      return Array.isArray(dayItems) && dayItems.length > 0 && dayItems.every(isEntryGraded);
    }

    function renderScore(dayItems) {
      if (scoreLabel) scoreLabel.textContent = "";
    }

    let currentQuizIndex = 0;
    let gradeWarningMsg = "";
    let isStudyCardFlipped = false;
    let serverBankMeta = { message: "", allSolved: false, hasNewQuestions: true };

    function buildFallbackStudyHints(item) {
      const text = String((item && item.q) || "") + " " + String((item && item.topic) || "");
      const hints = [];
      if (/말소기준권리/.test(text)) {
        hints.push("• 말소기준권리(근저당·저당·압류·가압류·담보가등기·강제경매개시결정 중 최선순위)보다 앞서 성립한 권리는 인수, 뒤의 권리는 원칙적으로 매각으로 소멸합니다.");
      }
      if (/대항력/.test(text)) {
        hints.push("• 주택임대차보호법상 대항력은 '주택의 인도(점유)'와 '주민등록(전입신고)'을 마친 다음 날 0시부터 제3자에게 효력이 발생합니다.");
      }
      if (/확정일자|우선변제/.test(text)) {
        hints.push("• 확정일자 우선변제권은 대항요건과 확정일자를 모두 갖춘 날(전입익일과 확정일자 중 늦은 시점) 기준으로 후순위 권리자보다 우선 변제받습니다.");
      }
      if (/소액임차인|최우선변제/.test(text)) {
        hints.push("• 소액임차인 최우선변제권은 첫 경매개시결정 등기 전에 대항요건을 갖추고 배당요구 종기까지 유지하며 적법하게 배당요구한 경우 일정 금액을 우선 배당받습니다.");
      }
      if (/배당요구/.test(text)) {
        hints.push("• 배당요구 종기까지 배당요구가 필요한 권리(우선변제권 임차인·임의적 배당요구권자 등)인지, 당연배당 대상(경매신청 채권자·첫 경매개시결정 등기 전 근저당/가압류 등)인지 구분하세요.");
      }
      if (/근저당|저당/.test(text)) {
        hints.push("• 선순위 근저당권은 실행 시 말소기준권리가 되며, 피담보채권 확정 시점과 채권최고액 범위가 배당 계산의 핵심입니다.");
      }
      if (/가압류|압류/.test(text)) {
        hints.push("• 첫 경매개시결정 등기 전 가압류는 별도 배당요구 없이도 당연배당 대상이 되며, 전 소유자(매도인)의 가압류가 인수되는지 여부도 함께 점검해야 합니다.");
      }
      if (/가등기|가처분/.test(text)) {
        hints.push("• 말소기준권리보다 앞선 소유권이전청구권 보전 가등기나 처분금지가처분은 매수인에게 인수될 수 있어 담보가등기인지 순위보전가등기인지 구별이 필수입니다.");
      }
      if (/유치권/.test(text)) {
        hints.push("• 유치권은 등기 없이 점유와 견련성 있는 채권으로 성립하며, 경매개시결정(압류) 효력 발생 전 점유를 개시했는지 여부가 대항력 판단 기준입니다.");
      }
      if (/법정지상권/.test(text)) {
        hints.push("• 법정지상권(민법 제366조 및 관습법)은 저당권 설정 당시 또는 매매 등 처분 당시 토지와 건물이 동일 소유였는지 여부가 핵심 성립 요건입니다.");
      }
      if (/전세권/.test(text)) {
        hints.push("• 전세권은 등기부 을구에 설정되는 물권으로, 선순위 전세권자가 배당요구를 하거나 경매를 신청하면 소멸하고 그렇지 않으면 매수인에게 인수됩니다.");
      }
      if (hints.length === 0) {
        hints.push("• 권리의 성립 시점(등기 접수일 vs 전입신고 익일 0시)을 시간순으로 나열해 말소기준권리와의 선·후순위를 먼저 판별해 보세요.");
      }
      return hints.join("\n");
    }

    const studyInfoInFlight = {};
    const studyInfoErrorMap = {};

    function buildStudyInfoBoxInnerHtml(item, qId) {
      const rawStudyInfo = item && typeof item.studyInfo === "string" ? item.studyInfo.trim() : "";
      const isLoading = Boolean(qId && studyInfoInFlight[qId]);
      const errMsg = qId ? (studyInfoErrorMap[qId] || "") : "";
      const canRegen = isAdminUser() && Boolean(qId);

      if (isLoading) {
        return (
          '<div class="study-info-label"><span class="study-info-label-main">✨ AI 학습 정보 생성 중</span></div>' +
          '<div class="study-loading-wrap" role="status" aria-live="polite">' +
            '<div class="study-spinner" aria-hidden="true"></div>' +
            '<div class="study-loading-copy">' +
              '<span class="study-loading-title">AI가 이 문항의 핵심 학습 정보를 만들고 있습니다...</span>' +
              '<span class="study-loading-sub">생성된 학습 정보는 DB에 저장되어 다음부터 바로 표시됩니다.</span>' +
            '</div>' +
          '</div>'
        );
      }

      if (rawStudyInfo) {
        const regenBtnHtml = canRegen
          ? '<button type="button" class="study-regen-btn" id="regenStudyInfoBtn" title="AI로 학습 정보 다시 생성">↻ AI 재생성</button>'
          : '';
        return (
          '<div class="study-info-label">' +
            '<span class="study-info-label-main">💡 핵심 법리 · 학습 포인트</span>' +
            regenBtnHtml +
          '</div>' +
          '<div class="study-info-text">' + esc(rawStudyInfo) + '</div>'
        );
      }

      const errHtml = errMsg
        ? ('<div class="study-error-box">' +
            '<span>학습 정보를 불러오지 못했습니다: ' + esc(errMsg) + '</span>' +
            '<button type="button" class="study-retry-btn" id="retryStudyInfoBtn">↻ 다시 요청</button>' +
          '</div>')
        : '';

      return (
        '<div class="study-info-label">' +
          '<span class="study-info-label-main">💡 권리분석 핵심 개념 정리</span>' +
          (qId ? '<button type="button" class="study-regen-btn" id="retryStudyInfoBtn">✨ AI 학습정보 생성</button>' : '') +
        '</div>' +
        errHtml +
        '<div class="study-info-text">' + esc(buildFallbackStudyHints(item)) + '</div>' +
        '<div class="study-fallback-note">전용 학습 정보가 아직 없어 출제 주제·키워드 기반 핵심 정리를 함께 표시하고 있습니다.</div>'
      );
    }

    function refreshStudyInfoBoxDom(item, qId) {
      const backEl = document.getElementById("quizStudyBackCard");
      const boxEl = document.getElementById("studyInfoBox");
      if (!backEl || !boxEl) return;
      if (backEl.getAttribute("data-study-qid") !== String(qId)) return;
      boxEl.innerHTML = buildStudyInfoBoxInnerHtml(item, qId);
      const retryBtn = boxEl.querySelector("#retryStudyInfoBtn");
      if (retryBtn) {
        retryBtn.addEventListener("click", function () {
          ensureQuestionStudyInfo(item, qId, false);
        });
      }
      const regenBtn = boxEl.querySelector("#regenStudyInfoBtn");
      if (regenBtn) {
        regenBtn.addEventListener("click", function () {
          ensureQuestionStudyInfo(item, qId, true);
        });
      }
    }

    async function ensureQuestionStudyInfo(item, qId, forceRegenerate) {
      if (!item || !qId) return null;
      const existing = typeof item.studyInfo === "string" ? item.studyInfo.trim() : "";
      if (existing && !forceRegenerate) return existing;
      if (studyInfoInFlight[qId]) return studyInfoInFlight[qId];

      delete studyInfoErrorMap[qId];
      const reqPromise = (async function () {
        try {
          const bodyPayload = {};
          if (forceRegenerate) bodyPayload.force = true;
          const res = await fetch(
            QUESTION_STUDY_INFO_BASE_URL + "/" + encodeURIComponent(qId) + "/study-info",
            {
              method: "POST",
              headers: getAuthHeaders({ "Content-Type": "application/json" }),
              body: JSON.stringify(bodyPayload),
            }
          );
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data || data.ok === false) {
            throw new Error((data && data.error) || ("HTTP " + res.status));
          }
          const nextInfo = typeof data.studyInfo === "string" ? data.studyInfo.trim() : "";
          if (!nextInfo) {
            throw new Error("생성된 학습 정보가 비어 있습니다.");
          }
          item.studyInfo = nextInfo;
          if (Array.isArray(bank)) {
            bank.forEach(function (q, idx) {
              if (getQuestionFavId(q, idx) === qId) {
                q.studyInfo = nextInfo;
              }
            });
          }
          delete studyInfoErrorMap[qId];
          return nextInfo;
        } catch (err) {
          studyInfoErrorMap[qId] = err && err.message ? err.message : "요청 실패";
          return null;
        } finally {
          delete studyInfoInFlight[qId];
          refreshStudyInfoBoxDom(item, qId);
        }
      })();

      studyInfoInFlight[qId] = reqPromise;
      refreshStudyInfoBoxDom(item, qId);
      return reqPromise;
    }

    async function submitGradeBatch(payload, fallbackPayloads) {
      if (!payload || !Array.isArray(payload.answers) || payload.answers.length === 0) return;
      try {
        const res = await fetch(GRADE_URL, {
          method: "POST",
          headers: getAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          throw new Error("HTTP " + res.status);
        }
        const data = await res.json();
        if (!data || data.ok === false) {
          throw new Error((data && data.error) || "일괄 채점 응답 오류");
        }
        if (typeof applyRankPayload === "function" && data.rank) {
          applyRankPayload(data.rank);
        } else if (typeof fetchMyRank === "function") {
          fetchMyRank(true);
        }
      } catch (err) {
        console.warn("일괄 채점 API 대기 중, 단건 제출 API로 폴백:", err);
        (fallbackPayloads || []).forEach(function (itemPayload) {
          sendSubmission(itemPayload);
        });
        if (typeof fetchMyRank === "function") {
          setTimeout(function () { fetchMyRank(true); }, 800);
        }
      }
    }

    function gradeCurrentSet(dayItems) {
      if (!Array.isArray(dayItems) || dayItems.length === 0) return false;
      const answeredCount = dayItems.filter(function (entry) {
        return readAnsweredForEntry(entry) !== undefined;
      }).length;
      if (answeredCount === 0) {
        gradeWarningMsg = "최소 1개 이상 보기를 선택한 뒤 채점해 주세요.";
        render();
        return false;
      }

      gradeWarningMsg = "";
      const noteDay = quizCategory === "favorites" ? "관심" : activeDay;
      const userKey = getOrCreateUserKey();
      const source = detectSource();
      const batchAnswers = [];
      const fallbackPayloads = [];

      dayItems.forEach(function (entry) {
        const key = getAnswerStorageKey(entry);
        gradedQuestions[key] = true;
        const chosen = readAnsweredForEntry(entry);
        if (chosen === undefined) return;

        const item = entry.item;
        const isCorrect = chosen === item.answer;
        const questionId = String(item.id ?? ("q_" + entry.no));
        const selectedOption = String(item.options[chosen] ?? chosen);

        if (!isCorrect) {
          const pickedText = item.options && item.options[chosen] !== undefined ? String(item.options[chosen]) : "";
          const existingIdx = wrongNotes.findIndex(function (w) { return w.day === noteDay && w.no === entry.no; });
          const noteRecord = {
            day: noteDay,
            no: entry.no,
            q: item.q,
            picked: pickedText,
            ans: item.options[item.answer],
            ex: item.explain
          };
          if (existingIdx === -1) {
            wrongNotes.push(noteRecord);
          } else {
            wrongNotes[existingIdx] = noteRecord;
          }
          writeStorage(WRONG_KEY, wrongNotes);
        } else {
          const beforeLen = wrongNotes.length;
          wrongNotes = wrongNotes.filter(function (w) { return !(w.day === noteDay && w.no === entry.no); });
          if (wrongNotes.length !== beforeLen) {
            writeStorage(WRONG_KEY, wrongNotes);
          }
        }

        if (submittedAnswers[key] !== chosen) {
          submittedAnswers[key] = chosen;
          batchAnswers.push({
            questionId: questionId,
            selectedIndex: chosen,
            selectedOption: selectedOption,
            isCorrect: isCorrect,
          });
          fallbackPayloads.push({
            userKey: userKey,
            day: activeDay,
            questionId: questionId,
            selectedOption: selectedOption,
            isCorrect: isCorrect,
            source: source,
          });
        }
      });

      writeStorage(GRADED_KEY, gradedQuestions);
      writeStorage(SUBMITTED_KEY, submittedAnswers);
      renderWrong();
      render();

      if (batchAnswers.length > 0) {
        submitGradeBatch({
          userKey: userKey,
          day: activeDay,
          category: quizCategory,
          source: source,
          answers: batchAnswers,
        }, fallbackPayloads);
      }
      return true;
    }

    function render() {
      const scoreWrongGroup = document.getElementById("scoreWrongGroup");
      const quickCreateAnyoneBtn = document.getElementById("quickCreateAnyoneBtn");
      if (quizMetaVault) {
        if (quickCreateAnyoneBtn) quizMetaVault.appendChild(quickCreateAnyoneBtn);
        if (scoreWrongGroup) quizMetaVault.appendChild(scoreWrongGroup);
      }
      const isToday = activeDay === todayDay;
      if (daySelect) {
        daySelect.value = String(activeDay);
      }
      if (daySelectWrap) {
        daySelectWrap.classList.toggle("is-today", isToday);
        daySelectWrap.classList.toggle("hidden", quizCategory !== "essential");
        daySelectWrap.title = (isToday ? "시작 1일차 (오늘) · " : "") + "D" + activeDay;
      }
      if (dayTodayIndicator) {
        dayTodayIndicator.classList.toggle("active", isToday);
        dayTodayIndicator.title = isToday ? "D1 (오늘)" : ("D" + activeDay);
      }

      if (quickCreateAnyoneBtn) {
        quickCreateAnyoneBtn.classList.toggle("hidden", quizCategory !== "anyone");
      }

      const dayItems = pickQuestionsForDay(activeDay);
      quizList.innerHTML = "";

      if (dayItems.length === 0) {
        currentQuizIndex = 0;
        isStudyCardFlipped = false;
        const emptyStudySlot = document.getElementById("cardStudySlot");
        if (emptyStudySlot) emptyStudySlot.innerHTML = "";
        if (quizCategory === "favorites") {
          quizList.innerHTML =
            '<article class="q-card">' +
              '<div class="q-text" style="margin-bottom:6px;">아직 관심 문제로 체크한 문항이 없습니다.</div>' +
              '<div class="sub-note" style="margin-top:0; margin-bottom:14px;">문제를 풀면서 우측 상단의 ☆ 관심 버튼을 누르면 이곳에 모아볼 수 있습니다.</div>' +
              '<button type="button" class="btn-primary" id="emptyGoEssentialBtn">필수 문제 풀기</button>' +
            '</article>';
          const goEssentialBtn = document.getElementById("emptyGoEssentialBtn");
          if (goEssentialBtn) goEssentialBtn.addEventListener("click", function () { selectQuizCategory("essential"); });
        } else if (quizCategory === "anyone") {
          const isLevelFiltered = quizDiffMode === "하" || quizDiffMode === "중" || quizDiffMode === "상";
          const emptyMsg = serverBankMeta.message || (isLevelFiltered ? ("누구나 문제 중 난이도(" + esc(quizDiffMode) + ") 문항이 없습니다.") : "아직 등록된 누구나 문제가 없습니다.");
          quizList.innerHTML =
            '<article class="q-card">' +
              '<div class="q-text" style="margin-bottom:6px;">' + esc(emptyMsg) + '</div>' +
              (isLevelFiltered
                ? '<button type="button" class="btn-primary" id="emptyGoRankDiffBtn">내 랭크 맞춤으로 보기</button>'
                : '<button type="button" class="btn-primary" id="emptyGoCreateBtn">첫 누구나 문제 등록하기</button>') +
            '</article>';
          const goRankBtn = document.getElementById("emptyGoRankDiffBtn");
          if (goRankBtn) goRankBtn.addEventListener("click", function () { selectQuizDiffMode("rank"); });
          const goBtn = document.getElementById("emptyGoCreateBtn");
          if (goBtn) goBtn.addEventListener("click", function () { switchMode("create"); });
        } else {
          const isLevelFiltered = quizDiffMode === "하" || quizDiffMode === "중" || quizDiffMode === "상";
          const isAllSolved = Boolean(serverBankMeta.allSolved);
          const emptyMsg = isAllSolved
            ? (serverBankMeta.message || "신규 문제가 없습니다. 현재 등록된 모든 문제를 이미 풀었습니다.")
            : (serverBankMeta.message || (isLevelFiltered ? ("선택한 난이도(" + esc(quizDiffMode) + ")의 문항이 없습니다.") : "문항을 불러오지 못했습니다."));
          quizList.innerHTML =
            '<article class="q-card">' +
              '<div class="q-text" style="margin-bottom:6px;">' + esc(emptyMsg) + '</div>' +
              (isAllSolved
                ? '<div class="sub-note" style="margin-top:0; margin-bottom:14px;">이미 풀이한 Day 일차를 선택하면 제출했던 내 답안과 해설을 다시 복습할 수 있습니다.</div>'
                : (isLevelFiltered ? '<div class="sub-note" style="margin-top:0; margin-bottom:14px;">내 랭크 맞춤이나 전체 모드로 변경해 문제를 풀어 보세요.</div><button type="button" class="btn-primary" id="emptyGoRankDiffBtn">내 랭크 맞춤으로 보기</button>' : '')) +
            '</article>';
          const goRankBtn = document.getElementById("emptyGoRankDiffBtn");
          if (goRankBtn) goRankBtn.addEventListener("click", function () { selectQuizDiffMode("rank"); });
        }
        renderScore([]);
        return;
      }

      if (currentQuizIndex >= dayItems.length) {
        currentQuizIndex = dayItems.length - 1;
      }
      if (currentQuizIndex < 0) {
        currentQuizIndex = 0;
      }

      const entry = dayItems[currentQuizIndex];
      const key = getAnswerStorageKey(entry);
      const chosen = readAnsweredForEntry(entry);
      const done = chosen !== undefined;
      const setGraded = isSetGraded(dayItems);
      const entryGraded = isEntryGraded(entry);
      const showAnswerReveal = setGraded || entryGraded;
      const item = entry.item;

      const optsHtml = item.options.map(function (txt, i) {
        let cls = "opt-btn";
        let stateMark = "";
        if (showAnswerReveal) {
          if (i === item.answer) {
            cls += " correct";
            stateMark = '<span class="opt-state-mark">정답 ✓</span>';
          } else if (i === chosen) {
            cls += " wrong";
            stateMark = '<span class="opt-state-mark">오답 ✕</span>';
          }
        } else if (done && i === chosen) {
          cls += " selected";
          stateMark = '<span class="opt-state-mark">선택 ✓</span>';
        }
        return '<button type="button" class="' + cls + '" data-i="' + i + '"' + (showAnswerReveal ? ' disabled' : '') + '><span>' + esc(txt) + '</span>' + stateMark + '</button>';
      }).join("");

      const catLabel = item.categoryLabel || (item.category === "anyone" ? "누구나 문제" : "필수 문제");
      const tag = catLabel + " · " + (item.level ? "복잡도 " + item.level : "권리분석") + (item.topic ? " · " + item.topic : "");
      const rightsBadgesHtml = renderRightsBadges(item.q + " " + item.topic);
      const progressPct = ((currentQuizIndex + 1) / dayItems.length) * 100;
      const isLoggedIn = Boolean(authSession && authSession.user);
      const qFavId = getQuestionFavId(item, entry.idx);
      const isFav = isLoggedIn && favoriteIds.includes(qFavId);
      const favCount = getQuestionInterestCount(item, isFav);
      const starIconSvg = function (filled) {
        return '<svg width="14" height="14" viewBox="0 0 24 24" fill="' + (filled ? 'var(--fav-accent)' : 'none') + '" stroke="var(--fav-accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
      };
      const favBtnHtml = isLoggedIn
        ? ('<button type="button" class="fav-toggle-btn' + (isFav ? ' active' : '') + '" id="toggleFavBtn" aria-pressed="' + String(isFav) + '" title="' + (isFav ? '관심 문제 해제' : '관심 문제 체크') + '">' + starIconSvg(isFav) + '<span>관심</span><span class="fav-count-num">' + favCount + '</span></button>')
        : ('<span class="fav-count-badge' + (favCount > 0 ? ' has-count' : '') + '" title="관심 수 (로그인 시 관심 문제로 체크 가능)" aria-label="관심 수 ' + favCount + '">' + starIconSvg(favCount > 0) + '<span>관심</span><span class="fav-count-num">' + favCount + '</span></span>');
      const cardFavSlot = document.getElementById("cardFavSlot");
      if (cardFavSlot) {
        cardFavSlot.innerHTML = favBtnHtml;
        const slotToggleBtn = cardFavSlot.querySelector("#toggleFavBtn");
        if (slotToggleBtn) {
          slotToggleBtn.addEventListener("click", function () {
            toggleFavoriteQuestion(qFavId);
          });
        }
      }

      const commentEntryCache = questionCommentsCache[qFavId];
      const commentBtnCountText = commentEntryCache && commentEntryCache.count > 0 ? ('<span class="comment-count-num">' + commentEntryCache.count + '</span>') : '';
      const commentBtnCls = "comment-trigger-btn" + (commentEntryCache && commentEntryCache.count > 0 ? " has-comments" : "");
      const commentIconSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
      const cardCommentSlot = document.getElementById("cardCommentSlot");
      if (cardCommentSlot) {
        cardCommentSlot.innerHTML =
          '<button type="button" class="' + commentBtnCls + '" id="cardCommentBtn" data-comment-qid="' + esc(qFavId) + '" aria-label="질문 및 의견 보기" title="의견 보기">' +
            commentIconSvg + '<span>의견</span>' + commentBtnCountText +
          '</button>';
        const slotCommentBtn = cardCommentSlot.querySelector("#cardCommentBtn");
        if (slotCommentBtn) {
          slotCommentBtn.addEventListener("click", function () {
            openCommentsModal(qFavId, entry.no);
          });
        }
      }

      if (setGraded) {
        let correctTotal = 0;
        let wrongAttempted = 0;
        const stripHtml = dayItems.map(function (it, qIdx) {
          const val = readAnsweredForEntry(it);
          const ok = val !== undefined && val === it.item.answer;
          const wrong = val !== undefined && val !== it.item.answer;
          if (ok) correctTotal++;
          if (wrong) wrongAttempted++;
          const chipCls = "grade-chip" + (ok ? " is-ok" : (wrong ? " is-bad" : "")) + (qIdx === currentQuizIndex ? " current" : "");
          const mark = ok ? "O" : (wrong ? "X" : "–");
          return '<button type="button" class="' + chipCls + '" data-jump-idx="' + qIdx + '">' + (qIdx + 1) + " " + mark + "</button>";
        }).join("");
        const ratePct = Math.round((correctTotal / dayItems.length) * 100);
        const subText = wrongAttempted > 0
          ? ("오답 " + wrongAttempted + "문항이 오답노트에 저장되었습니다. 번호를 눌러 해설을 확인해 보세요.")
          : (correctTotal === dayItems.length
            ? "모든 문제를 맞혔습니다! 번호를 눌러 해설을 복습할 수 있습니다."
            : "채점이 완료되었습니다. 번호를 눌러 정답과 해설을 확인해 보세요.");
        const summaryCard = document.createElement("div");
        summaryCard.className = "grade-summary-card";
        summaryCard.innerHTML =
          '<div class="grade-summary-top">' +
            '<span class="grade-summary-score">채점 완료 · 정답 <span style="color:var(--primary);">' + correctTotal + ' / ' + dayItems.length + '</span> (' + ratePct + '%)</span>' +
            (wrongAttempted > 0 ? '<button type="button" class="wrong-note-trigger-btn has-items" id="summaryOpenWrongBtn">📝 오답노트 보기</button>' : '') +
          '</div>' +
          '<div class="grade-summary-sub">' + subText + '</div>' +
          '<div class="grade-strip">' + stripHtml + '</div>';
        summaryCard.querySelectorAll("[data-jump-idx]").forEach(function (chipBtn) {
          chipBtn.addEventListener("click", function () {
            isStudyCardFlipped = false;
            currentQuizIndex = Number(chipBtn.getAttribute("data-jump-idx"));
            render();
          });
        });
        const summaryWrongBtn = summaryCard.querySelector("#summaryOpenWrongBtn");
        if (summaryWrongBtn) {
          summaryWrongBtn.addEventListener("click", openWrongModal);
        }
        quizList.appendChild(summaryCard);
      }

      const explainStatusHtml = showAnswerReveal
        ? ('<div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--border); font-size:0.76rem; color:var(--ok-text);">' +
            (done
              ? '✓ 채점이 완료되었습니다. 다시 풀려면 상단의 \'다시풀기\'를 눌러 주세요.'
              : '미응답 문항입니다. 정답과 해설을 확인한 뒤 다음 문제로 넘어가세요.') +
          '</div>')
        : '';

      const isLast = currentQuizIndex === dayItems.length - 1;
      const unansweredItems = [];
      if (!setGraded && isLast) {
        dayItems.forEach(function (it, qIdx) {
          if (readAnsweredForEntry(it) === undefined) {
            unansweredItems.push(qIdx);
          }
        });
      }
      const unansweredHtml = (!setGraded && isLast && unansweredItems.length > 0)
        ? ('<div class="unanswered-hint-row"><span>미선택 문항:</span>' +
            unansweredItems.map(function (qIdx) {
              return '<button type="button" class="unanswered-jump-btn" data-jump-idx="' + qIdx + '">' + (qIdx + 1) + '번</button>';
            }).join("") +
          '</div>')
        : '';

      const flipScene = document.createElement("div");
      flipScene.className = "q-flip-scene";

      const flipInner = document.createElement("div");
      flipInner.id = "quizFlipInner";
      flipInner.className = "q-flip-inner" + (isStudyCardFlipped ? " is-flipped" : "");

      const frontCard = document.createElement("article");
      frontCard.className = "q-card q-flip-face q-flip-front";
      frontCard.setAttribute("aria-hidden", String(isStudyCardFlipped));
      frontCard.innerHTML =
        '<div class="q-card-meta-row" id="cardMetaRow"></div>' +
        '<div class="quiz-progress-bar-wrap"><div class="quiz-progress-bar-fill" style="width:' + progressPct + '%"></div></div>' +
        '<div class="q-num"><span><span class="q-num-accent">문제 ' + (currentQuizIndex + 1) + " / " + dayItems.length + "</span> · " + esc(tag) + " · #" + entry.no + '</span><span>진행률 ' + Math.round(progressPct) + '%</span></div>' +
        rightsBadgesHtml +
        '<div class="q-text">' + esc(item.q) + '</div>' +
        '<div class="opts">' + optsHtml + '</div>' +
        unansweredHtml +
        '<div class="explain' + (showAnswerReveal ? " show" : "") + '">' + esc(item.explain || "해설이 등록되지 않은 문항입니다.") + explainStatusHtml + "</div>";

      const backCard = document.createElement("article");
      backCard.id = "quizStudyBackCard";
      backCard.setAttribute("data-study-qid", qFavId);
      backCard.className = "q-card q-flip-face q-flip-back";
      backCard.setAttribute("aria-hidden", String(!isStudyCardFlipped));
      backCard.innerHTML =
        '<div class="study-back-header">' +
          '<span class="study-back-badge">📖 학습 정보 · 핵심 가이드</span>' +
          '<span class="study-back-meta">문제 ' + (currentQuizIndex + 1) + ' / ' + dayItems.length + ' · #' + entry.no + (item.level ? ' · 난이도 ' + esc(item.level) : '') + '</span>' +
        '</div>' +
        '<div class="study-back-topic">' + esc(item.topic || catLabel) + '</div>' +
        rightsBadgesHtml +
        '<div class="study-back-q-ref">' +
          '<span class="study-back-q-ref-label">출제 문항 확인</span>' +
          esc(item.q) +
        '</div>' +
        '<div class="study-info-box" id="studyInfoBox">' +
          buildStudyInfoBoxInnerHtml(item, qFavId) +
        '</div>' +
        '<div class="study-back-footer">' +
          '<button type="button" class="study-back-quiz-btn" id="flipToQuizBtn">✏️ 퀴즈 풀기 ↺</button>' +
        '</div>';

      const pencilIconSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;" aria-hidden="true"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>';
      const cardStudySlot = document.getElementById("cardStudySlot");
      if (cardStudySlot) {
        cardStudySlot.innerHTML =
          '<button type="button" class="study-flip-btn" id="flipToStudyBtn" aria-expanded="' + String(isStudyCardFlipped) + '" aria-controls="quizStudyBackCard" title="학습 정보 보기" aria-label="학습 정보 보기">' +
            pencilIconSvg + '<span>학습</span>' +
          '</button>';
      }

      const cardMetaRow = frontCard.querySelector("#cardMetaRow");
      if (cardMetaRow) {
        if (quickCreateAnyoneBtn) cardMetaRow.appendChild(quickCreateAnyoneBtn);
        if (scoreWrongGroup) cardMetaRow.appendChild(scoreWrongGroup);
      }

      if (!showAnswerReveal) {
        frontCard.querySelectorAll(".opt-btn").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const picked = Number(btn.getAttribute("data-i"));
            answered[key] = picked;
            gradeWarningMsg = "";
            writeStorage(ANS_KEY, answered);
            render();
          });
        });
      }

      frontCard.querySelectorAll("[data-jump-idx]").forEach(function (jumpBtn) {
        jumpBtn.addEventListener("click", function () {
          isStudyCardFlipped = false;
          currentQuizIndex = Number(jumpBtn.getAttribute("data-jump-idx"));
          render();
        });
      });

      const flipToStudyBtn = frontCard.querySelector("#flipToStudyBtn");
      const flipToQuizBtn = backCard.querySelector("#flipToQuizBtn");

      function syncFlipCardAccessibility() {
        frontCard.setAttribute("aria-hidden", String(isStudyCardFlipped));
        backCard.setAttribute("aria-hidden", String(!isStudyCardFlipped));
        if (isStudyCardFlipped) {
          frontCard.setAttribute("inert", "");
          backCard.removeAttribute("inert");
        } else {
          backCard.setAttribute("inert", "");
          frontCard.removeAttribute("inert");
        }
        if (flipToStudyBtn) flipToStudyBtn.setAttribute("aria-expanded", String(isStudyCardFlipped));
      }

      function setCardFlippedState(nextFlipped) {
        isStudyCardFlipped = Boolean(nextFlipped);
        flipInner.classList.toggle("is-flipped", isStudyCardFlipped);
        syncFlipCardAccessibility();
      }

      syncFlipCardAccessibility();

      if (flipToStudyBtn) {
        flipToStudyBtn.addEventListener("click", function () {
          setCardFlippedState(true);
          const hasStudy = item && typeof item.studyInfo === "string" && item.studyInfo.trim();
          if (!hasStudy && qFavId) {
            ensureQuestionStudyInfo(item, qFavId, false);
          }
        });
      }
      if (flipToQuizBtn) {
        flipToQuizBtn.addEventListener("click", function () {
          setCardFlippedState(false);
        });
      }

      flipInner.appendChild(frontCard);
      flipInner.appendChild(backCard);
      flipScene.appendChild(flipInner);
      quizList.appendChild(flipScene);

      refreshStudyInfoBoxDom(item, qFavId);

      if (qFavId && (!commentEntryCache || !commentEntryCache.loaded)) {
        fetchQuestionComments(qFavId, false);
      }

      if (gradeWarningMsg && !setGraded && isLast) {
        const warnBox = document.createElement("div");
        warnBox.className = "grade-inline-warn";
        warnBox.textContent = gradeWarningMsg;
        quizList.appendChild(warnBox);
      }

      const navBar = document.createElement("div");
      navBar.className = "quiz-nav-bar";
      const isFavMode = quizCategory === "favorites";
      let nextBtnText = "다음 문제 ➔";
      let nextBtnDisabled = false;
      if (isLast) {
        if (!setGraded) {
          nextBtnText = "채점하기 ✓";
        } else if (isFavMode) {
          nextBtnText = dayItems.length > 1 ? "처음으로 ↺" : "마지막 문제";
          nextBtnDisabled = dayItems.length <= 1;
        } else {
          nextBtnText = "다음 Day로 이동 ➔";
        }
      }
      navBar.innerHTML =
        '<button type="button" class="quiz-nav-btn" id="prevQuizBtn"' + (currentQuizIndex === 0 ? " disabled" : "") + '>◀ 이전 문제</button>' +
        '<button type="button" class="quiz-nav-btn btn-primary-action" id="nextQuizBtn"' + (nextBtnDisabled ? " disabled" : "") + '>' + nextBtnText + '</button>';

      function scrollQuizTop() {
        const appContent = document.querySelector(".app-content");
        if (appContent) appContent.scrollTo({ top: 0, behavior: "smooth" });
      }

      navBar.querySelector("#prevQuizBtn").addEventListener("click", function () {
        gradeWarningMsg = "";
        isStudyCardFlipped = false;
        if (currentQuizIndex > 0) {
          currentQuizIndex--;
          render();
          scrollQuizTop();
        }
      });

      navBar.querySelector("#nextQuizBtn").addEventListener("click", function () {
        if (!isLast) {
          gradeWarningMsg = "";
          isStudyCardFlipped = false;
          currentQuizIndex++;
          render();
          scrollQuizTop();
          return;
        }
        if (!setGraded) {
          if (gradeCurrentSet(dayItems)) {
            scrollQuizTop();
          }
          return;
        }
        if (isFavMode) {
          currentQuizIndex = 0;
          render();
          scrollQuizTop();
        } else {
          if (activeDay < 365) {
            activeDay++;
          } else {
            activeDay = 1;
          }
          currentQuizIndex = 0;
          try { localStorage.setItem(QUIZ_ACTIVE_DAY_KEY, String(activeDay)); } catch (e) {}
          if (quizCategory === "favorites") {
            render();
          } else {
            loadBank();
          }
          scrollQuizTop();
        }
      });

      quizList.appendChild(navBar);

      renderScore(dayItems);
    }

    function syncQuizDiffUI() {
      document.querySelectorAll("[data-diffmode]").forEach(function (btn) {
        const isActive = btn.getAttribute("data-diffmode") === quizDiffMode;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-pressed", String(isActive));
      });
      renderRankDifficultyStrip();
    }

    function renderRankDifficultyStrip() {
      const strip = document.getElementById("rankDifficultyStrip");
      if (!strip) return;
      if (quizCategory === "favorites") {
        strip.innerHTML = '<span>관심 문제에서는 체크한 문항 전체가 표시되며, 필수·누구나 문제에 이 설정이 적용됩니다.</span>';
        strip.classList.remove("hidden");
        return;
      }
      if (quizDiffMode === "rank" && currentRankDifficulty && currentRankDifficulty.applied) {
        const rd = currentRankDifficulty;
        const mix = rd.actualMix || rd.targetMix || {};
        const easy = Number(mix.easy || 0);
        const medium = Number(mix.medium || 0);
        const hard = Number(mix.hard || 0);
        const iconHtml = typeof renderTierEmblemSvg === "function"
          ? renderTierEmblemSvg(rd.tier || "lv1", 14)
          : "";
        const reusedText = rd.reusedCount > 0
          ? (" · 재출제 " + rd.reusedCount)
          : (typeof rd.unsolvedCount === "number" ? (" · 미풀이 " + rd.unsolvedCount) : "");
        strip.innerHTML =
          '<span style="display:inline-flex; align-items:center; gap:4px;" class="rank-diff-strip-strong">' +
            iconHtml + esc(rd.tierLabel || "Lv1 임차인 (후순위)") + ' 맞춤' +
          '</span>' +
          '<span class="rank-diff-mix">하 ' + easy + ' · 중 ' + medium + ' · 상 ' + hard + '</span>' +
          '<span>' + esc(rd.description || "") + esc(reusedText) + '</span>';
        strip.classList.remove("hidden");
      } else if (quizDiffMode === "rank") {
        strip.innerHTML = '<span>내 랭크·점수에 맞춰 난이도 비율을 자동 배분해 출제합니다.</span>';
        strip.classList.remove("hidden");
      } else if (quizDiffMode === "하" || quizDiffMode === "중" || quizDiffMode === "상") {
        strip.innerHTML =
          '<span class="rank-diff-strip-strong">난이도 고정: ' + esc(quizDiffMode) + '</span>' +
          '<span>선택한 난이도 기준으로 출제합니다.</span>';
        strip.classList.remove("hidden");
      } else {
        strip.innerHTML = '<span>랭크 맞춤 없이 기본 순서대로 5문항씩 출제합니다.</span>';
        strip.classList.remove("hidden");
      }
    }

    function selectQuizDiffMode(mode) {
      const allowed = ["rank", "all", "하", "중", "상"];
      quizDiffMode = allowed.includes(mode) ? mode : "rank";
      try { localStorage.setItem(QUIZ_DIFF_KEY, quizDiffMode); } catch (e) {}
      currentQuizIndex = 0;
      gradeWarningMsg = "";
      isStudyCardFlipped = false;
      syncQuizDiffUI();
      loadBank();
    }

    async function loadBank() {
      const reqSeq = ++bankRequestSeq;
      isStudyCardFlipped = false;
      serverBankMeta = { message: "", allSolved: false, hasNewQuestions: true };
      const catNames = { all: "전체", essential: "필수 문제", anyone: "누구나 문제", favorites: "관심 문제" };
      if (sourceLabel) sourceLabel.textContent = (catNames[quizCategory] || "전체") + " 문항을 불러오는 중...";
      syncQuizDiffUI();
      try {
        const isFav = quizCategory === "favorites";
        const params = new URLSearchParams();
        params.set("category", isFav ? "all" : quizCategory);
        if (!isFav) {
          params.set("day", String(activeDay));
          params.set("limit", String(QUESTIONS_PER_DAY));
          params.set("autoStudyInfo", "false");
          const hasToken = Boolean(authSession && authSession.access_token);
          if (quizDiffMode === "rank") {
            params.set("matchRank", "true");
            if (!hasToken) params.set("userKey", getOrCreateUserKey());
          } else if (quizDiffMode === "하" || quizDiffMode === "중" || quizDiffMode === "상") {
            params.set("level", quizDiffMode);
            params.set("matchRank", "false");
            if (!hasToken) params.set("userKey", getOrCreateUserKey());
          } else {
            params.set("matchRank", "false");
          }
        }
        const url = QUESTIONS_URL + "?" + params.toString();
        const [r] = await Promise.all([
          fetch(url, { cache: "no-store", headers: getAuthHeaders() }),
          isFav ? syncFavoritesFromBackend(true, { fromLoadBank: true }) : Promise.resolve(),
        ]);
        if (!r.ok) throw new Error("HTTP " + r.status);
        const d = await r.json();
        if (reqSeq !== bankRequestSeq) return;
        const arr = Array.isArray(d) ? d : (Array.isArray(d && d.questions) ? d.questions : null);
        bankIsServerSliced = !isFav;
        currentRankDifficulty = (!isFav && d && d.rankDifficulty) ? d.rankDifficulty : null;
        serverBankMeta = {
          message: d && typeof d.message === "string" ? d.message : "",
          allSolved: Boolean(d && d.allSolved),
          hasNewQuestions: d && typeof d.hasNewQuestions === "boolean" ? d.hasNewQuestions : true,
        };
        if (arr && arr.length > 0) {
          if (isFav) {
            bank = arr.filter(function (q, idx) {
              return favoriteIds.includes(getQuestionFavId(q, idx));
            });
            if (sourceLabel) sourceLabel.textContent = "내 관심 문제 " + bank.length + "문항";
          } else {
            bank = arr;
            arr.forEach(function (q, idx) {
              if (q && q.isSubmitted && (typeof q.selectedOptionIndex === "number" || typeof q.selectedIndex === "number")) {
                const chosen = typeof q.selectedOptionIndex === "number" ? q.selectedOptionIndex : q.selectedIndex;
                const storageKey = activeDay + "_" + (q.id ?? idx);
                const legacyKey = activeDay + "_" + idx;
                answered[storageKey] = chosen;
                answered[legacyKey] = chosen;
                submittedAnswers[storageKey] = chosen;
                submittedAnswers[legacyKey] = chosen;
                gradedQuestions[storageKey] = true;
                gradedQuestions[legacyKey] = true;

                if (q.submissionIsCorrect === false) {
                  const options = Array.isArray(q.options) ? q.options : [];
                  const pickedText = options[chosen] !== undefined ? String(options[chosen]) : "";
                  const correctText = options[q.answer] !== undefined ? String(options[q.answer]) : "";
                  const existingIdx = wrongNotes.findIndex(function (w) { return w.day === activeDay && w.no === (q.no ?? (idx + 1)); });
                  const noteRecord = {
                    day: activeDay,
                    no: q.no ?? (idx + 1),
                    q: q.q,
                    picked: pickedText,
                    ans: correctText,
                    ex: q.explain,
                  };
                  if (existingIdx === -1) {
                    wrongNotes.push(noteRecord);
                  } else {
                    wrongNotes[existingIdx] = noteRecord;
                  }
                }
              }
            });
            writeStorage(ANS_KEY, answered);
            writeStorage(SUBMITTED_KEY, submittedAnswers);
            writeStorage(GRADED_KEY, gradedQuestions);
            writeStorage(WRONG_KEY, wrongNotes);
            renderWrong();
            if (sourceLabel) sourceLabel.textContent = (catNames[quizCategory] || "전체") + " " + arr.length + "문항";
          }
        } else {
          bank = [];
          if (sourceLabel) {
            sourceLabel.textContent = serverBankMeta.message || ((catNames[quizCategory] || "전체") + "에 등록된 문항이 없습니다.");
          }
        }
      } catch (e) {
        if (reqSeq !== bankRequestSeq) return;
        bank = [];
        bankIsServerSliced = false;
        currentRankDifficulty = null;
        serverBankMeta = { message: "", allSolved: false, hasNewQuestions: true };
        if (sourceLabel) sourceLabel.textContent = "문항 로드 실패 (" + e.message + ")";
      }
      if (currentQuizIndex >= bank.length) currentQuizIndex = 0;
      renderRankDifficultyStrip();
      render();
    }

    const modeQuizBtn = document.getElementById("modeQuizBtn");
    const modeStatsBtn = document.getElementById("modeStatsBtn");
    const quizHeaderArea = document.getElementById("quizHeaderArea");
    const createHeaderArea = document.getElementById("createHeaderArea");
    const authHeaderArea = document.getElementById("authHeaderArea");
    const statsHeaderArea = document.getElementById("statsHeaderArea");
    const quizView = document.getElementById("quizView");
    const createView = document.getElementById("createView");
    const authView = document.getElementById("authView");
    const statsView = document.getElementById("statsView");
    const headerAuthBtn = document.getElementById("headerAuthBtn");
    const headerAuthIcon = document.getElementById("headerAuthIcon");
    const headerAuthText = document.getElementById("headerAuthText");
    const authStatusText = document.getElementById("authStatusText");
    const authGuestActions = document.getElementById("authGuestActions");
    const authUserActions = document.getElementById("authUserActions");
    const openLoginBtn = document.getElementById("openLoginBtn");
    const openSignupBtn = document.getElementById("openSignupBtn");
    const logoutBtn = document.getElementById("logoutBtn");
    const createAuthorNote = document.getElementById("createAuthorNote");
    const authTabLogin = document.getElementById("authTabLogin");
    const authTabSignup = document.getElementById("authTabSignup");
    const authBackBtn = document.getElementById("authBackBtn");
    const authForm = document.getElementById("authForm");
    const authEmail = document.getElementById("authEmail");
    const authNicknameWrap = document.getElementById("authNicknameWrap");
    const authNickname = document.getElementById("authNickname");
    const authPassword = document.getElementById("authPassword");
    const authPasswordConfirmWrap = document.getElementById("authPasswordConfirmWrap");
    const authPasswordConfirm = document.getElementById("authPasswordConfirm");
    const authRememberMe = document.getElementById("authRememberMe");
    const authRememberWrap = document.getElementById("authRememberWrap");
    const authFeedback = document.getElementById("authFeedback");
    const authSubmitBtn = document.getElementById("authSubmitBtn");
    const authForgotBtn = document.getElementById("authForgotBtn");
    const authHeaderSub = document.getElementById("authHeaderSub");
    const recoveryForm = document.getElementById("recoveryForm");
    const recoveryPassword = document.getElementById("recoveryPassword");
    const recoveryPasswordConfirm = document.getElementById("recoveryPasswordConfirm");
    const recoveryFeedback = document.getElementById("recoveryFeedback");
    const recoverySubmitBtn = document.getElementById("recoverySubmitBtn");
    const statsList = document.getElementById("statsList");
    const statsStatusLabel = document.getElementById("statsStatusLabel");
    const sumSubmissions = document.getElementById("sumSubmissions");
    const sumCorrectSplit = document.getElementById("sumCorrectSplit");
    const sumCorrectRate = document.getElementById("sumCorrectRate");
    const sumSourceNote = document.getElementById("sumSourceNote");
    const sumAnsweredQuestions = document.getElementById("sumAnsweredQuestions");
    const sumUnmatchedNote = document.getElementById("sumUnmatchedNote");
    const statsSortSelect = document.getElementById("statsSortSelect");
    const statsSearchInput = document.getElementById("statsSearchInput");
    const statsLevelSelect = document.getElementById("statsLevelSelect");
    const statsAuthorSelect = document.getElementById("statsAuthorSelect");
    const statsTopicInput = document.getElementById("statsTopicInput");
    const statsResetFiltersBtn = document.getElementById("statsResetFiltersBtn");
    const refreshStatsBtn = document.getElementById("refreshStatsBtn");

    const createForm = document.getElementById("createForm");
    const createLevel = document.getElementById("createLevel");
    const createTopic = document.getElementById("createTopic");
    const createQ = document.getElementById("createQ");
    const createExplain = document.getElementById("createExplain");
    const createFeedback = document.getElementById("createFeedback");
    const createSubmitBtn = document.getElementById("createSubmitBtn");
    const goSolveAnyoneBtn = document.getElementById("goSolveAnyoneBtn");

    let activeMode = "quiz";
    let authMode = "login";
    let statsSource = "all";
    let statsCategory = "all";
    let statsLevel = "";
    let statsAuthorKey = "";
    let statsTopic = "";
    let statsSearch = "";
    let statsData = null;
    let statsFilterTimer = null;
    let statsRequestSeq = 0;
    const knownStatsLevels = new Set(["하", "중", "상"]);
    const knownStatsAuthors = new Set(["admin", "ai-auto-scheduler"]);

    function translateSupabaseError(raw) {
      const msg = String(raw || "");
      const low = msg.toLowerCase();
      if (low.includes("invalid login credentials")) return "이메일 또는 비밀번호가 올바르지 않습니다.";
      if (low.includes("email not confirmed")) return "이메일 인증이 완료되지 않았습니다. 받은 편지함의 인증 링크를 먼저 클릭해 주세요.";
      if (low.includes("user already registered") || low.includes("already been registered")) return "이미 가입된 이메일 주소입니다.";
      if (low.includes("at least 6 characters")) return "비밀번호는 6자 이상이어야 합니다.";
      if (low.includes("invalid format") || low.includes("unable to validate email")) return "올바른 이메일 형식을 입력해 주세요.";
      if (low.includes("rate limit")) return "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.";
      if (low.includes("same password") || low.includes("different from the old password")) return "이전과 다른 새 비밀번호를 입력해 주세요.";
      return msg || "인증 요청 중 오류가 발생했습니다.";
    }

    async function supabaseAuthRequest(path, options) {
      const opts = options || {};
      const headers = {
        apikey: SUPABASE_KEY,
        "Content-Type": "application/json",
      };
      if (opts.token) {
        headers.Authorization = "Bearer " + opts.token;
      }
      const res = await fetch(SUPABASE_URL + "/auth/v1" + path, {
        method: opts.method || "GET",
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
      const text = await res.text();
      let data = {};
      if (text) {
        try { data = JSON.parse(text); } catch (e) { data = { msg: text }; }
      }
      if (!res.ok) {
        const errMsg = data.msg || data.error_description || data.error || ("HTTP " + res.status);
        throw new Error(translateSupabaseError(errMsg));
      }
      return data;
    }

    async function refreshAuthSession() {
      if (!authSession || !authSession.refresh_token) return false;
      try {
        const data = await supabaseAuthRequest("/token?grant_type=refresh_token", {
          method: "POST",
          body: { refresh_token: authSession.refresh_token },
        });
        if (!data.access_token) throw new Error("토큰 갱신 응답에 access_token이 없습니다.");
        const user = data.user || await supabaseAuthRequest("/user", { method: "GET", token: data.access_token });
        authSession = {
          access_token: data.access_token,
          refresh_token: data.refresh_token || authSession.refresh_token,
          user: user,
        };
        persistAuthSession();
        updateAuthUI();
        return true;
      } catch (e) {
        return false;
      }
    }

    function startAuthRefreshTimer() {
      if (authRefreshTimer) clearInterval(authRefreshTimer);
      if (!authSession) return;
      authRefreshTimer = setInterval(refreshAuthSession, AUTH_REFRESH_INTERVAL_MS);
    }

    let userProfileState = {
      loaded: false,
      nickname: "",
      displayName: "",
      needsNickname: false,
      nicknameStatus: "GUEST",
      suggestedNickname: "",
      nicknameMessage: "",
    };
    let lastNicknamePromptedUserId = "";
    let signupNicknameCheckResult = { checkedValue: "", available: false, message: "" };
    let signupNicknameDebounce = null;
    let modalNicknameCheckResult = { checkedValue: "", available: false, message: "" };
    let modalNicknameDebounce = null;

    function resetUserProfileState() {
      userProfileState = {
        loaded: false,
        nickname: "",
        displayName: "",
        needsNickname: false,
        nicknameStatus: "GUEST",
        suggestedNickname: "",
        nicknameMessage: "",
      };
      lastNicknamePromptedUserId = "";
    }

    function validateNicknameLocal(raw) {
      const val = String(raw || "").trim();
      if (!val) {
        return { valid: false, value: "", message: "닉네임을 입력해 주세요." };
      }
      if (val.length < 2 || val.length > 20) {
        return { valid: false, value: val, message: "닉네임은 2자 이상 20자 이하로 입력해 주세요." };
      }
      if (/@/.test(val)) {
        return { valid: false, value: val, message: "이메일 형식(@)은 닉네임으로 사용할 수 없습니다." };
      }
      return { valid: true, value: val, message: "" };
    }

    async function checkNicknameAvailability(raw, opts) {
      const local = validateNicknameLocal(raw);
      if (!local.valid) {
        return { ok: true, valid: false, available: false, isMine: false, message: local.message, nickname: local.value };
      }
      const res = await fetch(NICKNAME_CHECK_URL + "?nickname=" + encodeURIComponent(local.value), {
        method: "GET",
        cache: "no-store",
        headers: (opts && opts.withAuth === false) ? {} : getAuthHeaders(),
      });
      const data = await res.json().catch(function () { return {}; });
      if (!res.ok) {
        throw new Error((data && data.error) || ("닉네임 확인 실패 (HTTP " + res.status + ")"));
      }
      return data;
    }

    async function saveProfileNickname(raw) {
      const local = validateNicknameLocal(raw);
      if (!local.valid) {
        throw new Error(local.message);
      }
      const res = await fetch(PROFILE_NICKNAME_URL, {
        method: "PUT",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ nickname: local.value }),
      });
      const data = await res.json().catch(function () { return {}; });
      if (!res.ok || data.ok === false) {
        throw new Error((data && (data.error || data.message)) || ("닉네임 저장 실패 (HTTP " + res.status + ")"));
      }
      const savedNick = String(data.nickname || local.value).trim();
      userProfileState = Object.assign({}, userProfileState, {
        loaded: true,
        nickname: savedNick,
        displayName: savedNick,
        needsNickname: false,
        nicknameStatus: data.nicknameStatus || "SET",
        nicknameMessage: "",
      });
      if (authSession && authSession.user) {
        authSession.user.user_metadata = Object.assign({}, authSession.user.user_metadata || {}, { nickname: savedNick });
        persistAuthSession();
      }
      Object.keys(questionCommentsCache).forEach(function (k) {
        delete questionCommentsCache[k];
      });
      updateAuthUI();
      if (typeof fetchMyRank === "function") fetchMyRank(true);
      if (rankModal && rankModal.classList.contains("open") && typeof fetchRankLeaderboard === "function") {
        fetchRankLeaderboard(true);
      }
      if (commentsModal && commentsModal.classList.contains("open") && activeCommentQid) {
        fetchQuestionComments(activeCommentQid, true);
      }
      return data;
    }

    async function syncUserProfileFromBackend(opts) {
      const token = authSession && authSession.access_token ? authSession.access_token : "";
      const userId = authSession && authSession.user && authSession.user.id ? String(authSession.user.id) : "";
      if (!token || !userId) {
        resetUserProfileState();
        updateAuthUI();
        return null;
      }
      try {
        const res = await fetch(AUTH_ME_URL, {
          method: "GET",
          cache: "no-store",
          headers: getAuthHeaders(),
        });
        if (!res.ok) return null;
        const me = await res.json();
        if (!authSession || authSession.access_token !== token) return null;

        let nextNick = me && me.nickname ? String(me.nickname).trim() : "";
        let needsNick = Boolean(me && me.needsNickname);
        let nickStatus = String((me && me.nicknameStatus) || (nextNick ? "SET" : "REQUIRED"));
        const suggested = me && me.suggestedNickname ? String(me.suggestedNickname).trim() : "";
        const nickMsg = me && me.nicknameMessage ? String(me.nicknameMessage).trim() : "";

        // 이메일 회원가입 시 user_metadata에 담아둔 닉네임이 있고 백엔드 DB에 아직 미등록이면 자동 등록 시도
        const metaNick = (authSession.user && authSession.user.user_metadata && authSession.user.user_metadata.nickname)
          ? String(authSession.user.user_metadata.nickname).trim()
          : "";
        if (!nextNick && needsNick && nickStatus === "REQUIRED" && metaNick && validateNicknameLocal(metaNick).valid) {
          try {
            const saved = await saveProfileNickname(metaNick);
            if (saved && saved.nickname) {
              nextNick = String(saved.nickname).trim();
              needsNick = false;
              nickStatus = "SET";
            }
          } catch (autoErr) {
            // 중복 등 저장 불가 시 아래에서 닉네임 설정 모달 유도
          }
        }

        userProfileState = {
          loaded: true,
          nickname: nextNick,
          displayName: String((me && me.displayName) || nextNick || ""),
          needsNickname: needsNick,
          nicknameStatus: nickStatus,
          suggestedNickname: suggested || (!nextNick ? metaNick : ""),
          nicknameMessage: nickMsg,
        };

        if (nextNick && authSession && authSession.user) {
          const prevMeta = authSession.user.user_metadata && authSession.user.user_metadata.nickname
            ? String(authSession.user.user_metadata.nickname).trim()
            : "";
          if (prevMeta !== nextNick) {
            authSession.user.user_metadata = Object.assign({}, authSession.user.user_metadata || {}, { nickname: nextNick });
            persistAuthSession();
          }
        }

        updateAuthUI();

        if (userProfileState.needsNickname && !(opts && opts.skipPrompt) && lastNicknamePromptedUserId !== userId) {
          lastNicknamePromptedUserId = userId;
          openNicknameModal(true);
        }
        return me;
      } catch (err) {
        return null;
      }
    }

    function updateAuthUI() {
      const user = authSession && authSession.user ? authSession.user : null;
      const menuNicknameRow = document.getElementById("menuNicknameRow");
      const menuNicknameValue = document.getElementById("menuNicknameValue");
      const menuEditNicknameBtn = document.getElementById("menuEditNicknameBtn");
      if (user) {
        const profileNick = userProfileState.nickname ? String(userProfileState.nickname).trim() : "";
        const metaNick = user.user_metadata && user.user_metadata.nickname ? String(user.user_metadata.nickname).trim() : "";
        const nick = profileNick || metaNick;
        const emailPrefix = user.email ? user.email.split("@")[0] : "";
        const shortName = nick || emailPrefix || "내 계정";
        const display = nick ? (nick + " (" + (user.email || "") + ")") : (user.email || "로그인 사용자");

        if (headerAuthBtn) {
          headerAuthBtn.classList.add("hidden");
          headerAuthBtn.classList.remove("logged-in");
        }
        const menuAccountDisplay = document.getElementById("menuAccountDisplay");
        const menuLoginBtn = document.getElementById("menuLoginBtn");
        const menuLogoutBtn = document.getElementById("menuLogoutBtn");
        if (menuAccountDisplay) menuAccountDisplay.textContent = display;
        if (menuLoginBtn) menuLoginBtn.classList.add("hidden");
        if (menuLogoutBtn) menuLogoutBtn.classList.remove("hidden");
        if (menuNicknameRow) {
          menuNicknameRow.classList.remove("hidden");
          menuNicknameRow.classList.toggle("needs-setup", Boolean(userProfileState.needsNickname));
        }
        if (menuNicknameValue) {
          menuNicknameValue.textContent = nick || "미설정";
        }
        if (menuEditNicknameBtn) {
          menuEditNicknameBtn.textContent = userProfileState.needsNickname ? "⚠️ 닉네임 등록" : "✏️ 변경";
        }

        if (authStatusText) {
          authStatusText.textContent = "";
          const strong = document.createElement("strong");
          strong.textContent = display;
          authStatusText.appendChild(strong);
          authStatusText.appendChild(document.createTextNode(" 님 로그인됨"));
        }
        if (authGuestActions) authGuestActions.classList.add("hidden");
        if (authUserActions) authUserActions.classList.remove("hidden");
        if (createAuthorNote) createAuthorNote.textContent = "작성자: " + display;
      } else {
        if (headerAuthBtn) {
          headerAuthBtn.classList.remove("hidden");
          headerAuthBtn.classList.remove("logged-in");
          headerAuthBtn.title = "로그인";
          headerAuthBtn.setAttribute("aria-label", "로그인");
        }
        if (headerAuthIcon) {
          headerAuthIcon.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>';
        }
        if (headerAuthText) {
          headerAuthText.textContent = "";
          headerAuthText.classList.add("hidden");
        }
        const menuAccountDisplay = document.getElementById("menuAccountDisplay");
        const menuLoginBtn = document.getElementById("menuLoginBtn");
        const menuLogoutBtn = document.getElementById("menuLogoutBtn");
        if (menuAccountDisplay) menuAccountDisplay.textContent = "게스트 모드로 이용 중";
        if (menuLoginBtn) menuLoginBtn.classList.remove("hidden");
        if (menuLogoutBtn) menuLogoutBtn.classList.add("hidden");
        if (menuNicknameRow) {
          menuNicknameRow.classList.add("hidden");
          menuNicknameRow.classList.remove("needs-setup");
        }

        if (authStatusText) authStatusText.textContent = "게스트 모드로 이용 중";
        if (authGuestActions) authGuestActions.classList.remove("hidden");
        if (authUserActions) authUserActions.classList.add("hidden");
        if (createAuthorNote) createAuthorNote.textContent = "작성자: 게스트 (로그인 시 계정으로 기록됩니다)";
      }

      syncFavoritesFromAuthSession();
      if (typeof syncCommentComposerAuth === "function") {
        syncCommentComposerAuth();
      }
      if (typeof syncRankAuthChange === "function") {
        syncRankAuthChange();
      }
      if (!user && quizCategory === "favorites") {
        selectQuizCategory("essential");
      } else if (Array.isArray(bank) && bank.length > 0) {
        render();
      }

      const admin = isAdminUser();
      const menuModeSection = document.getElementById("menuModeSection");
      const menuAccountSection = document.getElementById("menuAccountSection");
      const menuAdminSection = document.getElementById("menuAdminSection");
      const copyAdminTokenBtn = document.getElementById("copyAdminTokenBtn");
      const adminTokenFallbackWrap = document.getElementById("adminTokenFallbackWrap");
      const adminTokenInput = document.getElementById("adminTokenInput");
      const menuTokenFallbackWrap = document.getElementById("menuTokenFallbackWrap");
      const menuTokenInput = document.getElementById("menuTokenInput");
      if (menuModeSection) {
        menuModeSection.classList.toggle("hidden", !admin);
      }
      if (modeStatsBtn) {
        modeStatsBtn.classList.toggle("hidden", !admin);
      }
      if (menuAdminSection) {
        menuAdminSection.classList.toggle("hidden", !admin);
      }
      if (copyAdminTokenBtn) {
        copyAdminTokenBtn.classList.toggle("hidden", !admin);
      }
      if (!admin) {
        if (adminTokenFallbackWrap) adminTokenFallbackWrap.classList.add("hidden");
        if (adminTokenInput) adminTokenInput.value = "";
        if (menuTokenFallbackWrap) menuTokenFallbackWrap.classList.add("hidden");
        if (menuTokenInput) menuTokenInput.value = "";
        const adminAutoSubmitModalEl = document.getElementById("adminAutoSubmitModal");
        if (adminAutoSubmitModalEl) adminAutoSubmitModalEl.classList.remove("open");
        const studyInfoAutoModalEl = document.getElementById("studyInfoAutoModal");
        if (studyInfoAutoModalEl) studyInfoAutoModalEl.classList.remove("open");
        if (typeof stopStudyAutoTimer === "function") stopStudyAutoTimer();
        if (activeMode === "stats") {
          switchMode("quiz");
        }
      } else if (typeof syncStudyAutoScheduler === "function") {
        syncStudyAutoScheduler();
      }
    }

    function setAuthMode(mode) {
      authMode = mode;
      const isLogin = mode === "login";
      const isSignup = mode === "signup";
      const isRecovery = mode === "recovery";

      if (authTabLogin) {
        authTabLogin.classList.toggle("active", isLogin);
        authTabLogin.setAttribute("aria-selected", String(isLogin));
      }
      if (authTabSignup) {
        authTabSignup.classList.toggle("active", isSignup);
        authTabSignup.setAttribute("aria-selected", String(isSignup));
        authTabSignup.textContent = isSignup ? "로그인하기" : "회원가입";
      }

      const authCardTitle = document.getElementById("authCardTitle");
      if (authCardTitle) {
        authCardTitle.classList.toggle("hidden", isLogin);
        authCardTitle.textContent = isLogin ? "" : (isSignup ? "회원가입" : "비밀번호 재설정");
      }
      const authBottomSwitchText = document.getElementById("authBottomSwitchText");
      if (authBottomSwitchText) {
        authBottomSwitchText.textContent = isSignup ? "이미 계정이 있으신가요? " : "계정이 없으신가요? ";
      }
      const authBottomSignupBtn = document.getElementById("authBottomSignupBtn");
      if (authBottomSignupBtn) {
        authBottomSignupBtn.textContent = isSignup ? "로그인" : "회원가입";
      }

      const authPasswordLabel = document.getElementById("authPasswordLabel");
      if (authPasswordLabel) {
        authPasswordLabel.textContent = isSignup ? "비밀번호 (6자 이상)" : "비밀번호";
      }

      const authSocialWrap = document.getElementById("authSocialWrap");
      if (authSocialWrap) {
        authSocialWrap.classList.toggle("hidden", isRecovery);
      }
      const authBottomSwitchWrap = document.getElementById("authBottomSwitchWrap");
      if (authBottomSwitchWrap) {
        authBottomSwitchWrap.classList.toggle("hidden", isRecovery);
      }

      authForm.classList.toggle("hidden", isRecovery);
      recoveryForm.classList.toggle("hidden", !isRecovery);
      authNicknameWrap.classList.toggle("hidden", !isSignup);
      if (authNickname) {
        authNickname.required = isSignup;
      }
      const authNicknameCheckMsgEl = document.getElementById("authNicknameCheckMsg");
      if (authNicknameCheckMsgEl && !isSignup) {
        authNicknameCheckMsgEl.className = "nickname-check-msg hidden";
        authNicknameCheckMsgEl.textContent = "";
      }
      signupNicknameCheckResult = { checkedValue: "", available: false, message: "" };
      authPasswordConfirmWrap.classList.toggle("hidden", !isSignup);
      authPasswordConfirm.required = isSignup;
      authForgotBtn.classList.toggle("hidden", !isLogin);
      if (authRememberWrap) authRememberWrap.classList.toggle("hidden", !isLogin);
      if (authRememberMe) authRememberMe.checked = getRememberPreference();
      authPassword.setAttribute("autocomplete", isLogin ? "current-password" : "new-password");
      authSubmitBtn.textContent = isLogin ? "로그인" : "가입하기";
      if (authHeaderArea) {
        authHeaderArea.classList.toggle("hidden", activeMode !== "auth" || isLogin);
      }
      authHeaderSub.textContent = isRecovery
        ? "이메일 링크로 인증되었습니다. 새 비밀번호를 설정해 주세요."
        : (isSignup ? "사용하실 닉네임과 이메일·비밀번호를 입력해 가입해 주세요." : "");
      authFeedback.className = "hidden";
      recoveryFeedback.className = "hidden";
    }

    function showAuthFeedback(type, msg) {
      authFeedback.className = "form-msg " + (type === "ok" ? "ok" : "err");
      authFeedback.textContent = msg;
    }

    function showRecoveryFeedback(type, msg) {
      recoveryFeedback.className = "form-msg " + (type === "ok" ? "ok" : "err");
      recoveryFeedback.textContent = msg;
    }

    const menuModal = document.getElementById("menuModal");
    const menuToggleBtn = document.getElementById("menuToggleBtn");
    const closeMenuBtn = document.getElementById("closeMenuBtn");

    const THEME_STORAGE_KEY = "auction_365_theme_v1";
    const ALLOWED_THEMES = ["default", "light", "sepia", "forest"];

    function getSavedTheme() {
      try {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        return ALLOWED_THEMES.includes(saved) ? saved : "default";
      } catch (e) {
        return "default";
      }
    }

    function applyTheme(themeId, persist) {
      const next = ALLOWED_THEMES.includes(themeId) ? themeId : "default";
      document.documentElement.setAttribute("data-theme", next);
      if (persist) {
        try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (e) {}
      }
      document.querySelectorAll("#themeOptionsGrid .theme-option-btn").forEach(function (btn) {
        const isMatch = btn.getAttribute("data-theme-id") === next;
        btn.classList.toggle("active", isMatch);
        btn.setAttribute("aria-pressed", String(isMatch));
      });
    }

    document.querySelectorAll("#themeOptionsGrid .theme-option-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyTheme(btn.getAttribute("data-theme-id"), true);
      });
    });

    applyTheme(getSavedTheme(), false);

    if (menuToggleBtn) {
      menuToggleBtn.addEventListener("click", function () {
        menuModal.classList.add("open");
      });
    }
    if (closeMenuBtn) {
      closeMenuBtn.addEventListener("click", function () {
        menuModal.classList.remove("open");
      });
    }
    if (menuModal) {
      menuModal.addEventListener("click", function (e) {
        if (e.target === menuModal) menuModal.classList.remove("open");
      });
    }

    function switchMode(mode) {
      if (mode === "stats" && !isAdminUser()) {
        mode = "quiz";
      }
      activeMode = mode;
      const isQuiz = mode === "quiz";
      const isCreate = mode === "create";
      const isAuth = mode === "auth";
      const isStats = mode === "stats";

      modeQuizBtn.classList.toggle("active", isQuiz);
      modeStatsBtn.classList.toggle("active", isStats);
      modeQuizBtn.setAttribute("aria-selected", String(isQuiz));
      modeStatsBtn.setAttribute("aria-selected", String(isStats));

      quizHeaderArea.classList.toggle("hidden", !isQuiz);
      quizView.classList.toggle("hidden", !isQuiz);
      createHeaderArea.classList.toggle("hidden", !isCreate);
      createView.classList.toggle("hidden", !isCreate);
      authHeaderArea.classList.toggle("hidden", !isAuth || authMode === "login");
      authView.classList.toggle("hidden", !isAuth);
      statsHeaderArea.classList.toggle("hidden", !isStats);
      statsView.classList.toggle("hidden", !isStats);

      if (menuModal) menuModal.classList.remove("open");

      if (isStats) {
        loadStats();
      }
    }

    function selectQuizCategory(cat) {
      gradeWarningMsg = "";
      isStudyCardFlipped = false;
      quizCategory = cat;
      currentQuizIndex = 0;
      document.querySelectorAll("[data-qcat]").forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-qcat") === cat);
      });
      if (daySelectWrap) {
        daySelectWrap.classList.toggle("hidden", cat !== "essential");
      }
      if (menuModal) menuModal.classList.remove("open");
      loadBank();
    }

    function showCreateFeedback(type, text, showSolveBtn) {
      createFeedback.className = "form-msg " + (type === "ok" ? "ok" : "err");
      createFeedback.textContent = text;
      goSolveAnyoneBtn.classList.toggle("hidden", !showSolveBtn);
    }

    const createStudyInfo = document.getElementById("createStudyInfo");

    createForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      const topic = createTopic.value.trim();
      const qText = createQ.value.trim();
      const explain = createExplain.value.trim();
      const studyInfo = createStudyInfo ? createStudyInfo.value.trim() : "";
      const level = createLevel.value || "중";
      const optInputs = Array.from(document.querySelectorAll(".create-opt-input"));
      const checkedRadio = document.querySelector('input[name="createAnswer"]:checked');
      const rawAnsIdx = checkedRadio ? Number(checkedRadio.value) : 0;

      const filteredOptions = [];
      let mappedAnswer = -1;
      optInputs.forEach(function (input, idx) {
        const val = input.value.trim();
        if (val) {
          if (idx === rawAnsIdx) mappedAnswer = filteredOptions.length;
          filteredOptions.push(val);
        }
      });

      if (!topic || !qText) {
        showCreateFeedback("err", "주제와 문제 내용을 입력해 주세요.", false);
        return;
      }
      if (filteredOptions.length < 2) {
        showCreateFeedback("err", "보기는 최소 2개 이상 입력해야 합니다.", false);
        return;
      }
      if (mappedAnswer < 0) {
        showCreateFeedback("err", "정답으로 선택한 보기의 내용을 입력해 주세요.", false);
        return;
      }

      createSubmitBtn.disabled = true;
      createSubmitBtn.textContent = "등록 중...";
      createFeedback.className = "hidden";
      try {
        const payload = {
          userKey: getOrCreateUserKey(),
          level: level,
          topic: topic,
          q: qText,
          options: filteredOptions,
          answer: mappedAnswer,
          explain: explain,
        };
        if (studyInfo) payload.studyInfo = studyInfo;
        const res = await fetch(CREATE_ANYONE_URL, {
          method: "POST",
          headers: getAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || ("HTTP " + res.status));
        }
        createForm.reset();
        createLevel.value = "중";
        showCreateFeedback(
          "ok",
          "누구나 문제(#" + (data.question?.no ?? "") + ")가 등록되었습니다! (전체 " + (data.total ?? "") + "문항)",
          true
        );
      } catch (err) {
        showCreateFeedback("err", "문제 등록 실패: " + err.message, false);
      } finally {
        createSubmitBtn.disabled = false;
        createSubmitBtn.textContent = "누구나 문제 등록하기";
      }
    });

    goSolveAnyoneBtn.addEventListener("click", function () {
      switchMode("quiz");
      selectQuizCategory("anyone");
    });

    function renderStats() {
      if (!statsData) return;
      const summary = statsData.summary || {};
      const totalQ = summary.totalQuestions ?? (statsData.total || 0);
      const answeredQ = summary.answeredQuestions ?? 0;
      const totalSub = summary.totalSubmissions ?? 0;
      const okCnt = summary.correctCount ?? 0;
      const badCnt = summary.incorrectCount ?? 0;
      const rate = typeof summary.correctRate === "number" ? summary.correctRate.toFixed(1) + "%" : "0.0%";
      const sourceTextMap = { all: "전체(웹 + 안드로이드)", web: "웹 클라이언트", android: "안드로이드" };
      const cats = summary.categoryCounts || {};
      const catBreakdown = (cats.essential !== undefined || cats.anyone !== undefined)
        ? ("필수 " + (cats.essential || 0) + " · 누구나 " + (cats.anyone || 0))
        : "";

      sumSubmissions.textContent = totalSub + "건";
      sumCorrectSplit.textContent = "정답 " + okCnt + "건 · 오답 " + badCnt + "건";
      sumCorrectRate.textContent = totalSub > 0 ? rate : "-";
      sumSourceNote.textContent = sourceTextMap[statsSource] || "전체";
      sumAnsweredQuestions.textContent = answeredQ + " / " + totalQ + "문항";
      sumUnmatchedNote.textContent = summary.unmatchedQuestionSubmissions
        ? ((catBreakdown ? catBreakdown + " · " : "") + "미매칭 " + summary.unmatchedQuestionSubmissions + "건")
        : (catBreakdown || "매칭 이상 없음");

      const sortMode = statsSortSelect ? statsSortSelect.value : "no_asc";
      let items = Array.isArray(statsData.questions) ? statsData.questions.slice() : [];

      if (sortMode === "answered_only") {
        items = items.filter(function (item) { return (item.stats?.totalSubmissions || 0) > 0; });
      } else if (sortMode === "most_answered") {
        items.sort(function (a, b) {
          return (b.stats?.totalSubmissions || 0) - (a.stats?.totalSubmissions || 0) || (a.no - b.no);
        });
      } else if (sortMode === "lowest_rate") {
        items.sort(function (a, b) {
          const aSub = a.stats?.totalSubmissions || 0;
          const bSub = b.stats?.totalSubmissions || 0;
          if (aSub === 0 && bSub === 0) return a.no - b.no;
          if (aSub === 0) return 1;
          if (bSub === 0) return -1;
          return (a.stats.correctRate - b.stats.correctRate) || (bSub - aSub);
        });
      } else if (statsData._usedClientFilterFallback) {
        const kw = statsSearch.trim().toLowerCase();
        const tp = statsTopic.trim().toLowerCase();
        if (kw) {
          items = items.filter(function (item) {
            const optsText = Array.isArray(item.options) ? item.options.join(" ") : "";
            const hay = (String(item.id || "") + " " + String(item.no || "") + " " + (item.categoryLabel || "") + " " + (item.topic || "") + " " + (item.q || "") + " " + optsText + " " + (item.explain || "") + " " + (item.studyInfo || "") + " " + (item.authorKey || "")).toLowerCase();
            return hay.includes(kw);
          });
        }
        if (tp) {
          items = items.filter(function (item) { return String(item.topic || "").toLowerCase().includes(tp); });
        }
        if (statsLevel) {
          items = items.filter(function (item) { return String(item.level || "") === statsLevel; });
        }
        if (statsAuthorKey) {
          items = items.filter(function (item) { return String(item.authorKey || "") === statsAuthorKey; });
        }
        if (sortMode === "no_desc") {
          items.sort(function (a, b) { return (Number(b.no) || 0) - (Number(a.no) || 0); });
        } else if (sortMode === "newest") {
          items.sort(function (a, b) { return String(b.createdAt || b.no || "").localeCompare(String(a.createdAt || a.no || "")); });
        }
      }

      statsList.innerHTML = "";
      if (items.length === 0) {
        const hasFilters = countActiveStatsFilters() > 0;
        statsList.innerHTML =
          '<div class="stats-empty" style="display:flex; flex-direction:column; gap:10px; align-items:center;">' +
            '<span>조건에 해당하는 문항이 없습니다.</span>' +
            (hasFilters ? '<button type="button" class="stats-filter-reset-btn" id="emptyResetStatsFiltersBtn">필터 초기화</button>' : '') +
          '</div>';
        const emptyResetBtn = document.getElementById("emptyResetStatsFiltersBtn");
        if (emptyResetBtn) emptyResetBtn.addEventListener("click", resetStatsFilters);
        return;
      }

      items.forEach(function (item) {
        const st = item.stats || { totalSubmissions: 0, correctRate: 0, optionStats: [] };
        const qSub = st.totalSubmissions || 0;
        const qRate = qSub > 0 ? Number(st.correctRate || 0).toFixed(1) + "%" : "-";
        const catLabel = item.categoryLabel || (item.category === "anyone" ? "누구나 문제" : "필수 문제");
        const authorBadge = item.authorKey ? (" · 작성 " + esc(item.authorKey)) : "";
        const optRows = (st.optionStats || []).map(function (opt) {
          const pct = Math.max(0, Math.min(100, Number(opt.ratio || 0)));
          const cls = "stat-opt" + (opt.isCorrect ? " is-correct" : "");
          const correctMark = opt.isCorrect ? '<span class="stat-correct-mark">정답</span>' : "";
          return '<div class="' + cls + '">' +
            '<div class="stat-bar" style="width:' + pct + '%"></div>' +
            '<div class="stat-opt-inner">' +
              '<span class="stat-opt-text">' + (opt.index + 1) + ". " + esc(opt.text) + correctMark + '</span>' +
              '<span class="stat-opt-count">' + opt.count + "건 (" + pct.toFixed(1) + '%)</span>' +
            '</div>' +
          '</div>';
        }).join("");

        const unmatchedHtml = st.unmatchedCount > 0
          ? '<div class="sub-note">보기 매칭 불가 응답: ' + st.unmatchedCount + '건</div>'
          : "";

        const card = document.createElement("article");
        card.className = "q-card";
        card.innerHTML =
          '<div class="q-manage-head">' +
            '<div class="q-num">' +
              '<span><span class="q-num-accent">#' + esc(item.no) + '</span> · ' + esc(catLabel) + ' · 난이도 ' + esc(item.level || "-") + (item.topic ? (" · " + esc(item.topic)) : "") + authorBadge + '</span>' +
              '<span>응답 ' + qSub + '건 · 정답률 ' + qRate + '</span>' +
            '</div>' +
            '<div class="q-manage-actions">' +
              '<button type="button" class="icon-action-btn edit" title="문제 수정" aria-label="문제 수정">' +
                '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>' +
              '</button>' +
              '<button type="button" class="icon-action-btn delete" title="문제 삭제" aria-label="문제 삭제">' +
                '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="q-text">' + esc(item.q) + '</div>' +
          (item.studyInfo && String(item.studyInfo).trim()
            ? '<div class="sub-note" style="margin:0 0 8px; padding:7px 10px; border-radius:8px; background:var(--surface); border-left:2px solid var(--primary); color:var(--text-soft);">📖 학습 정보: ' + esc(String(item.studyInfo).trim()) + '</div>'
            : '') +
          '<div class="opts">' + optRows + '</div>' +
          unmatchedHtml;

        const editBtn = card.querySelector(".icon-action-btn.edit");
        const deleteBtn = card.querySelector(".icon-action-btn.delete");
        if (editBtn) editBtn.addEventListener("click", function () { openEditModal(item); });
        if (deleteBtn) deleteBtn.addEventListener("click", function () { openDeleteModal(item); });

        statsList.appendChild(card);
      });
    }

    const ADMIN_QUESTION_URL = API_BASE + "/api/admin/questions";
    const manageActionFeedback = document.getElementById("manageActionFeedback");
    const editQuestionModal = document.getElementById("editQuestionModal");
    const editModalSubtitle = document.getElementById("editModalSubtitle");
    const editQuestionForm = document.getElementById("editQuestionForm");
    const editCategory = document.getElementById("editCategory");
    const editLevel = document.getElementById("editLevel");
    const editTopic = document.getElementById("editTopic");
    const editQ = document.getElementById("editQ");
    const editExplain = document.getElementById("editExplain");
    const editStudyInfo = document.getElementById("editStudyInfo");
    const editFeedback = document.getElementById("editFeedback");
    const saveEditBtn = document.getElementById("saveEditBtn");
    const closeEditModalBtn = document.getElementById("closeEditModalBtn");
    const cancelEditBtn = document.getElementById("cancelEditBtn");

    const deleteConfirmModal = document.getElementById("deleteConfirmModal");
    const deleteConfirmText = document.getElementById("deleteConfirmText");
    const deleteFeedback = document.getElementById("deleteFeedback");
    const confirmDeleteBtn = document.getElementById("confirmDeleteBtn");
    const closeDeleteModalBtn = document.getElementById("closeDeleteModalBtn");
    const cancelDeleteBtn = document.getElementById("cancelDeleteBtn");

    let editingQuestionItem = null;
    let deletingQuestionItem = null;

    function showManageFeedback(type, msg) {
      if (!manageActionFeedback) return;
      manageActionFeedback.className = "form-msg " + (type === "ok" ? "ok" : "err");
      manageActionFeedback.textContent = msg;
      setTimeout(function () {
        if (manageActionFeedback.textContent === msg) {
          manageActionFeedback.className = "form-msg hidden";
        }
      }, 4000);
    }

    function openEditModal(item) {
      if (!item || !editQuestionModal) return;
      editingQuestionItem = item;
      if (editModalSubtitle) editModalSubtitle.textContent = "#" + (item.no ?? item.id ?? "");
      if (editCategory) editCategory.value = item.category === "anyone" ? "anyone" : "essential";
      if (editLevel) editLevel.value = ["하", "중", "상"].includes(item.level) ? item.level : "중";
      if (editTopic) editTopic.value = item.topic || "";
      if (editQ) editQ.value = item.q || "";
      if (editExplain) editExplain.value = item.explain || "";
      if (editStudyInfo) editStudyInfo.value = item.studyInfo || "";

      const opts = Array.isArray(item.options) ? item.options : [];
      const optInputs = Array.from(document.querySelectorAll(".edit-opt-input"));
      optInputs.forEach(function (input, idx) {
        input.value = opts[idx] !== undefined ? String(opts[idx]) : "";
      });

      let ansIdx = typeof item.answer === "number" ? item.answer : -1;
      if (ansIdx < 0 && item.stats && Array.isArray(item.stats.optionStats)) {
        const found = item.stats.optionStats.find(function (o) { return o.isCorrect; });
        if (found) ansIdx = Number(found.index);
      }
      if (ansIdx < 0 || ansIdx >= optInputs.length) ansIdx = 0;
      const radio = document.querySelector('input[name="editAnswer"][value="' + ansIdx + '"]');
      if (radio) radio.checked = true;

      if (editFeedback) editFeedback.className = "hidden";
      editQuestionModal.classList.add("open");
    }

    function closeEditModal() {
      editingQuestionItem = null;
      if (editQuestionModal) editQuestionModal.classList.remove("open");
    }

    if (closeEditModalBtn) closeEditModalBtn.addEventListener("click", closeEditModal);
    if (cancelEditBtn) cancelEditBtn.addEventListener("click", closeEditModal);
    if (editQuestionModal) {
      editQuestionModal.addEventListener("click", function (e) {
        if (e.target === editQuestionModal) closeEditModal();
      });
    }

    if (editQuestionForm) {
      editQuestionForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        if (!editingQuestionItem) return;
        const topic = editTopic.value.trim();
        const qText = editQ.value.trim();
        const explain = editExplain.value.trim();
        const studyInfo = editStudyInfo ? editStudyInfo.value.trim() : "";
        const level = editLevel.value || "중";
        const category = editCategory.value || "essential";
        const optInputs = Array.from(document.querySelectorAll(".edit-opt-input"));
        const checkedRadio = document.querySelector('input[name="editAnswer"]:checked');
        const rawAnsIdx = checkedRadio ? Number(checkedRadio.value) : 0;

        const filteredOptions = [];
        let mappedAnswer = -1;
        optInputs.forEach(function (input, idx) {
          const val = input.value.trim();
          if (val) {
            if (idx === rawAnsIdx) mappedAnswer = filteredOptions.length;
            filteredOptions.push(val);
          }
        });

        if (!topic || !qText) {
          editFeedback.className = "form-msg err";
          editFeedback.textContent = "주제와 문제 내용을 입력해 주세요.";
          return;
        }
        if (filteredOptions.length < 2) {
          editFeedback.className = "form-msg err";
          editFeedback.textContent = "보기는 최소 2개 이상 입력해야 합니다.";
          return;
        }
        if (mappedAnswer < 0) {
          editFeedback.className = "form-msg err";
          editFeedback.textContent = "정답으로 선택한 보기의 내용을 입력해 주세요.";
          return;
        }

        const qId = String(editingQuestionItem.id || ("q_" + editingQuestionItem.no));
        saveEditBtn.disabled = true;
        saveEditBtn.textContent = "저장 중...";
        editFeedback.className = "hidden";
        try {
          const res = await fetch(ADMIN_QUESTION_URL + "/" + encodeURIComponent(qId), {
            method: "PATCH",
            headers: getAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({
              category: category,
              level: level,
              topic: topic,
              q: qText,
              options: filteredOptions,
              answer: mappedAnswer,
              explain: explain,
              studyInfo: studyInfo,
            }),
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.ok) {
            throw new Error(data.error || ("HTTP " + res.status));
          }
          const editedNo = editingQuestionItem.no;
          closeEditModal();
          showManageFeedback("ok", "문항 #" + editedNo + " 수정이 저장되었습니다.");
          await loadStats();
          loadBank();
        } catch (err) {
          editFeedback.className = "form-msg err";
          editFeedback.textContent = "문제 수정 실패: " + err.message;
        } finally {
          saveEditBtn.disabled = false;
          saveEditBtn.textContent = "수정 저장";
        }
      });
    }

    function openDeleteModal(item) {
      if (!item || !deleteConfirmModal) return;
      deletingQuestionItem = item;
      const preview = String(item.q || "").slice(0, 70) + (String(item.q || "").length > 70 ? "..." : "");
      if (deleteConfirmText) {
        deleteConfirmText.textContent = "#" + (item.no ?? item.id ?? "") + " 문항을 정말 삭제하시겠습니까?\n「" + preview + "」";
      }
      if (deleteFeedback) deleteFeedback.className = "hidden";
      if (confirmDeleteBtn) {
        confirmDeleteBtn.disabled = false;
        confirmDeleteBtn.textContent = "삭제하기";
      }
      deleteConfirmModal.classList.add("open");
    }

    function closeDeleteModal() {
      deletingQuestionItem = null;
      if (deleteConfirmModal) deleteConfirmModal.classList.remove("open");
    }

    if (closeDeleteModalBtn) closeDeleteModalBtn.addEventListener("click", closeDeleteModal);
    if (cancelDeleteBtn) cancelDeleteBtn.addEventListener("click", closeDeleteModal);
    if (deleteConfirmModal) {
      deleteConfirmModal.addEventListener("click", function (e) {
        if (e.target === deleteConfirmModal) closeDeleteModal();
      });
    }

    if (confirmDeleteBtn) {
      confirmDeleteBtn.addEventListener("click", async function () {
        if (!deletingQuestionItem) return;
        const qId = String(deletingQuestionItem.id || ("q_" + deletingQuestionItem.no));
        const qNo = deletingQuestionItem.no;
        confirmDeleteBtn.disabled = true;
        confirmDeleteBtn.textContent = "삭제 중...";
        if (deleteFeedback) deleteFeedback.className = "hidden";
        try {
          const res = await fetch(ADMIN_QUESTION_URL + "/" + encodeURIComponent(qId), {
            method: "DELETE",
            headers: getAuthHeaders(),
          });
          if (res.status === 404 || res.status === 405 || res.status === 501) {
            throw new Error("UNSUPPORTED_DELETE_API:" + res.status);
          }
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || (data && data.ok === false)) {
            throw new Error((data && data.error) || ("HTTP " + res.status));
          }
          closeDeleteModal();
          showManageFeedback("ok", "문항 #" + qNo + " 이(가) 삭제되었습니다.");
          await loadStats();
          loadBank();
        } catch (err) {
          const msg = String(err && err.message ? err.message : err);
          if (deleteFeedback) {
            deleteFeedback.className = "form-msg err";
            if (err instanceof TypeError || msg.startsWith("UNSUPPORTED_DELETE_API")) {
              deleteFeedback.textContent = "현재 백엔드 API에 문제 삭제 엔드포인트(DELETE /api/admin/questions/:id 및 CORS DELETE 허용)가 구현되어 있지 않습니다. 백엔드에 삭제 API를 추가해 주세요.";
            } else {
              deleteFeedback.textContent = "문제 삭제 실패: " + msg;
            }
          }
        } finally {
          confirmDeleteBtn.disabled = false;
          confirmDeleteBtn.textContent = "삭제하기";
        }
      });
    }

    function countActiveStatsFilters() {
      let count = 0;
      if (statsCategory && statsCategory !== "all") count += 1;
      if (statsSource && statsSource !== "all") count += 1;
      if (statsSearch.trim()) count += 1;
      if (statsTopic.trim()) count += 1;
      if (statsLevel) count += 1;
      if (statsAuthorKey) count += 1;
      if (statsSortSelect && statsSortSelect.value !== "no_asc") count += 1;
      return count;
    }

    function updateStatsFilterResetBtn() {
      if (!statsResetFiltersBtn) return;
      statsResetFiltersBtn.classList.toggle("hidden", countActiveStatsFilters() === 0);
    }

    function syncStatsDynamicOptions(questions) {
      if (!Array.isArray(questions)) return;
      let levelsChanged = false;
      let authorsChanged = false;
      questions.forEach(function (item) {
        if (item && item.level) {
          const lv = String(item.level).trim();
          if (lv && !knownStatsLevels.has(lv)) {
            knownStatsLevels.add(lv);
            levelsChanged = true;
          }
        }
        if (item && item.authorKey) {
          const ak = String(item.authorKey).trim();
          if (ak && !knownStatsAuthors.has(ak)) {
            knownStatsAuthors.add(ak);
            authorsChanged = true;
          }
        }
      });
      if (levelsChanged && statsLevelSelect) {
        const cur = statsLevelSelect.value;
        statsLevelSelect.innerHTML = '<option value="">난이도: 전체</option>' +
          Array.from(knownStatsLevels).map(function (lv) {
            return '<option value="' + esc(lv) + '">' + esc(lv) + '</option>';
          }).join("");
        statsLevelSelect.value = cur;
      }
      if (authorsChanged && statsAuthorSelect) {
        const cur = statsAuthorSelect.value;
        statsAuthorSelect.innerHTML = '<option value="">작성자: 전체</option>' +
          Array.from(knownStatsAuthors).map(function (ak) {
            return '<option value="' + esc(ak) + '">' + esc(ak) + '</option>';
          }).join("");
        statsAuthorSelect.value = cur;
      }
    }

    function resetStatsFilters() {
      statsCategory = "all";
      statsSource = "all";
      statsLevel = "";
      statsAuthorKey = "";
      statsTopic = "";
      statsSearch = "";
      if (statsSearchInput) statsSearchInput.value = "";
      if (statsTopicInput) statsTopicInput.value = "";
      if (statsLevelSelect) statsLevelSelect.value = "";
      if (statsAuthorSelect) statsAuthorSelect.value = "";
      if (statsSortSelect) statsSortSelect.value = "no_asc";
      document.querySelectorAll("[data-scat]").forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-scat") === "all");
      });
      document.querySelectorAll("[data-src]").forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-src") === "all");
      });
      updateStatsFilterResetBtn();
      loadStats();
    }

    function scheduleStatsReload() {
      updateStatsFilterResetBtn();
      if (statsFilterTimer) clearTimeout(statsFilterTimer);
      statsFilterTimer = setTimeout(function () {
        statsFilterTimer = null;
        loadStats();
      }, 280);
    }

    function buildAdminQuestionsQueryParams() {
      const sortVal = statsSortSelect ? statsSortSelect.value : "no_asc";
      const serverSort = (sortVal === "no_desc" || sortVal === "newest") ? sortVal : "no_asc";
      const params = new URLSearchParams();
      params.set("includeStats", "true");
      params.set("category", statsCategory || "all");
      params.set("source", statsSource || "all");
      params.set("sort", serverSort);
      if (statsSearch.trim()) params.set("search", statsSearch.trim());
      if (statsTopic.trim()) params.set("topic", statsTopic.trim());
      if (statsLevel) params.set("level", statsLevel);
      if (statsAuthorKey) params.set("authorKey", statsAuthorKey);
      return params.toString();
    }

    async function loadStats() {
      if (!isAdminUser()) return;
      const reqSeq = ++statsRequestSeq;
      updateStatsFilterResetBtn();
      statsStatusLabel.textContent = "문제 목록 및 통계를 불러오는 중...";
      refreshStatsBtn.disabled = true;
      try {
        const primaryUrl = ADMIN_QUESTION_URL + "?" + buildAdminQuestionsQueryParams();
        let r = await fetch(primaryUrl, { cache: "no-store", headers: getAuthHeaders() });
        let usedFallback = false;
        if (r.status === 404 || r.status === 405 || r.status === 501) {
          usedFallback = true;
          const fallbackUrl = STATS_URL +
            "?category=" + encodeURIComponent(statsCategory) +
            "&source=" + encodeURIComponent(statsSource);
          r = await fetch(fallbackUrl, { cache: "no-store", headers: getAuthHeaders() });
        }
        if (!r.ok) throw new Error("HTTP " + r.status);
        const d = await r.json();
        if (!d || !d.ok) throw new Error((d && d.error) || "응답 오류");
        if (reqSeq !== statsRequestSeq) return;
        d._usedClientFilterFallback = usedFallback;
        statsData = d;
        syncStatsDynamicOptions(d.questions);
        const activeFilterCnt = countActiveStatsFilters();
        const filterPrefix = activeFilterCnt > 0 ? ("필터 " + activeFilterCnt + "개 적용 · ") : "";
        statsStatusLabel.textContent = filterPrefix + "조회 문항 " + (d.total || 0) + "개 / 누적 답변 " + (d.summary?.totalSubmissions || 0) + "건";
        renderStats();
        loadAutoConfig();
        if (typeof updateStudyAutoMissingSummary === "function") updateStudyAutoMissingSummary();
      } catch (e) {
        if (reqSeq !== statsRequestSeq) return;
        statsStatusLabel.textContent = "문제 목록 로드 실패 (" + e.message + ")";
        statsList.innerHTML = '<div class="stats-empty">문항 목록을 불러오지 못했습니다. (' + esc(e.message) + ')</div>';
      } finally {
        if (reqSeq === statsRequestSeq) refreshStatsBtn.disabled = false;
      }
    }

    async function copyAdminJwtToken(msgEl, fallbackWrap, tokenInput) {
      if (!isAdminUser() || !authSession || !authSession.access_token) return;
      const token = authSession.access_token;
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(token);
          copied = true;
        }
      } catch (e) {}

      if (!copied) {
        try {
          const ta = document.createElement("textarea");
          ta.value = token;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          copied = document.execCommand("copy");
          document.body.removeChild(ta);
        } catch (e) {}
      }

      if (copied) {
        if (msgEl) {
          msgEl.textContent = "✓ JWT 토큰이 클립보드에 복사되었습니다.";
          msgEl.style.color = "var(--ok-text)";
          msgEl.classList.remove("hidden");
          setTimeout(function () { msgEl.classList.add("hidden"); }, 2500);
        }
        if (fallbackWrap) fallbackWrap.classList.add("hidden");
      } else {
        if (fallbackWrap && tokenInput) {
          tokenInput.value = token;
          fallbackWrap.classList.remove("hidden");
          tokenInput.focus();
          tokenInput.select();
        }
        if (msgEl) {
          msgEl.textContent = "자동 복사가 차단되었습니다. 아래 입력창에서 직접 복사해 주세요.";
          msgEl.style.color = "var(--primary)";
          msgEl.classList.remove("hidden");
        }
      }
    }

    const copyAdminTokenBtn = document.getElementById("copyAdminTokenBtn");
    const copyAdminTokenMsg = document.getElementById("copyAdminTokenMsg");
    const adminTokenFallbackWrapEl = document.getElementById("adminTokenFallbackWrap");
    const adminTokenInputEl = document.getElementById("adminTokenInput");
    if (copyAdminTokenBtn) {
      copyAdminTokenBtn.addEventListener("click", function () {
        copyAdminJwtToken(copyAdminTokenMsg, adminTokenFallbackWrapEl, adminTokenInputEl);
      });
    }
    const menuCopyTokenBtn = document.getElementById("menuCopyTokenBtn");
    const menuCopyTokenMsg = document.getElementById("menuCopyTokenMsg");
    const menuTokenFallbackWrapEl = document.getElementById("menuTokenFallbackWrap");
    const menuTokenInputEl = document.getElementById("menuTokenInput");
    if (menuCopyTokenBtn) {
      menuCopyTokenBtn.addEventListener("click", function () {
        copyAdminJwtToken(menuCopyTokenMsg, menuTokenFallbackWrapEl, menuTokenInputEl);
      });
    }

    const menuAutoSubmitTestBtn = document.getElementById("menuAutoSubmitTestBtn");
    const adminAutoSubmitModal = document.getElementById("adminAutoSubmitModal");
    const closeAutoSubmitModalBtn = document.getElementById("closeAutoSubmitModalBtn");
    const cancelAutoSubmitModalBtn = document.getElementById("cancelAutoSubmitModalBtn");
    const adminAutoSubmitForm = document.getElementById("adminAutoSubmitForm");
    const autoSubmitUserEmail = document.getElementById("autoSubmitUserEmail");
    const autoSubmitUserPassword = document.getElementById("autoSubmitUserPassword");
    const issueAutoSubmitTokenBtn = document.getElementById("issueAutoSubmitTokenBtn");
    const autoSubmitTokenStatusBadge = document.getElementById("autoSubmitTokenStatusBadge");
    const autoSubmitTokenIssueFeedback = document.getElementById("autoSubmitTokenIssueFeedback");
    const autoSubmitTokenBox = document.getElementById("autoSubmitTokenBox");
    const autoSubmitIssuedUserInfo = document.getElementById("autoSubmitIssuedUserInfo");
    const copyAutoSubmitTokenBtn = document.getElementById("copyAutoSubmitTokenBtn");
    const autoSubmitIssuedTokenInput = document.getElementById("autoSubmitIssuedTokenInput");
    const autoSubmitCopyTokenMsg = document.getElementById("autoSubmitCopyTokenMsg");
    const autoSubmitStep2Badge = document.getElementById("autoSubmitStep2Badge");
    const autoSubmitDateRangeWrap = document.getElementById("autoSubmitDateRangeWrap");
    const autoSubmitDayRangeWrap = document.getElementById("autoSubmitDayRangeWrap");
    const autoSubmitStartDate = document.getElementById("autoSubmitStartDate");
    const autoSubmitEndDate = document.getElementById("autoSubmitEndDate");
    const autoSubmitStartDay = document.getElementById("autoSubmitStartDay");
    const autoSubmitEndDay = document.getElementById("autoSubmitEndDay");
    const autoSubmitRangeSummary = document.getElementById("autoSubmitRangeSummary");
    const autoSubmitCategory = document.getElementById("autoSubmitCategory");
    const autoSubmitAnswerMode = document.getElementById("autoSubmitAnswerMode");
    const autoSubmitProgressBox = document.getElementById("autoSubmitProgressBox");
    const autoSubmitProgressText = document.getElementById("autoSubmitProgressText");
    const autoSubmitProgressPct = document.getElementById("autoSubmitProgressPct");
    const autoSubmitProgressFill = document.getElementById("autoSubmitProgressFill");
    const autoSubmitLog = document.getElementById("autoSubmitLog");
    const autoSubmitFeedback = document.getElementById("autoSubmitFeedback");
    const stopAutoSubmitBtn = document.getElementById("stopAutoSubmitBtn");
    const runAutoSubmitBtn = document.getElementById("runAutoSubmitBtn");

    let autoSubmitRangeMode = "date";
    let autoSubmitRunning = false;
    let autoSubmitAbortRequested = false;
    let autoSubmitIssuedAuth = null;

    function formatLocalYmd(dateObj) {
      const y = dateObj.getFullYear();
      const m = String(dateObj.getMonth() + 1).padStart(2, "0");
      const d = String(dateObj.getDate()).padStart(2, "0");
      return y + "-" + m + "-" + d;
    }

    function parseLocalYmd(ymd) {
      if (!ymd || typeof ymd !== "string") return null;
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
      if (!match) return null;
      const y = Number(match[1]);
      const m = Number(match[2]);
      const d = Number(match[3]);
      const dt = new Date(y, m - 1, d);
      if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
      return dt;
    }

    function syncAutoSubmitIssuedTokenUI() {
      const hasToken = Boolean(autoSubmitIssuedAuth && autoSubmitIssuedAuth.accessToken && autoSubmitIssuedAuth.userKey);
      if (autoSubmitTokenStatusBadge) {
        autoSubmitTokenStatusBadge.textContent = hasToken ? "발급 완료" : "미발급";
        autoSubmitTokenStatusBadge.style.color = hasToken ? "var(--ok-text)" : "var(--muted)";
      }
      if (autoSubmitTokenBox) {
        autoSubmitTokenBox.classList.toggle("hidden", !hasToken);
      }
      if (autoSubmitIssuedUserInfo) {
        autoSubmitIssuedUserInfo.textContent = hasToken
          ? ("✓ " + autoSubmitIssuedAuth.email + " (" + autoSubmitIssuedAuth.userKey + ")")
          : "";
      }
      if (autoSubmitIssuedTokenInput) {
        autoSubmitIssuedTokenInput.value = hasToken ? autoSubmitIssuedAuth.accessToken : "";
      }
      if (autoSubmitStep2Badge) {
        autoSubmitStep2Badge.textContent = hasToken ? "실행 가능" : "1단계 토큰 발급 필요";
        autoSubmitStep2Badge.style.color = hasToken ? "var(--ok-text)" : "var(--muted)";
      }
      if (runAutoSubmitBtn && !autoSubmitRunning) {
        runAutoSubmitBtn.disabled = !hasToken;
      }
    }

    function computeAutoSubmitTargets() {
      if (autoSubmitRangeMode === "day") {
        const startDay = parseInt(autoSubmitStartDay ? autoSubmitStartDay.value : "", 10);
        const endDay = parseInt(autoSubmitEndDay ? autoSubmitEndDay.value : "", 10);
        if (!Number.isInteger(startDay) || !Number.isInteger(endDay)) {
          return { ok: false, error: "시작 일차와 종료 일차를 숫자로 입력해 주세요." };
        }
        if (startDay < 1 || startDay > 365 || endDay < 1 || endDay > 365) {
          return { ok: false, error: "일차는 1 ~ 365 사이여야 합니다." };
        }
        if (startDay > endDay) {
          return { ok: false, error: "시작 일차는 종료 일차보다 클 수 없습니다." };
        }
        const targets = [];
        for (let d = startDay; d <= endDay; d++) {
          targets.push({ day: d, label: "Day " + d });
        }
        return {
          ok: true,
          targets: targets,
          summary: "총 " + targets.length + "일치 (Day " + startDay + " ~ Day " + endDay + ")",
        };
      }

      const startDt = parseLocalYmd(autoSubmitStartDate ? autoSubmitStartDate.value : "");
      const endDt = parseLocalYmd(autoSubmitEndDate ? autoSubmitEndDate.value : "");
      if (!startDt || !endDt) {
        return { ok: false, error: "시작일자와 종료일자를 모두 선택해 주세요." };
      }
      if (startDt.getTime() > endDt.getTime()) {
        return { ok: false, error: "시작일자는 종료일자보다 늦을 수 없습니다." };
      }
      const totalDays = Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1;
      if (totalDays > 365) {
        return { ok: false, error: "한 번에 최대 365일까지만 자동 제출할 수 있습니다." };
      }
      const targets = [];
      for (let i = 0; i < totalDays; i++) {
        const cur = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate() + i);
        targets.push({
          day: getDay365(cur),
          label: formatLocalYmd(cur),
        });
      }
      const first = targets[0];
      const last = targets[targets.length - 1];
      return {
        ok: true,
        targets: targets,
        summary: "총 " + targets.length + "일치 (" + first.label + " [Day " + first.day + "] ~ " + last.label + " [Day " + last.day + "])",
      };
    }

    function updateAutoSubmitRangeSummary() {
      if (!autoSubmitRangeSummary) return;
      const parsed = computeAutoSubmitTargets();
      if (parsed.ok) {
        autoSubmitRangeSummary.textContent = "제출 대상: " + parsed.summary;
        autoSubmitRangeSummary.style.color = "var(--text-soft)";
      } else {
        autoSubmitRangeSummary.textContent = "⚠️ " + parsed.error;
        autoSubmitRangeSummary.style.color = "var(--bad-text)";
      }
    }

    function setAutoSubmitRangeMode(mode) {
      autoSubmitRangeMode = mode === "day" ? "day" : "date";
      document.querySelectorAll("[data-autosubmit-range]").forEach(function (btn) {
        const active = btn.getAttribute("data-autosubmit-range") === autoSubmitRangeMode;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      if (autoSubmitDateRangeWrap) autoSubmitDateRangeWrap.classList.toggle("hidden", autoSubmitRangeMode !== "date");
      if (autoSubmitDayRangeWrap) autoSubmitDayRangeWrap.classList.toggle("hidden", autoSubmitRangeMode !== "day");
      updateAutoSubmitRangeSummary();
    }

    function showAutoSubmitTokenFeedback(type, msg) {
      if (!autoSubmitTokenIssueFeedback) return;
      autoSubmitTokenIssueFeedback.className = "form-msg " + (type === "ok" ? "ok" : "err");
      autoSubmitTokenIssueFeedback.textContent = msg;
    }

    function showAutoSubmitFeedback(type, msg) {
      if (!autoSubmitFeedback) return;
      autoSubmitFeedback.className = "form-msg " + (type === "ok" ? "ok" : "err");
      autoSubmitFeedback.textContent = msg;
    }

    function appendAutoSubmitLog(text, colorVar) {
      if (!autoSubmitLog) return;
      const row = document.createElement("div");
      row.textContent = text;
      if (colorVar) row.style.color = colorVar;
      autoSubmitLog.appendChild(row);
      autoSubmitLog.scrollTop = autoSubmitLog.scrollHeight;
    }

    async function copyTextWithFallback(text, inputEl, msgEl, okMsg) {
      if (!text) return;
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch (e) {}

      if (!copied) {
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          ta.setSelectionRange(0, text.length);
          copied = document.execCommand("copy");
          document.body.removeChild(ta);
        } catch (e) {
          copied = false;
        }
      }

      if (copied) {
        if (msgEl) {
          msgEl.textContent = okMsg || "✓ 클립보드에 복사되었습니다.";
          msgEl.style.color = "var(--ok-text)";
          msgEl.classList.remove("hidden");
          setTimeout(function () { msgEl.classList.add("hidden"); }, 2500);
        }
      } else {
        if (inputEl) {
          inputEl.focus();
          inputEl.select();
        }
        if (msgEl) {
          msgEl.textContent = "자동 복사가 차단되었습니다. 위 입력창에서 직접 복사해 주세요.";
          msgEl.style.color = "var(--primary)";
          msgEl.classList.remove("hidden");
        }
      }
    }

    function openAdminAutoSubmitModal() {
      if (!isAdminUser() || !adminAutoSubmitModal) return;
      if (autoSubmitDateRangeWrap && autoSubmitStartDate && autoSubmitEndDate) {
        if (!autoSubmitEndDate.value) {
          const today = new Date();
          autoSubmitEndDate.value = formatLocalYmd(today);
        }
        if (!autoSubmitStartDate.value) {
          const endDt = parseLocalYmd(autoSubmitEndDate.value) || new Date();
          const startDt = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate() - 4);
          autoSubmitStartDate.value = formatLocalYmd(startDt);
        }
      }
      if (autoSubmitTokenIssueFeedback) autoSubmitTokenIssueFeedback.className = "hidden";
      if (autoSubmitCopyTokenMsg) autoSubmitCopyTokenMsg.classList.add("hidden");
      if (autoSubmitFeedback) autoSubmitFeedback.className = "hidden";
      syncAutoSubmitIssuedTokenUI();
      updateAutoSubmitRangeSummary();
      adminAutoSubmitModal.classList.add("open");
    }

    function closeAdminAutoSubmitModal() {
      if (!adminAutoSubmitModal) return;
      if (autoSubmitRunning) {
        autoSubmitAbortRequested = true;
      }
      adminAutoSubmitModal.classList.remove("open");
    }

    if (menuAutoSubmitTestBtn) {
      menuAutoSubmitTestBtn.addEventListener("click", function () {
        if (!isAdminUser()) return;
        if (menuModal) menuModal.classList.remove("open");
        openAdminAutoSubmitModal();
      });
    }
    if (closeAutoSubmitModalBtn) closeAutoSubmitModalBtn.addEventListener("click", closeAdminAutoSubmitModal);
    if (cancelAutoSubmitModalBtn) cancelAutoSubmitModalBtn.addEventListener("click", closeAdminAutoSubmitModal);
    if (adminAutoSubmitModal) {
      adminAutoSubmitModal.addEventListener("click", function (e) {
        if (e.target === adminAutoSubmitModal && !autoSubmitRunning) {
          closeAdminAutoSubmitModal();
        }
      });
    }

    if (issueAutoSubmitTokenBtn) {
      issueAutoSubmitTokenBtn.addEventListener("click", async function () {
        if (!isAdminUser()) {
          showAutoSubmitTokenFeedback("err", "관리자 권한이 필요합니다.");
          return;
        }
        if (autoSubmitRunning) return;

        const email = autoSubmitUserEmail ? autoSubmitUserEmail.value.trim() : "";
        const password = autoSubmitUserPassword ? autoSubmitUserPassword.value : "";
        if (!email || !password) {
          showAutoSubmitTokenFeedback("err", "대상 사용자 아이디(이메일)와 비밀번호를 모두 입력해 주세요.");
          return;
        }

        if (autoSubmitTokenIssueFeedback) autoSubmitTokenIssueFeedback.className = "hidden";
        if (autoSubmitCopyTokenMsg) autoSubmitCopyTokenMsg.classList.add("hidden");
        issueAutoSubmitTokenBtn.disabled = true;
        issueAutoSubmitTokenBtn.textContent = "발급 중...";
        try {
          const tokenData = await supabaseAuthRequest("/token?grant_type=password", {
            method: "POST",
            body: { email: email, password: password },
          });
          const accessToken = tokenData && tokenData.access_token ? tokenData.access_token : "";
          const refreshToken = tokenData && tokenData.refresh_token ? tokenData.refresh_token : "";
          const user = tokenData && tokenData.user ? tokenData.user : null;
          if (!accessToken || !user || !user.id) {
            throw new Error("대상 사용자 인증 토큰을 발급받지 못했습니다.");
          }
          autoSubmitIssuedAuth = {
            email: user.email || email,
            userId: user.id,
            userKey: "sb_" + user.id,
            accessToken: accessToken,
            refreshToken: refreshToken,
            issuedAt: Date.now(),
          };
          syncAutoSubmitIssuedTokenUI();
          showAutoSubmitTokenFeedback("ok", "토큰이 발급되었습니다. 복사하거나 2단계 자동 제출을 실행하세요.");
        } catch (err) {
          autoSubmitIssuedAuth = null;
          syncAutoSubmitIssuedTokenUI();
          showAutoSubmitTokenFeedback("err", err.message || "토큰 발급에 실패했습니다.");
        } finally {
          issueAutoSubmitTokenBtn.disabled = false;
          issueAutoSubmitTokenBtn.textContent = "🔑 토큰 발급";
        }
      });
    }

    if (copyAutoSubmitTokenBtn) {
      copyAutoSubmitTokenBtn.addEventListener("click", function () {
        if (!autoSubmitIssuedAuth || !autoSubmitIssuedAuth.accessToken) return;
        copyTextWithFallback(
          autoSubmitIssuedAuth.accessToken,
          autoSubmitIssuedTokenInput,
          autoSubmitCopyTokenMsg,
          "✓ 사용자 JWT 토큰이 클립보드에 복사되었습니다."
        );
      });
    }

    [autoSubmitUserEmail, autoSubmitUserPassword].forEach(function (el) {
      if (!el) return;
      el.addEventListener("input", function () {
        if (autoSubmitRunning) return;
        if (autoSubmitIssuedAuth) {
          autoSubmitIssuedAuth = null;
          syncAutoSubmitIssuedTokenUI();
        }
        if (autoSubmitTokenIssueFeedback) autoSubmitTokenIssueFeedback.className = "hidden";
      });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          if (issueAutoSubmitTokenBtn && !issueAutoSubmitTokenBtn.disabled) {
            issueAutoSubmitTokenBtn.click();
          }
        }
      });
    });

    document.querySelectorAll("[data-autosubmit-range]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (autoSubmitRunning) return;
        setAutoSubmitRangeMode(btn.getAttribute("data-autosubmit-range"));
      });
    });

    [autoSubmitStartDate, autoSubmitEndDate, autoSubmitStartDay, autoSubmitEndDay].forEach(function (el) {
      if (el) el.addEventListener("input", updateAutoSubmitRangeSummary);
    });

    if (stopAutoSubmitBtn) {
      stopAutoSubmitBtn.addEventListener("click", function () {
        if (!autoSubmitRunning) return;
        autoSubmitAbortRequested = true;
        stopAutoSubmitBtn.disabled = true;
        stopAutoSubmitBtn.textContent = "중지 중...";
      });
    }

    if (adminAutoSubmitForm) {
      adminAutoSubmitForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        if (!isAdminUser()) {
          showAutoSubmitFeedback("err", "관리자 권한이 필요합니다.");
          return;
        }
        if (autoSubmitRunning) return;

        if (!autoSubmitIssuedAuth || !autoSubmitIssuedAuth.accessToken || !autoSubmitIssuedAuth.userKey) {
          showAutoSubmitFeedback("err", "먼저 1단계에서 대상 사용자의 토큰을 발급해 주세요.");
          return;
        }

        const rangeResult = computeAutoSubmitTargets();
        if (!rangeResult.ok) {
          showAutoSubmitFeedback("err", rangeResult.error);
          return;
        }
        const targets = rangeResult.targets;
        const category = autoSubmitCategory ? autoSubmitCategory.value : "essential";
        const answerMode = autoSubmitAnswerMode ? autoSubmitAnswerMode.value : "mix_80";

        autoSubmitRunning = true;
        autoSubmitAbortRequested = false;
        if (autoSubmitFeedback) autoSubmitFeedback.className = "hidden";
        if (autoSubmitProgressBox) autoSubmitProgressBox.classList.remove("hidden");
        if (autoSubmitLog) autoSubmitLog.innerHTML = "";
        if (autoSubmitProgressFill) autoSubmitProgressFill.style.width = "0%";
        if (autoSubmitProgressPct) autoSubmitProgressPct.textContent = "0%";
        if (autoSubmitProgressText) autoSubmitProgressText.textContent = "토큰 확인 및 실행 준비 중...";
        if (issueAutoSubmitTokenBtn) issueAutoSubmitTokenBtn.disabled = true;
        if (runAutoSubmitBtn) {
          runAutoSubmitBtn.disabled = true;
          runAutoSubmitBtn.textContent = "실행 중...";
        }
        if (stopAutoSubmitBtn) {
          stopAutoSubmitBtn.classList.remove("hidden");
          stopAutoSubmitBtn.disabled = false;
          stopAutoSubmitBtn.textContent = "중지";
        }

        try {
          const targetUserId = autoSubmitIssuedAuth.userId;
          const targetUserKey = autoSubmitIssuedAuth.userKey;
          appendAutoSubmitLog("🔑 발급된 토큰 사용 (" + autoSubmitIssuedAuth.email + " · " + targetUserKey + ")", "var(--ok-text)");

          let submittedDays = 0;
          let skippedDays = 0;
          let failedDays = 0;
          let totalSubmittedQuestions = 0;
          let totalCorrectQuestions = 0;
          let latestRank = null;

          for (let i = 0; i < targets.length; i++) {
            if (autoSubmitAbortRequested) {
              appendAutoSubmitLog("⏹ 사용자 요청으로 자동 제출을 중지했습니다.", "var(--primary)");
              break;
            }

            if (autoSubmitIssuedAuth.refreshToken && Date.now() - autoSubmitIssuedAuth.issuedAt > 210000) {
              try {
                const refreshed = await supabaseAuthRequest("/token?grant_type=refresh_token", {
                  method: "POST",
                  body: { refresh_token: autoSubmitIssuedAuth.refreshToken },
                });
                if (refreshed && refreshed.access_token) {
                  autoSubmitIssuedAuth.accessToken = refreshed.access_token;
                  if (refreshed.refresh_token) autoSubmitIssuedAuth.refreshToken = refreshed.refresh_token;
                  autoSubmitIssuedAuth.issuedAt = Date.now();
                  syncAutoSubmitIssuedTokenUI();
                  appendAutoSubmitLog("🔄 발급된 사용자 토큰 자동 갱신 완료", "var(--muted)");
                }
              } catch (refreshErr) {
                appendAutoSubmitLog("⚠️ 토큰 자동 갱신 실패: " + refreshErr.message, "var(--bad-text)");
              }
            }

            const target = targets[i];
            if (autoSubmitProgressText) {
              autoSubmitProgressText.textContent = target.label + " (Day " + target.day + ") 처리 중... (" + (i + 1) + "/" + targets.length + ")";
            }

            try {
              const qParams = new URLSearchParams();
              qParams.set("category", category);
              qParams.set("day", String(target.day));
              qParams.set("limit", String(QUESTIONS_PER_DAY));
              qParams.set("matchRank", "true");

              const qRes = await fetch(QUESTIONS_URL + "?" + qParams.toString(), {
                cache: "no-store",
                headers: { Authorization: "Bearer " + autoSubmitIssuedAuth.accessToken },
              });
              if (!qRes.ok) throw new Error("문제 조회 실패 HTTP " + qRes.status);
              const qJson = await qRes.json();
              const questions = Array.isArray(qJson) ? qJson : (Array.isArray(qJson && qJson.questions) ? qJson.questions : []);

              if (questions.length === 0) {
                skippedDays++;
                appendAutoSubmitLog("⏭ " + target.label + " (Day " + target.day + "): 조회된 문제 없음", "var(--muted)");
              } else {
                const pending = questions.filter(function (q) { return !q.isSubmitted; });
                if (pending.length === 0) {
                  skippedDays++;
                  appendAutoSubmitLog("⏭ " + target.label + " (Day " + target.day + "): 이미 제출 완료됨 (" + questions.length + "문항)", "var(--muted)");
                } else {
                  const answers = pending.map(function (q) {
                    const options = Array.isArray(q.options) ? q.options : [];
                    const correctIdx = typeof q.answer === "number" && q.answer >= 0 && q.answer < options.length ? q.answer : 0;
                    let chosenIdx = correctIdx;
                    if (answerMode === "all_wrong") {
                      chosenIdx = options.length > 1 ? ((correctIdx + 1) % options.length) : 0;
                    } else if (answerMode === "random") {
                      chosenIdx = options.length > 0 ? Math.floor(Math.random() * options.length) : 0;
                    } else if (answerMode === "mix_80") {
                      chosenIdx = (Math.random() < 0.8 || options.length <= 1) ? correctIdx : ((correctIdx + 1) % options.length);
                    }
                    const selectedOption = options[chosenIdx] !== undefined ? String(options[chosenIdx]) : String(chosenIdx);
                    return {
                      questionId: String(q.id),
                      selectedIndex: chosenIdx,
                      selectedOption: selectedOption,
                    };
                  });

                  const gRes = await fetch(GRADE_URL, {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: "Bearer " + autoSubmitIssuedAuth.accessToken,
                    },
                    body: JSON.stringify({
                      userKey: targetUserKey,
                      day: target.day,
                      category: category,
                      source: "web",
                      answers: answers,
                    }),
                  });
                  const gJson = await gRes.json().catch(function () { return {}; });
                  if (!gRes.ok || gJson.ok === false) {
                    throw new Error(gJson.error || ("채점 제출 실패 HTTP " + gRes.status));
                  }

                  submittedDays++;
                  const cnt = Number(gJson.answeredCount || answers.length);
                  const corr = Number(gJson.correctCount || 0);
                  const rate = Number(gJson.scoreRate || (cnt > 0 ? Math.round((corr / cnt) * 100) : 0));
                  totalSubmittedQuestions += cnt;
                  totalCorrectQuestions += corr;
                  if (gJson.rank) latestRank = gJson.rank;

                  appendAutoSubmitLog(
                    "✅ " + target.label + " (Day " + target.day + "): " + cnt + "문항 제출 (정답 " + corr + "/" + cnt + " · " + rate + "%)",
                    "var(--ok-text)"
                  );
                }
              }
            } catch (dayErr) {
              failedDays++;
              appendAutoSubmitLog("❌ " + target.label + " (Day " + target.day + "): " + (dayErr.message || "오류"), "var(--bad-text)");
            }

            const pct = Math.round(((i + 1) / targets.length) * 100);
            if (autoSubmitProgressFill) autoSubmitProgressFill.style.width = pct + "%";
            if (autoSubmitProgressPct) autoSubmitProgressPct.textContent = pct + "%";
          }

          if (autoSubmitProgressText) {
            autoSubmitProgressText.textContent = autoSubmitAbortRequested ? "중지됨" : "처리 완료";
          }
          const rankSuffix = latestRank && latestRank.tier
            ? (" · 최종 랭크: " + getTierDisplayLabel(latestRank.tier) + " (" + formatPointsNum(latestRank.totalPoints || 0) + "P)")
            : "";
          const summaryMsg =
            (autoSubmitAbortRequested ? "중지됨 — " : "완료 — ") +
            "제출 " + submittedDays + "일 (" + totalSubmittedQuestions + "문항 / 정답 " + totalCorrectQuestions + "개), " +
            "건너뜀 " + skippedDays + "일, 실패 " + failedDays + "일" + rankSuffix;
          showAutoSubmitFeedback(failedDays > 0 && submittedDays === 0 ? "err" : "ok", summaryMsg);

          if (typeof fetchRankLeaderboard === "function") fetchRankLeaderboard(true);
          if (authSession && authSession.user && authSession.user.id === targetUserId) {
            if (typeof fetchMyRank === "function") fetchMyRank(true);
            if (typeof loadBank === "function") loadBank();
          }
        } catch (err) {
          if (autoSubmitProgressText) autoSubmitProgressText.textContent = "실행 오류";
          appendAutoSubmitLog("❌ 오류: " + (err.message || "알 수 없는 오류"), "var(--bad-text)");
          showAutoSubmitFeedback("err", err.message || "자동 제출 실행 중 오류가 발생했습니다.");
        } finally {
          autoSubmitRunning = false;
          autoSubmitAbortRequested = false;
          if (issueAutoSubmitTokenBtn) issueAutoSubmitTokenBtn.disabled = false;
          if (runAutoSubmitBtn) {
            runAutoSubmitBtn.textContent = "자동 제출 실행";
          }
          syncAutoSubmitIssuedTokenUI();
          if (stopAutoSubmitBtn) {
            stopAutoSubmitBtn.classList.add("hidden");
            stopAutoSubmitBtn.disabled = false;
            stopAutoSubmitBtn.textContent = "중지";
          }
        }
      });
    }

    modeQuizBtn.addEventListener("click", function () { switchMode("quiz"); });
    modeStatsBtn.addEventListener("click", function () { switchMode("stats"); });
    const createBackBtn = document.getElementById("createBackBtn");
    if (createBackBtn) {
      createBackBtn.addEventListener("click", function () { switchMode("quiz"); });
    }

    if (headerAuthBtn) {
      headerAuthBtn.addEventListener("click", function () {
        if (authSession && authSession.user) {
          const userDisplay = (authSession.user.user_metadata && authSession.user.user_metadata.nickname) || authSession.user.email || "사용자";
          if (confirm(userDisplay + "님, 로그아웃 하시겠습니까?")) {
            logout();
          }
        } else {
          setAuthMode("login");
          switchMode("auth");
        }
      });
    }

    if (openLoginBtn) {
      openLoginBtn.addEventListener("click", function () {
        setAuthMode("login");
        switchMode("auth");
      });
    }
    if (openSignupBtn) {
      openSignupBtn.addEventListener("click", function () {
        setAuthMode("signup");
        switchMode("auth");
      });
    }
    if (authTabLogin) {
      authTabLogin.addEventListener("click", function () { setAuthMode("login"); });
    }
    if (authTabSignup) {
      authTabSignup.addEventListener("click", function () {
        setAuthMode(authMode === "signup" ? "login" : "signup");
      });
    }
    const authBottomSignupBtn = document.getElementById("authBottomSignupBtn");
    if (authBottomSignupBtn) {
      authBottomSignupBtn.addEventListener("click", function () {
        setAuthMode(authMode === "signup" ? "login" : "signup");
      });
    }
    if (authBackBtn) {
      authBackBtn.addEventListener("click", function () { switchMode("quiz"); });
    }

    const authLoadingOverlay = document.getElementById("authLoadingOverlay");
    const authLoadingText = document.getElementById("authLoadingText");
    const authLoadingSub = document.getElementById("authLoadingSub");
    const kakaoLoginBtn = document.getElementById("kakaoLoginBtn");
    const googleLoginBtn = document.getElementById("googleLoginBtn");
    const githubLoginBtn = document.getElementById("githubLoginBtn");

    function showAuthLoading(title, sub) {
      if (authLoadingText) authLoadingText.textContent = title || "로그인 처리 중...";
      if (authLoadingSub) authLoadingSub.textContent = sub || "잠시만 기다려 주세요";
      if (authLoadingOverlay) authLoadingOverlay.classList.add("open");
    }

    function hideAuthLoading() {
      if (authLoadingOverlay) authLoadingOverlay.classList.remove("open");
      if (kakaoLoginBtn) kakaoLoginBtn.disabled = false;
      if (googleLoginBtn) googleLoginBtn.disabled = false;
      if (githubLoginBtn) githubLoginBtn.disabled = false;
    }

    window.addEventListener("pageshow", hideAuthLoading);

    function startSocialOAuth(provider, label) {
      if (kakaoLoginBtn) kakaoLoginBtn.disabled = true;
      if (googleLoginBtn) googleLoginBtn.disabled = true;
      if (githubLoginBtn) githubLoginBtn.disabled = true;
      try {
        sessionStorage.setItem(AUTH_OAUTH_REMEMBER_PENDING_KEY, authRememberMe && authRememberMe.checked ? "1" : "0");
      } catch (e) {}
      showAuthLoading(label + " 로그인 연결 중...", "인증 화면으로 이동하고 있습니다");
      const redirectTo = window.location.origin + window.location.pathname;
      const targetUrl = SUPABASE_URL + "/auth/v1/authorize?provider=" + encodeURIComponent(provider) + "&redirect_to=" + encodeURIComponent(redirectTo);
      setTimeout(function () {
        window.location.href = targetUrl;
      }, 40);
    }

    if (kakaoLoginBtn) {
      kakaoLoginBtn.addEventListener("click", function () {
        startSocialOAuth("kakao", "카카오");
      });
    }

    if (googleLoginBtn) {
      googleLoginBtn.addEventListener("click", function () {
        startSocialOAuth("google", "Google");
      });
    }

    if (githubLoginBtn) {
      githubLoginBtn.addEventListener("click", function () {
        startSocialOAuth("github", "GitHub");
      });
    }

    const checkSignupNicknameBtn = document.getElementById("checkSignupNicknameBtn");
    const authNicknameCheckMsg = document.getElementById("authNicknameCheckMsg");

    function setSignupNicknameCheckMsg(status, text) {
      if (!authNicknameCheckMsg) return;
      if (!text) {
        authNicknameCheckMsg.className = "nickname-check-msg hidden";
        authNicknameCheckMsg.textContent = "";
        return;
      }
      authNicknameCheckMsg.className = "nickname-check-msg " + (status || "pending");
      authNicknameCheckMsg.textContent = text;
    }

    async function runSignupNicknameCheck(showPending) {
      const val = authNickname ? authNickname.value.trim() : "";
      const local = validateNicknameLocal(val);
      if (!local.valid) {
        signupNicknameCheckResult = { checkedValue: val, available: false, message: local.message };
        if (val) {
          setSignupNicknameCheckMsg("err", local.message);
        } else {
          setSignupNicknameCheckMsg("", "");
        }
        return false;
      }
      if (showPending) {
        setSignupNicknameCheckMsg("pending", "닉네임 사용 가능 여부를 확인 중...");
      }
      if (checkSignupNicknameBtn) checkSignupNicknameBtn.disabled = true;
      try {
        const res = await checkNicknameAvailability(local.value, { withAuth: false });
        const ok = Boolean(res && res.valid && res.available);
        const msg = (res && res.message) || (ok ? "사용 가능한 닉네임입니다." : "이미 사용 중이거나 사용할 수 없는 닉네임입니다.");
        signupNicknameCheckResult = { checkedValue: local.value, available: ok, message: msg };
        setSignupNicknameCheckMsg(ok ? "ok" : "err", msg);
        return ok;
      } catch (err) {
        signupNicknameCheckResult = { checkedValue: local.value, available: false, message: err.message };
        setSignupNicknameCheckMsg("err", err.message);
        return false;
      } finally {
        if (checkSignupNicknameBtn) checkSignupNicknameBtn.disabled = false;
      }
    }

    if (checkSignupNicknameBtn) {
      checkSignupNicknameBtn.addEventListener("click", function () {
        runSignupNicknameCheck(true);
      });
    }
    if (authNickname) {
      authNickname.addEventListener("input", function () {
        signupNicknameCheckResult = { checkedValue: "", available: false, message: "" };
        if (signupNicknameDebounce) clearTimeout(signupNicknameDebounce);
        const val = authNickname.value.trim();
        if (!val) {
          setSignupNicknameCheckMsg("", "");
          return;
        }
        const local = validateNicknameLocal(val);
        if (!local.valid) {
          setSignupNicknameCheckMsg("err", local.message);
          return;
        }
        setSignupNicknameCheckMsg("pending", "사용 가능 여부 확인 중...");
        signupNicknameDebounce = setTimeout(function () {
          runSignupNicknameCheck(false);
        }, 420);
      });
    }

    const nicknameModal = document.getElementById("nicknameModal");
    const nicknameModalTitle = document.getElementById("nicknameModalTitle");
    const nicknameModalGuide = document.getElementById("nicknameModalGuide");
    const nicknameForm = document.getElementById("nicknameForm");
    const modalNicknameInput = document.getElementById("modalNicknameInput");
    const modalCheckNicknameBtn = document.getElementById("modalCheckNicknameBtn");
    const modalNicknameCheckMsg = document.getElementById("modalNicknameCheckMsg");
    const nicknameModalFeedback = document.getElementById("nicknameModalFeedback");
    const saveNicknameBtn = document.getElementById("saveNicknameBtn");
    const closeNicknameModalBtn = document.getElementById("closeNicknameModalBtn");
    const cancelNicknameModalBtn = document.getElementById("cancelNicknameModalBtn");
    const menuEditNicknameBtn = document.getElementById("menuEditNicknameBtn");

    function setModalNicknameCheckMsg(status, text) {
      if (!modalNicknameCheckMsg) return;
      if (!text) {
        modalNicknameCheckMsg.className = "nickname-check-msg hidden";
        modalNicknameCheckMsg.textContent = "";
        return;
      }
      modalNicknameCheckMsg.className = "nickname-check-msg " + (status || "pending");
      modalNicknameCheckMsg.textContent = text;
    }

    function showNicknameModalFeedback(type, text) {
      if (!nicknameModalFeedback) return;
      if (!text) {
        nicknameModalFeedback.className = "hidden";
        nicknameModalFeedback.textContent = "";
        return;
      }
      nicknameModalFeedback.className = "form-msg " + (type === "ok" ? "ok" : "err");
      nicknameModalFeedback.textContent = text;
    }

    async function runModalNicknameCheck(showPending) {
      const val = modalNicknameInput ? modalNicknameInput.value.trim() : "";
      const local = validateNicknameLocal(val);
      if (!local.valid) {
        modalNicknameCheckResult = { checkedValue: val, available: false, message: local.message };
        if (val) setModalNicknameCheckMsg("err", local.message);
        else setModalNicknameCheckMsg("", "");
        return false;
      }
      if (showPending) {
        setModalNicknameCheckMsg("pending", "닉네임 사용 가능 여부를 확인 중...");
      }
      if (modalCheckNicknameBtn) modalCheckNicknameBtn.disabled = true;
      try {
        const res = await checkNicknameAvailability(local.value, { withAuth: true });
        const ok = Boolean(res && res.valid && res.available);
        const msg = (res && res.message) || (ok ? "사용 가능한 닉네임입니다." : "이미 사용 중이거나 사용할 수 없는 닉네임입니다.");
        modalNicknameCheckResult = { checkedValue: local.value, available: ok, message: msg };
        setModalNicknameCheckMsg(ok ? "ok" : "err", msg);
        return ok;
      } catch (err) {
        modalNicknameCheckResult = { checkedValue: local.value, available: false, message: err.message };
        setModalNicknameCheckMsg("err", err.message);
        return false;
      } finally {
        if (modalCheckNicknameBtn) modalCheckNicknameBtn.disabled = false;
      }
    }

    function openNicknameModal(isSetupRequired) {
      if (!nicknameModal || !authSession || !authSession.user) return;
      const requiredMode = Boolean(isSetupRequired || userProfileState.needsNickname);
      if (nicknameModalTitle) {
        nicknameModalTitle.textContent = requiredMode ? "닉네임 등록" : "닉네임 변경";
      }
      if (nicknameModalGuide) {
        nicknameModalGuide.textContent = (requiredMode && userProfileState.nicknameMessage)
          ? userProfileState.nicknameMessage
          : "퀴즈 랭킹과 의견(댓글)에 표시될 닉네임을 2~20자로 입력해 주세요. (@ 포함 불가)";
      }
      if (cancelNicknameModalBtn) {
        cancelNicknameModalBtn.textContent = requiredMode ? "나중에" : "취소";
      }
      const initialVal = userProfileState.nickname || userProfileState.suggestedNickname || (authSession.user.user_metadata && authSession.user.user_metadata.nickname) || "";
      if (modalNicknameInput) {
        modalNicknameInput.value = initialVal;
      }
      modalNicknameCheckResult = { checkedValue: "", available: false, message: "" };
      setModalNicknameCheckMsg("", "");
      showNicknameModalFeedback("", "");
      nicknameModal.classList.add("open");
      if (initialVal) {
        runModalNicknameCheck(false);
      }
      setTimeout(function () {
        if (modalNicknameInput) modalNicknameInput.focus();
      }, 60);
    }

    function closeNicknameModal() {
      if (nicknameModal) nicknameModal.classList.remove("open");
    }

    if (menuEditNicknameBtn) {
      menuEditNicknameBtn.addEventListener("click", function () {
        if (menuModal) menuModal.classList.remove("open");
        openNicknameModal(userProfileState.needsNickname);
      });
    }
    if (closeNicknameModalBtn) closeNicknameModalBtn.addEventListener("click", closeNicknameModal);
    if (cancelNicknameModalBtn) cancelNicknameModalBtn.addEventListener("click", closeNicknameModal);
    if (nicknameModal) {
      nicknameModal.addEventListener("click", function (e) {
        if (e.target === nicknameModal) closeNicknameModal();
      });
    }
    if (modalCheckNicknameBtn) {
      modalCheckNicknameBtn.addEventListener("click", function () {
        runModalNicknameCheck(true);
      });
    }
    if (modalNicknameInput) {
      modalNicknameInput.addEventListener("input", function () {
        modalNicknameCheckResult = { checkedValue: "", available: false, message: "" };
        showNicknameModalFeedback("", "");
        if (modalNicknameDebounce) clearTimeout(modalNicknameDebounce);
        const val = modalNicknameInput.value.trim();
        if (!val) {
          setModalNicknameCheckMsg("", "");
          return;
        }
        const local = validateNicknameLocal(val);
        if (!local.valid) {
          setModalNicknameCheckMsg("err", local.message);
          return;
        }
        setModalNicknameCheckMsg("pending", "사용 가능 여부 확인 중...");
        modalNicknameDebounce = setTimeout(function () {
          runModalNicknameCheck(false);
        }, 420);
      });
    }
    if (nicknameForm) {
      nicknameForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        const rawNick = modalNicknameInput ? modalNicknameInput.value.trim() : "";
        const local = validateNicknameLocal(rawNick);
        if (!local.valid) {
          setModalNicknameCheckMsg("err", local.message);
          showNicknameModalFeedback("err", local.message);
          if (modalNicknameInput) modalNicknameInput.focus();
          return;
        }
        if (saveNicknameBtn) {
          saveNicknameBtn.disabled = true;
          saveNicknameBtn.textContent = "저장 중...";
        }
        showNicknameModalFeedback("", "");
        try {
          const ok = await runModalNicknameCheck(false);
          if (!ok) {
            throw new Error(modalNicknameCheckResult.message || "이미 사용 중이거나 사용할 수 없는 닉네임입니다.");
          }
          const saved = await saveProfileNickname(local.value);
          showNicknameModalFeedback("ok", (saved && saved.message) || "닉네임이 저장되었습니다.");
          setTimeout(function () {
            closeNicknameModal();
          }, 500);
        } catch (err) {
          showNicknameModalFeedback("err", err && err.message ? err.message : "닉네임 저장 실패");
        } finally {
          if (saveNicknameBtn) {
            saveNicknameBtn.disabled = false;
            saveNicknameBtn.textContent = "닉네임 저장";
          }
        }
      });
    }

    authForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      const email = authEmail.value.trim();
      const password = authPassword.value;
      const nickname = authNickname.value.trim();
      if (!email || !password) {
        showAuthFeedback("err", "이메일과 비밀번호를 입력해 주세요.");
        return;
      }
      if (authMode === "signup") {
        const localNick = validateNicknameLocal(nickname);
        if (!localNick.valid) {
          setSignupNicknameCheckMsg("err", localNick.message);
          showAuthFeedback("err", localNick.message);
          if (authNickname) authNickname.focus();
          return;
        }
        if (password !== authPasswordConfirm.value) {
          showAuthFeedback("err", "비밀번호 확인이 일치하지 않습니다.");
          return;
        }
      }

      authSubmitBtn.disabled = true;
      authSubmitBtn.textContent = authMode === "login" ? "로그인 중..." : "가입 처리 중...";
      authFeedback.className = "hidden";
      try {
        if (authMode === "login") {
          const data = await supabaseAuthRequest("/token?grant_type=password", {
            method: "POST",
            body: { email: email, password: password },
          });
          authSession = {
            access_token: data.access_token,
            refresh_token: data.refresh_token || "",
            user: data.user,
          };
          setRememberPreference(Boolean(authRememberMe && authRememberMe.checked));
          try {
            (getRememberPreference() ? sessionStorage : localStorage).removeItem(AUTH_SESSION_STORAGE_KEY);
          } catch (e) {}
          persistAuthSession();
          authForm.reset();
          updateAuthUI();
          startAuthRefreshTimer();
          switchMode("quiz");
          syncUserProfileFromBackend();
        } else {
          const nickAvailable = (signupNicknameCheckResult.checkedValue === nickname && signupNicknameCheckResult.available)
            ? true
            : await runSignupNicknameCheck(true);
          if (!nickAvailable) {
            throw new Error(signupNicknameCheckResult.message || "이미 사용 중이거나 사용할 수 없는 닉네임입니다.");
          }
          const redirectTo = window.location.origin + window.location.pathname;
          const signupBody = {
            email: email,
            password: password,
            data: { nickname: nickname },
          };
          const data = await supabaseAuthRequest("/signup?redirect_to=" + encodeURIComponent(redirectTo), {
            method: "POST",
            body: signupBody,
          });
          if (data.access_token && data.user) {
            authSession = {
              access_token: data.access_token,
              refresh_token: data.refresh_token || "",
              user: data.user,
            };
            setRememberPreference(Boolean(authRememberMe && authRememberMe.checked));
            try {
              (getRememberPreference() ? sessionStorage : localStorage).removeItem(AUTH_SESSION_STORAGE_KEY);
            } catch (e) {}
            persistAuthSession();
            try {
              await saveProfileNickname(nickname);
            } catch (nickSaveErr) {
              console.warn("가입 직후 닉네임 등록 재시도 예정:", nickSaveErr);
            }
            authForm.reset();
            setSignupNicknameCheckMsg("", "");
            updateAuthUI();
            startAuthRefreshTimer();
            switchMode("quiz");
            syncUserProfileFromBackend();
          } else {
            authForm.reset();
            setSignupNicknameCheckMsg("", "");
            showAuthFeedback("ok", "회원가입이 완료되었습니다. 입력하신 이메일로 발송된 인증 링크를 클릭한 뒤 로그인해 주세요.");
          }
        }
      } catch (err) {
        showAuthFeedback("err", err.message);
      } finally {
        authSubmitBtn.disabled = false;
        authSubmitBtn.textContent = authMode === "login" ? "로그인" : "가입하기";
      }
    });

    authForgotBtn.addEventListener("click", async function () {
      const email = authEmail.value.trim();
      if (!email) {
        showAuthFeedback("err", "비밀번호 재설정 메일을 받을 이메일 주소를 먼저 입력해 주세요.");
        return;
      }
      authForgotBtn.disabled = true;
      try {
        const redirectTo = window.location.origin + window.location.pathname;
        await supabaseAuthRequest("/recover?redirect_to=" + encodeURIComponent(redirectTo), {
          method: "POST",
          body: { email: email },
        });
        showAuthFeedback("ok", "비밀번호 재설정 안내 메일을 보냈습니다. 메일함을 확인해 주세요.");
      } catch (err) {
        showAuthFeedback("err", err.message);
      } finally {
        authForgotBtn.disabled = false;
      }
    });

    recoveryForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!authSession || !authSession.access_token) {
        showRecoveryFeedback("err", "인증 세션이 만료되었습니다. 다시 비밀번호 재설정을 요청해 주세요.");
        return;
      }
      const nextPw = recoveryPassword.value;
      if (nextPw.length < 6) {
        showRecoveryFeedback("err", "비밀번호는 6자 이상이어야 합니다.");
        return;
      }
      if (nextPw !== recoveryPasswordConfirm.value) {
        showRecoveryFeedback("err", "새 비밀번호 확인이 일치하지 않습니다.");
        return;
      }
      recoverySubmitBtn.disabled = true;
      recoverySubmitBtn.textContent = "저장 중...";
      try {
        const updatedUser = await supabaseAuthRequest("/user", {
          method: "PUT",
          token: authSession.access_token,
          body: { password: nextPw },
        });
        authSession.user = updatedUser;
        recoveryForm.reset();
        updateAuthUI();
        showRecoveryFeedback("ok", "새 비밀번호가 저장되었습니다.");
        setTimeout(function () { switchMode("quiz"); }, 800);
      } catch (err) {
        showRecoveryFeedback("err", err.message);
      } finally {
        recoverySubmitBtn.disabled = false;
        recoverySubmitBtn.textContent = "새 비밀번호 저장";
      }
    });

    async function logout() {
      const token = authSession && authSession.access_token ? authSession.access_token : "";
      authSession = null;
      resetUserProfileState();
      closeNicknameModal();
      if (typeof stopStudyAutoTimer === "function") stopStudyAutoTimer();
      if (authRefreshTimer) {
        clearInterval(authRefreshTimer);
        authRefreshTimer = null;
      }
      clearPersistedAuthSessions();
      updateAuthUI();
      if (token) {
        try {
          await supabaseAuthRequest("/logout", { method: "POST", token: token });
        } catch (e) {}
      }
    }

    if (logoutBtn) {
      logoutBtn.addEventListener("click", logout);
    }
    const menuLoginBtn = document.getElementById("menuLoginBtn");
    if (menuLoginBtn) {
      menuLoginBtn.addEventListener("click", function () {
        if (menuModal) menuModal.classList.remove("open");
        setAuthMode("login");
        switchMode("auth");
      });
    }
    const menuLogoutBtn = document.getElementById("menuLogoutBtn");
    if (menuLogoutBtn) {
      menuLogoutBtn.addEventListener("click", async function () {
        if (menuModal) menuModal.classList.remove("open");
        await logout();
      });
    }

    async function handleAuthHashOnLoad() {
      const rawHash = window.location.hash || "";
      if (!rawHash || rawHash.length < 2) return;
      const params = new URLSearchParams(rawHash.slice(1));
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token") || "";
      const hashType = params.get("type") || "";
      const errDesc = params.get("error_description") || params.get("error");
      if (!accessToken && !errDesc) return;

      try {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch (e) {}

      if (errDesc) {
        setAuthMode("login");
        switchMode("auth");
        showAuthFeedback("err", translateSupabaseError(errDesc));
        return;
      }

      showAuthLoading("로그인 정보 동기화 중...", "잠시만 기다려 주세요");
      try {
        const user = await supabaseAuthRequest("/user", { method: "GET", token: accessToken });
        authSession = { access_token: accessToken, refresh_token: refreshToken, user: user };
        let rememberOAuth = false;
        try {
          rememberOAuth = sessionStorage.getItem(AUTH_OAUTH_REMEMBER_PENDING_KEY) === "1";
          sessionStorage.removeItem(AUTH_OAUTH_REMEMBER_PENDING_KEY);
        } catch (e) {}
        setRememberPreference(rememberOAuth);
        try {
          (rememberOAuth ? sessionStorage : localStorage).removeItem(AUTH_SESSION_STORAGE_KEY);
        } catch (e) {}
        persistAuthSession();
        updateAuthUI();
        if (hashType === "recovery") {
          setAuthMode("recovery");
          switchMode("auth");
        } else {
          await syncUserProfileFromBackend();
        }
      } catch (err) {
        setAuthMode("login");
        switchMode("auth");
        showAuthFeedback("err", translateSupabaseError(err.message));
      } finally {
        hideAuthLoading();
      }
    }

    document.querySelectorAll("[data-qcat]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectQuizCategory(btn.getAttribute("data-qcat") || "essential");
      });
    });

    document.querySelectorAll("[data-scat]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        statsCategory = btn.getAttribute("data-scat") || "all";
        document.querySelectorAll("[data-scat]").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        loadStats();
      });
    });

    document.querySelectorAll("[data-src]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        statsSource = btn.getAttribute("data-src") || "all";
        document.querySelectorAll("[data-src]").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        loadStats();
      });
    });

    const aiGenerateModal = document.getElementById("aiGenerateModal");
    const openAiGenerateModalBtn = document.getElementById("openAiGenerateModalBtn");
    const closeAiModalBtn = document.getElementById("closeAiModalBtn");
    const cancelAiModalBtn = document.getElementById("cancelAiModalBtn");
    const aiGenerateForm = document.getElementById("aiGenerateForm");
    const aiGenCategory = document.getElementById("aiGenCategory");
    const aiGenLevel = document.getElementById("aiGenLevel");
    const aiGenCount = document.getElementById("aiGenCount");
    const aiGenTopic = document.getElementById("aiGenTopic");
    const aiGenModel = document.getElementById("aiGenModel");
    const aiGenModelDesc = document.getElementById("aiGenModelDesc");
    const aiGenFeedback = document.getElementById("aiGenFeedback");
    const submitAiGenBtn = document.getElementById("submitAiGenBtn");

    function openAiModal() {
      if (!aiGenerateModal) return;
      if (aiGenFeedback) aiGenFeedback.className = "hidden";
      if (aiGenCount) aiGenCount.value = "5";
      if (aiGenTopic) aiGenTopic.value = "";
      if (typeof fetchAiModels === "function") fetchAiModels();
      aiGenerateModal.classList.add("open");
    }

    function closeAiModal() {
      if (!aiGenerateModal) return;
      aiGenerateModal.classList.remove("open");
    }

    if (openAiGenerateModalBtn) openAiGenerateModalBtn.addEventListener("click", openAiModal);
    if (closeAiModalBtn) closeAiModalBtn.addEventListener("click", closeAiModal);
    if (cancelAiModalBtn) cancelAiModalBtn.addEventListener("click", closeAiModal);
    if (aiGenerateModal) {
      aiGenerateModal.addEventListener("click", function (e) {
        if (e.target === aiGenerateModal) closeAiModal();
      });
    }

    if (aiGenerateForm) {
      aiGenerateForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        const count = Number(aiGenCount.value) || 5;
        const category = aiGenCategory.value || "essential";
        const level = aiGenLevel.value || "";
        const topic = aiGenTopic.value.trim();
        const model = aiGenModel ? aiGenModel.value : "gemini-2.5-flash";

        submitAiGenBtn.disabled = true;
        submitAiGenBtn.textContent = "Gemini AI 출제 및 등록 중...";
        if (aiGenFeedback) aiGenFeedback.className = "hidden";

        try {
          const body = { count: count, category: category, model: model };
          if (level) body.level = level;
          if (topic) body.topic = topic;

          const res = await fetch(ADMIN_QUESTION_URL + "/ai-generate", {
            method: "POST",
            headers: getAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify(body),
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.ok) {
            throw new Error(data.error || ("HTTP " + res.status));
          }

          const genCount = data.generatedCount || data.questions?.length || count;
          closeAiModal();
          showManageFeedback("ok", "✨ Gemini AI가 " + genCount + "개의 퀴즈 문항을 성공적으로 생성하여 등록했습니다!");
          await loadStats();
          loadBank();
        } catch (err) {
          if (aiGenFeedback) {
            aiGenFeedback.className = "form-msg err";
            aiGenFeedback.textContent = "AI 문제 생성 실패: " + err.message;
          }
        } finally {
          submitAiGenBtn.disabled = false;
          submitAiGenBtn.textContent = "AI 문제 생성 및 등록";
        }
      });
    }

    const shuffleAnswersModal = document.getElementById("shuffleAnswersModal");
    const openShuffleModalBtn = document.getElementById("openShuffleModalBtn");
    const closeShuffleModalBtn = document.getElementById("closeShuffleModalBtn");
    const cancelShuffleModalBtn = document.getElementById("cancelShuffleModalBtn");
    const shuffleAnswersForm = document.getElementById("shuffleAnswersForm");
    const shuffleOnlyZero = document.getElementById("shuffleOnlyZero");
    const shuffleExcludeZero = document.getElementById("shuffleExcludeZero");
    const shuffleMaxNo = document.getElementById("shuffleMaxNo");
    const shuffleFeedback = document.getElementById("shuffleFeedback");
    const submitShuffleBtn = document.getElementById("submitShuffleBtn");

    function openShuffleModal() {
      if (!shuffleAnswersModal) return;
      if (shuffleFeedback) shuffleFeedback.className = "hidden";
      if (shuffleOnlyZero) shuffleOnlyZero.value = "true";
      if (shuffleExcludeZero) shuffleExcludeZero.value = "true";
      if (shuffleMaxNo) shuffleMaxNo.value = "";
      shuffleAnswersModal.classList.add("open");
    }

    function closeShuffleModal() {
      if (!shuffleAnswersModal) return;
      shuffleAnswersModal.classList.remove("open");
    }

    if (openShuffleModalBtn) openShuffleModalBtn.addEventListener("click", openShuffleModal);
    if (closeShuffleModalBtn) closeShuffleModalBtn.addEventListener("click", closeShuffleModal);
    if (cancelShuffleModalBtn) cancelShuffleModalBtn.addEventListener("click", closeShuffleModal);
    if (shuffleAnswersModal) {
      shuffleAnswersModal.addEventListener("click", function (e) {
        if (e.target === shuffleAnswersModal) closeShuffleModal();
      });
    }

    if (shuffleAnswersForm) {
      shuffleAnswersForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        const onlyAnswerZero = shuffleOnlyZero.value === "true";
        const excludeZero = shuffleExcludeZero.value === "true";
        const maxNoRaw = shuffleMaxNo.value.trim();

        submitShuffleBtn.disabled = true;
        submitShuffleBtn.textContent = "재배치 처리 중...";
        if (shuffleFeedback) shuffleFeedback.className = "hidden";

        try {
          const body = {
            onlyAnswerZero: onlyAnswerZero,
            excludeZero: excludeZero,
          };
          if (maxNoRaw) {
            const parsedMax = Number(maxNoRaw);
            if (!Number.isInteger(parsedMax) || parsedMax < 1) {
              throw new Error("최대 문항 번호는 1 이상의 정수로 입력해 주세요.");
            }
            body.maxNo = parsedMax;
          }

          const res = await fetch(ADMIN_QUESTION_URL + "/shuffle-answers", {
            method: "POST",
            headers: getAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify(body),
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.ok) {
            throw new Error(data.error || ("HTTP " + res.status));
          }

          const after = data.distributionAfter || {};
          const distSummary = [0, 1, 2, 3]
            .map(function (idx) { return (idx + 1) + "번:" + (after[idx] || 0); })
            .join(" · ");

          closeShuffleModal();
          showManageFeedback(
            "ok",
            "🔀 " + (data.updatedCount ?? 0) + "개 문항의 보기/정답을 재배치했습니다. (분포 → " + distSummary + ")"
          );
          await loadStats();
          loadBank();
        } catch (err) {
          if (shuffleFeedback) {
            shuffleFeedback.className = "form-msg err";
            shuffleFeedback.textContent = "정답 섞기 실패: " + err.message;
          }
        } finally {
          submitShuffleBtn.disabled = false;
          submitShuffleBtn.textContent = "정답 번호 섞기 실행";
        }
      });
    }

    const aiAutoConfigModal = document.getElementById("aiAutoConfigModal");
    const openAiAutoConfigModalBtn = document.getElementById("openAiAutoConfigModalBtn");
    const closeAutoConfigModalBtn = document.getElementById("closeAutoConfigModalBtn");
    const cancelAutoConfigModalBtn = document.getElementById("cancelAutoConfigModalBtn");
    const aiAutoConfigForm = document.getElementById("aiAutoConfigForm");
    const autoCfgEnabled = document.getElementById("autoCfgEnabled");
    const autoCfgModel = document.getElementById("autoCfgModel");
    const autoCfgModelDesc = document.getElementById("autoCfgModelDesc");
    const autoCfgCurrentModel = document.getElementById("autoCfgCurrentModel");
    const autoCfgIntervalMinutes = document.getElementById("autoCfgIntervalMinutes");
    const autoCfgCount = document.getElementById("autoCfgCount");
    const autoCfgCategory = document.getElementById("autoCfgCategory");
    const autoCfgLevel = document.getElementById("autoCfgLevel");
    const autoCfgTopic = document.getElementById("autoCfgTopic");
    const autoCfgFeedback = document.getElementById("autoCfgFeedback");
    const saveAutoConfigBtn = document.getElementById("saveAutoConfigBtn");
    const runAutoConfigNowBtn = document.getElementById("runAutoConfigNowBtn");
    const autoCfgStatusBadge = document.getElementById("autoCfgStatusBadge");
    const autoCfgCronText = document.getElementById("autoCfgCronText");
    const autoCfgLastRun = document.getElementById("autoCfgLastRun");
    const autoCfgNextRun = document.getElementById("autoCfgNextRun");
    const autoCfgLastError = document.getElementById("autoCfgLastError");
    const AI_AUTO_CONFIG_URL = ADMIN_QUESTION_URL + "/ai-auto-config";
    const AI_MODELS_URL = ADMIN_QUESTION_URL + "/ai-models";

    const DEFAULT_AI_MODELS = [
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash (권장)", description: "가장 빠르고 경제적이며 대다수의 퀴즈 생성에 최적화된 최신 경량 모델", recommended: true },
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", description: "심층 법리 및 정밀한 권리분석 추론 능력이 뛰어난 고성능 모델", recommended: false },
      { id: "gemini-flash-latest", name: "Gemini Flash Latest", description: "최신 Flash 모델 자동 배포 트랙", recommended: false },
      { id: "gemini-pro-latest", name: "Gemini Pro Latest", description: "최신 Pro 모델 자동 배포 트랙", recommended: false },
      { id: "gemini-helium", name: "Gemini Helium", description: "초저지연 경량 AI 모델", recommended: false },
    ];
    let cachedAiModels = DEFAULT_AI_MODELS.slice();

    function populateModelSelects(models, selectedAutoModel, selectedGenModel, selectedStudyModel) {
      if (Array.isArray(models) && models.length > 0) {
        cachedAiModels = models.slice();
      }
      const autoVal = selectedAutoModel || (autoCfgModel ? autoCfgModel.value : "gemini-2.5-flash");
      const genVal = selectedGenModel || (aiGenModel ? aiGenModel.value : "gemini-2.5-flash");
      const studyEl = document.getElementById("studyAutoModel");
      const studyVal = selectedStudyModel || (studyEl ? studyEl.value : "gemini-2.5-flash");

      function buildOptionsHtml(currentVal) {
        return cachedAiModels.map(function (m) {
          const isSel = m.id === currentVal;
          return '<option value="' + esc(m.id) + '"' + (isSel ? ' selected' : '') + '>' + esc(m.name || m.id) + '</option>';
        }).join("");
      }

      if (autoCfgModel) {
        autoCfgModel.innerHTML = buildOptionsHtml(autoVal);
        autoCfgModel.value = autoVal;
        updateModelDescription("autoCfgModel", "autoCfgModelDesc");
      }
      if (aiGenModel) {
        aiGenModel.innerHTML = buildOptionsHtml(genVal);
        aiGenModel.value = genVal;
        updateModelDescription("aiGenModel", "aiGenModelDesc");
      }
      if (studyEl) {
        studyEl.innerHTML = buildOptionsHtml(studyVal);
        studyEl.value = studyVal;
        updateModelDescription("studyAutoModel", "studyAutoModelDesc");
      }
    }

    function updateModelDescription(selectId, descId) {
      const sel = document.getElementById(selectId);
      const descEl = document.getElementById(descId);
      if (!sel || !descEl) return;
      const val = sel.value;
      const found = cachedAiModels.find(function (m) { return m.id === val; });
      descEl.textContent = found ? (found.description || "") : "";
    }

    async function fetchAiModels() {
      if (!isAdminUser()) return;
      try {
        const res = await fetch(AI_MODELS_URL, { cache: "no-store", headers: getAuthHeaders() });
        const data = await res.json().catch(function () { return {}; });
        if (res.ok && data.ok && Array.isArray(data.models) && data.models.length > 0) {
          populateModelSelects(data.models);
        }
      } catch (e) {
        console.warn("AI 모델 목록 조회 실패:", e);
      }
    }

    function formatAutoTime(isoStr) {
      if (!isoStr) return "-";
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return String(isoStr);
      return d.toLocaleString("ko-KR", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    }

    function syncPresetChips() {
      const val = String(autoCfgIntervalMinutes ? autoCfgIntervalMinutes.value : "");
      document.querySelectorAll("#autoCfgPresets .preset-chip").forEach(function (chip) {
        chip.classList.toggle("active", chip.getAttribute("data-minutes") === val);
      });
    }

    function applyAutoConfigData(data) {
      const cfg = (data && data.config) || {};
      const enabled = Boolean(cfg.enabled);
      const minutes = Number(cfg.intervalMinutes) || (Number(cfg.intervalHours) ? Number(cfg.intervalHours) * 60 : 60);

      if (openAiAutoConfigModalBtn) {
        if (enabled) {
          openAiAutoConfigModalBtn.textContent = "⏰ 자동등록 ON (" + minutes + "분)";
          openAiAutoConfigModalBtn.style.background = "var(--emerald-soft)";
          openAiAutoConfigModalBtn.style.color = "var(--emerald)";
          openAiAutoConfigModalBtn.style.borderColor = "rgba(16,185,129,0.4)";
        } else {
          openAiAutoConfigModalBtn.textContent = "⏰ 자동등록 OFF";
          openAiAutoConfigModalBtn.style.background = "var(--surface-elevated)";
          openAiAutoConfigModalBtn.style.color = "var(--muted)";
          openAiAutoConfigModalBtn.style.borderColor = "var(--border)";
        }
      }

      if (autoCfgStatusBadge) {
        autoCfgStatusBadge.textContent = enabled ? ("ON (" + minutes + "분마다 " + (cfg.count || 5) + "문항)") : "OFF (중지됨)";
        autoCfgStatusBadge.style.color = enabled ? "var(--ok-text)" : "var(--muted)";
      }
      if (autoCfgCronText) {
        autoCfgCronText.textContent = data && data.cronSchedule ? ("cron: " + data.cronSchedule) : "";
      }
      if (autoCfgLastRun) {
        const statusMap = { success: "성공", error: "오류", idle: "대기" };
        const stText = statusMap[cfg.lastStatus] || cfg.lastStatus || "-";
        const genText = cfg.lastGeneratedCount ? (" · " + cfg.lastGeneratedCount + "문항") : "";
        autoCfgLastRun.textContent = cfg.lastRunAt ? (formatAutoTime(cfg.lastRunAt) + " (" + stText + genText + ")") : ("없음 (" + stText + ")");
      }
      if (autoCfgNextRun) {
        autoCfgNextRun.textContent = enabled && cfg.nextRunAt ? formatAutoTime(cfg.nextRunAt) : "-";
      }
      if (autoCfgCurrentModel) {
        const curModelId = cfg.model || "gemini-2.5-flash";
        const found = cachedAiModels.find(function (m) { return m.id === curModelId; });
        autoCfgCurrentModel.textContent = found ? (found.name || found.id) : curModelId;
      }
      if (autoCfgLastError) {
        if (cfg.lastError) {
          autoCfgLastError.textContent = "최근 오류: " + cfg.lastError;
          autoCfgLastError.classList.remove("hidden");
        } else {
          autoCfgLastError.classList.add("hidden");
        }
      }

      if (Array.isArray(data && data.availableModels) && data.availableModels.length > 0) {
        populateModelSelects(data.availableModels, cfg.model || "gemini-2.5-flash");
      } else if (autoCfgModel) {
        autoCfgModel.value = cfg.model || "gemini-2.5-flash";
        updateModelDescription("autoCfgModel", "autoCfgModelDesc");
      }

      if (autoCfgEnabled) autoCfgEnabled.checked = enabled;
      if (autoCfgIntervalMinutes) autoCfgIntervalMinutes.value = String(minutes);
      if (autoCfgCount) autoCfgCount.value = String(Number(cfg.count) || 5);
      if (autoCfgCategory) autoCfgCategory.value = cfg.category === "anyone" ? "anyone" : "essential";
      if (autoCfgLevel) autoCfgLevel.value = ["하", "중", "상"].includes(cfg.level) ? cfg.level : "";
      if (autoCfgTopic) autoCfgTopic.value = cfg.topic || "";
      syncPresetChips();
    }

    async function loadAutoConfig() {
      if (!isAdminUser()) return null;
      try {
        const res = await fetch(AI_AUTO_CONFIG_URL, { cache: "no-store", headers: getAuthHeaders() });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.ok) {
          throw new Error(data.error || ("HTTP " + res.status));
        }
        applyAutoConfigData(data);
        return data;
      } catch (err) {
        if (autoCfgStatusBadge) {
          autoCfgStatusBadge.textContent = "조회 실패 (" + err.message + ")";
          autoCfgStatusBadge.style.color = "var(--bad-text)";
        }
        return null;
      }
    }

    function openAutoConfigModal() {
      if (!aiAutoConfigModal) return;
      if (autoCfgFeedback) autoCfgFeedback.className = "hidden";
      aiAutoConfigModal.classList.add("open");
      loadAutoConfig();
    }

    function closeAutoConfigModal() {
      if (!aiAutoConfigModal) return;
      aiAutoConfigModal.classList.remove("open");
    }

    if (openAiAutoConfigModalBtn) openAiAutoConfigModalBtn.addEventListener("click", openAutoConfigModal);
    if (closeAutoConfigModalBtn) closeAutoConfigModalBtn.addEventListener("click", closeAutoConfigModal);
    if (cancelAutoConfigModalBtn) cancelAutoConfigModalBtn.addEventListener("click", closeAutoConfigModal);
    if (aiAutoConfigModal) {
      aiAutoConfigModal.addEventListener("click", function (e) {
        if (e.target === aiAutoConfigModal) closeAutoConfigModal();
      });
    }

    if (autoCfgModel) {
      autoCfgModel.addEventListener("change", function () {
        updateModelDescription("autoCfgModel", "autoCfgModelDesc");
      });
    }
    if (aiGenModel) {
      aiGenModel.addEventListener("change", function () {
        updateModelDescription("aiGenModel", "aiGenModelDesc");
      });
    }

    if (autoCfgIntervalMinutes) {
      autoCfgIntervalMinutes.addEventListener("input", syncPresetChips);
    }
    document.querySelectorAll("#autoCfgPresets .preset-chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        if (autoCfgIntervalMinutes) {
          autoCfgIntervalMinutes.value = chip.getAttribute("data-minutes") || "60";
          syncPresetChips();
        }
      });
    });

    function readAutoConfigPayload() {
      const intervalMinutes = Number(autoCfgIntervalMinutes.value);
      const count = Number(autoCfgCount.value);
      if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 10080) {
        throw new Error("실행 주기는 1~10080분 사이의 정수로 입력해 주세요.");
      }
      if (!Number.isInteger(count) || count < 1 || count > 10) {
        throw new Error("회당 생성 수는 1~10 사이의 정수로 입력해 주세요.");
      }
      const intervalHours = Number((intervalMinutes / 60).toFixed(4));
      return {
        enabled: Boolean(autoCfgEnabled && autoCfgEnabled.checked),
        model: autoCfgModel ? autoCfgModel.value : "gemini-2.5-flash",
        intervalHours: intervalHours,
        intervalMinutes: intervalMinutes,
        count: count,
        category: autoCfgCategory.value === "anyone" ? "anyone" : "essential",
        level: autoCfgLevel.value || "",
        topic: autoCfgTopic.value.trim(),
      };
    }

    async function saveAutoConfigToServer(payload) {
      const res = await fetch(AI_AUTO_CONFIG_URL, {
        method: "PUT",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.ok) {
        throw new Error(data.error || ("HTTP " + res.status));
      }
      applyAutoConfigData(data);
      return data;
    }

    if (aiAutoConfigForm) {
      aiAutoConfigForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        saveAutoConfigBtn.disabled = true;
        saveAutoConfigBtn.textContent = "저장 중...";
        if (autoCfgFeedback) autoCfgFeedback.className = "hidden";
        try {
          const payload = readAutoConfigPayload();
          await saveAutoConfigToServer(payload);
          if (autoCfgFeedback) {
            autoCfgFeedback.className = "form-msg ok";
            autoCfgFeedback.textContent = payload.enabled
              ? ("✓ 자동 등록 설정 저장 완료 (" + payload.intervalMinutes + "분마다 " + payload.count + "문항 생성)")
              : "✓ 자동 등록 모드가 비활성화(OFF)로 저장되었습니다.";
          }
          showManageFeedback("ok", payload.enabled
            ? ("⏰ AI 자동 등록이 " + payload.intervalMinutes + "분 주기로 활성화되었습니다.")
            : "⏰ AI 자동 등록이 비활성화(OFF)되었습니다.");
        } catch (err) {
          if (autoCfgFeedback) {
            autoCfgFeedback.className = "form-msg err";
            autoCfgFeedback.textContent = "설정 저장 실패: " + err.message;
          }
        } finally {
          saveAutoConfigBtn.disabled = false;
          saveAutoConfigBtn.textContent = "설정 저장";
        }
      });
    }

    if (runAutoConfigNowBtn) {
      runAutoConfigNowBtn.addEventListener("click", async function () {
        runAutoConfigNowBtn.disabled = true;
        saveAutoConfigBtn.disabled = true;
        runAutoConfigNowBtn.textContent = "AI 생성 실행 중...";
        if (autoCfgFeedback) autoCfgFeedback.className = "hidden";
        try {
          const payload = readAutoConfigPayload();
          await saveAutoConfigToServer(payload);

          const res = await fetch(AI_AUTO_CONFIG_URL + "/run-now", {
            method: "POST",
            headers: getAuthHeaders(),
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.ok) {
            throw new Error(data.error || ("HTTP " + res.status));
          }

          const genCount = data.generatedCount ?? (data.questions ? data.questions.length : payload.count);
          if (autoCfgFeedback) {
            autoCfgFeedback.className = "form-msg ok";
            autoCfgFeedback.textContent = "✓ 즉시 실행 완료! " + genCount + "개의 문항이 등록되었습니다.";
          }
          showManageFeedback("ok", "⏰ AI 자동등록 즉시 실행으로 " + genCount + "개 문항이 등록되었습니다.");
          await loadStats();
          loadBank();
        } catch (err) {
          if (autoCfgFeedback) {
            autoCfgFeedback.className = "form-msg err";
            autoCfgFeedback.textContent = "즉시 실행 실패: " + err.message;
          }
          loadAutoConfig();
        } finally {
          runAutoConfigNowBtn.disabled = false;
          saveAutoConfigBtn.disabled = false;
          runAutoConfigNowBtn.textContent = "▶ 지금 1회 실행";
        }
      });
    }

    const ADMIN_STUDY_INFO_BATCH_URL = ADMIN_QUESTION_URL + "/generate-study-info";
    const STUDY_AUTO_CONFIG_URL = ADMIN_QUESTION_URL + "/study-info-auto-config";
    const studyInfoAutoModal = document.getElementById("studyInfoAutoModal");
    const openStudyAutoConfigModalBtn = document.getElementById("openStudyAutoConfigModalBtn");
    const closeStudyAutoModalBtn = document.getElementById("closeStudyAutoModalBtn");
    const cancelStudyAutoModalBtn = document.getElementById("cancelStudyAutoModalBtn");
    const studyInfoAutoForm = document.getElementById("studyInfoAutoForm");
    const studyAutoEnabled = document.getElementById("studyAutoEnabled");
    const studyAutoModel = document.getElementById("studyAutoModel");
    const studyAutoModelDesc = document.getElementById("studyAutoModelDesc");
    const studyAutoCurrentModel = document.getElementById("studyAutoCurrentModel");
    const studyAutoIntervalMinutes = document.getElementById("studyAutoIntervalMinutes");
    const studyAutoLimit = document.getElementById("studyAutoLimit");
    const studyAutoScope = document.getElementById("studyAutoScope");
    const studyAutoFeedback = document.getElementById("studyAutoFeedback");
    const saveStudyAutoBtn = document.getElementById("saveStudyAutoBtn");
    const runStudyAutoNowBtn = document.getElementById("runStudyAutoNowBtn");
    const studyAutoStatusBadge = document.getElementById("studyAutoStatusBadge");
    const studyAutoMissingSummary = document.getElementById("studyAutoMissingSummary");
    const studyAutoLastRun = document.getElementById("studyAutoLastRun");
    const studyAutoNextRun = document.getElementById("studyAutoNextRun");
    const studyAutoCronText = document.getElementById("studyAutoCronText") || document.createElement("span");
    const studyAutoLastError = document.getElementById("studyAutoLastError");

    let studyAutoRunning = false;

    function getMissingStudyInfoItems(questions) {
      if (!Array.isArray(questions)) return [];
      return questions.filter(function (q) {
        return q && (!q.studyInfo || !String(q.studyInfo).trim());
      });
    }

    function updateStudyAutoMissingSummary(statsObj) {
      if (!studyAutoMissingSummary) return;
      if (statsObj && typeof statsObj.missingCount === "number") {
        studyAutoMissingSummary.textContent = "전체 DB 누락 " + statsObj.missingCount + "문항 / 전체 " + statsObj.totalQuestions + "문항 (완료 " + statsObj.filledCount + ")";
        studyAutoMissingSummary.style.color = statsObj.missingCount > 0 ? "var(--primary)" : "var(--ok-text)";
        return;
      }
      if (!statsData || !Array.isArray(statsData.questions)) {
        studyAutoMissingSummary.textContent = "문제 관리 목록 조회 후 표시";
        return;
      }
      const total = statsData.questions.length;
      const missing = getMissingStudyInfoItems(statsData.questions).length;
      studyAutoMissingSummary.textContent = missing > 0
        ? ("현재 조회 목록 기준 누락 " + missing + "문항 / 전체 " + total + "문항")
        : ("현재 조회 목록의 모든 문항(" + total + "문항)에 학습 정보 등록됨");
      studyAutoMissingSummary.style.color = missing > 0 ? "var(--primary)" : "var(--ok-text)";
    }

    function syncStudyAutoPresetChips() {
      const val = String(studyAutoIntervalMinutes ? studyAutoIntervalMinutes.value : "");
      document.querySelectorAll("#studyAutoPresets .preset-chip").forEach(function (chip) {
        chip.classList.toggle("active", chip.getAttribute("data-minutes") === val);
      });
    }

    function applyStudyAutoConfigData(data) {
      const cfg = (data && data.config) || {};
      const enabled = Boolean(cfg.enabled);
      const minutes = Number(cfg.intervalMinutes) || (Number(cfg.intervalHours) ? Number(cfg.intervalHours) * 60 : 60);
      const limit = Number(cfg.batchSize || cfg.count) || 10;

      if (openStudyAutoConfigModalBtn) {
        if (enabled) {
          openStudyAutoConfigModalBtn.textContent = "📘 학습정보 자동 ON (" + minutes + "분)";
          openStudyAutoConfigModalBtn.style.background = "var(--emerald-soft)";
          openStudyAutoConfigModalBtn.style.color = "var(--emerald)";
          openStudyAutoConfigModalBtn.style.borderColor = "rgba(16,185,129,0.4)";
        } else {
          openStudyAutoConfigModalBtn.textContent = "📘 학습정보 자동 OFF";
          openStudyAutoConfigModalBtn.style.background = "var(--surface-elevated)";
          openStudyAutoConfigModalBtn.style.color = "var(--muted)";
          openStudyAutoConfigModalBtn.style.borderColor = "var(--border)";
        }
      }

      if (studyAutoStatusBadge) {
        if (studyAutoRunning) {
          studyAutoStatusBadge.textContent = "실행 중... (학습 정보 생성)";
          studyAutoStatusBadge.style.color = "var(--primary)";
        } else {
          studyAutoStatusBadge.textContent = enabled ? ("ON (" + minutes + "분마다 최대 " + limit + "문항)") : "OFF (중지됨)";
          studyAutoStatusBadge.style.color = enabled ? "var(--ok-text)" : "var(--muted)";
        }
      }

      if (studyAutoLastRun) {
        const statusMap = { success: "성공", error: "오류", idle: "대기", empty: "누락 없음" };
        const stText = statusMap[cfg.lastStatus] || cfg.lastStatus || "-";
        const genText = cfg.lastUpdatedCount ? (" · " + cfg.lastUpdatedCount + "문항 업데이트") : "";
        studyAutoLastRun.textContent = cfg.lastRunAt ? (formatAutoTime(cfg.lastRunAt) + " (" + stText + genText + ")") : ("없음 (" + stText + ")");
      }

      if (studyAutoNextRun) {
        studyAutoNextRun.textContent = enabled && cfg.nextRunAt ? formatAutoTime(cfg.nextRunAt) : "-";
      }

      if (studyAutoCurrentModel) {
        const curModelId = cfg.model || "gemini-2.5-flash";
        const found = cachedAiModels.find(function (m) { return m.id === curModelId; });
        studyAutoCurrentModel.textContent = found ? (found.name || found.id) : curModelId;
      }

      if (studyAutoLastError) {
        if (cfg.lastError) {
          studyAutoLastError.textContent = "최근 오류: " + cfg.lastError;
          studyAutoLastError.classList.remove("hidden");
        } else {
          studyAutoLastError.classList.add("hidden");
        }
      }

      if (studyAutoEnabled) studyAutoEnabled.checked = enabled;
      if (studyAutoIntervalMinutes) studyAutoIntervalMinutes.value = String(minutes);
      if (studyAutoLimit) studyAutoLimit.value = String(limit);
      if (studyAutoModel) {
        studyAutoModel.value = cfg.model || "gemini-2.5-flash";
        updateModelDescription("studyAutoModel", "studyAutoModelDesc");
      }
      syncStudyAutoPresetChips();
      updateStudyAutoMissingSummary(data && data.stats ? data.stats : null);
    }

    async function loadStudyAutoConfig() {
      if (!isAdminUser()) return null;
      try {
        const res = await fetch(STUDY_AUTO_CONFIG_URL, { cache: "no-store", headers: getAuthHeaders() });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.ok) {
          throw new Error(data.error || ("HTTP " + res.status));
        }
        applyStudyAutoConfigData(data);
        return data;
      } catch (err) {
        if (studyAutoStatusBadge) {
          studyAutoStatusBadge.textContent = "조회 실패 (" + err.message + ")";
          studyAutoStatusBadge.style.color = "var(--bad-text)";
        }
        return null;
      }
    }

    function readStudyAutoFormValues() {
      const intervalMinutes = Number(studyAutoIntervalMinutes.value);
      const limit = Number(studyAutoLimit.value);
      if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 10080) {
        throw new Error("실행 주기는 1~10080분 사이의 정수로 입력해 주세요.");
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
        throw new Error("회당 처리 수는 1~20 사이의 정수로 입력해 주세요.");
      }
      const intervalHours = Number((intervalMinutes / 60).toFixed(4));
      return {
        enabled: Boolean(studyAutoEnabled && studyAutoEnabled.checked),
        model: studyAutoModel ? studyAutoModel.value : "gemini-2.5-flash",
        intervalMinutes: intervalMinutes,
        intervalHours: intervalHours,
        batchSize: limit,
        count: limit,
      };
    }

    async function saveStudyAutoConfigToServer(payload) {
      const res = await fetch(STUDY_AUTO_CONFIG_URL, {
        method: "PUT",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.ok) {
        throw new Error(data.error || ("HTTP " + res.status));
      }
      applyStudyAutoConfigData(data);
      return data;
    }

    function applyUpdatedStudyInfoItemsLocally(items) {
      if (!Array.isArray(items) || items.length === 0) return;
      const byId = {};
      items.forEach(function (it) {
        if (it && it.id && typeof it.studyInfo === "string" && it.studyInfo.trim()) {
          byId[String(it.id)] = it.studyInfo.trim();
        }
      });
      if (Array.isArray(bank)) {
        bank.forEach(function (q) {
          const qid = q && String(q.id || ("q_" + q.no));
          if (qid && byId[qid]) q.studyInfo = byId[qid];
        });
      }
      if (statsData && Array.isArray(statsData.questions)) {
        statsData.questions.forEach(function (q) {
          const qid = q && String(q.id || ("q_" + q.no));
          if (qid && byId[qid]) q.studyInfo = byId[qid];
        });
      }
    }

    async function runStudyInfoBatchOnce(opts) {
      const trigger = (opts && opts.trigger) || "manual";
      if (studyAutoRunning) {
        if (trigger === "manual") throw new Error("이미 학습 정보 업데이트가 실행 중입니다.");
        return null;
      }
      if (!isAdminUser() || !authSession || !authSession.access_token) {
        if (trigger === "manual") throw new Error("관리자 로그인이 필요합니다.");
        stopStudyAutoTimer();
        return null;
      }

      const cfg = (opts && opts.overrideConfig) ? opts.overrideConfig : studyAutoConfig;
      const reqBody = {
        limit: cfg.limit,
        model: cfg.model || "gemini-2.5-flash",
      };

      if (cfg.scope === "missing_filtered") {
        if (!statsData || !Array.isArray(statsData.questions)) {
          if (trigger === "manual") {
            throw new Error("먼저 문제 관리 목록을 불러온 뒤 실행해 주세요.");
          }
          studyAutoConfig.lastRunAt = new Date().toISOString();
          studyAutoConfig.lastStatus = "empty";
          studyAutoConfig.lastGeneratedCount = 0;
          studyAutoConfig.lastError = null;
          if (studyAutoConfig.enabled) {
            studyAutoConfig.nextRunAt = new Date(Date.now() + cfg.intervalMinutes * 60 * 1000).toISOString();
          }
          saveStudyAutoConfigToStorage();
          syncStudyAutoScheduler();
          return { ok: true, generatedCount: 0, items: [] };
        }
        const missingIds = getMissingStudyInfoItems(statsData.questions)
          .slice(0, cfg.limit)
          .map(function (q) { return String(q.id || ("q_" + q.no)); })
          .filter(Boolean);
        if (missingIds.length === 0) {
          studyAutoConfig.lastRunAt = new Date().toISOString();
          studyAutoConfig.lastStatus = "empty";
          studyAutoConfig.lastGeneratedCount = 0;
          studyAutoConfig.lastError = null;
          if (studyAutoConfig.enabled) {
            studyAutoConfig.nextRunAt = new Date(Date.now() + cfg.intervalMinutes * 60 * 1000).toISOString();
          }
          saveStudyAutoConfigToStorage();
          applyStudyAutoConfigUI(false);
          syncStudyAutoScheduler();
          return { ok: true, generatedCount: 0, items: [] };
        }
        reqBody.questionIds = missingIds;
      }

      studyAutoRunning = true;
      applyStudyAutoConfigUI(false);
      try {
        const res = await fetch(ADMIN_STUDY_INFO_BATCH_URL, {
          method: "POST",
          headers: getAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(reqBody),
        });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ("HTTP " + res.status));
        }

        const items = Array.isArray(data.items) ? data.items : [];
        const genCount = Number(data.generatedCount ?? items.length) || 0;
        applyUpdatedStudyInfoItemsLocally(items);

        studyAutoConfig.lastRunAt = new Date().toISOString();
        studyAutoConfig.lastStatus = genCount > 0 ? "success" : "empty";
        studyAutoConfig.lastGeneratedCount = genCount;
        studyAutoConfig.lastError = null;
        if (studyAutoConfig.enabled) {
          studyAutoConfig.nextRunAt = new Date(Date.now() + studyAutoConfig.intervalMinutes * 60 * 1000).toISOString();
        }
        saveStudyAutoConfigToStorage();

        if (genCount > 0 && activeMode === "stats" && statsData) {
          renderStats();
        }
        if (genCount > 0 && typeof render === "function" && Array.isArray(bank) && bank.length > 0) {
          render();
        }
        if (genCount > 0) {
          showManageFeedback("ok", "📘 학습 정보 자동 업데이트 완료: " + genCount + "개 문항에 학습 정보가 저장되었습니다.");
        }
        return data;
      } catch (err) {
        studyAutoConfig.lastRunAt = new Date().toISOString();
        studyAutoConfig.lastStatus = "error";
        studyAutoConfig.lastGeneratedCount = 0;
        studyAutoConfig.lastError = err && err.message ? err.message : String(err);
        if (studyAutoConfig.enabled) {
          studyAutoConfig.nextRunAt = new Date(Date.now() + studyAutoConfig.intervalMinutes * 60 * 1000).toISOString();
        }
        saveStudyAutoConfigToStorage();
        throw err;
      } finally {
        studyAutoRunning = false;
        applyStudyAutoConfigUI(false);
        if (studyAutoConfig.enabled) {
          syncStudyAutoScheduler();
        }
      }
    }

    function openStudyAutoModal() {
      if (!studyInfoAutoModal || !isAdminUser()) return;
      if (studyAutoFeedback) studyAutoFeedback.className = "hidden";
      if (typeof fetchAiModels === "function") fetchAiModels();
      applyStudyAutoConfigUI(true);
      studyInfoAutoModal.classList.add("open");
    }

    function closeStudyAutoModal() {
      if (!studyInfoAutoModal) return;
      studyInfoAutoModal.classList.remove("open");
    }

    if (openStudyAutoConfigModalBtn) openStudyAutoConfigModalBtn.addEventListener("click", openStudyAutoModal);
    if (closeStudyAutoModalBtn) closeStudyAutoModalBtn.addEventListener("click", closeStudyAutoModal);
    if (cancelStudyAutoModalBtn) cancelStudyAutoModalBtn.addEventListener("click", closeStudyAutoModal);
    if (studyInfoAutoModal) {
      studyInfoAutoModal.addEventListener("click", function (e) {
        if (e.target === studyInfoAutoModal) closeStudyAutoModal();
      });
    }

    if (studyAutoModel) {
      studyAutoModel.addEventListener("change", function () {
        updateModelDescription("studyAutoModel", "studyAutoModelDesc");
      });
    }
    if (studyAutoIntervalMinutes) {
      studyAutoIntervalMinutes.addEventListener("input", syncStudyAutoPresetChips);
    }
    document.querySelectorAll("#studyAutoPresets .preset-chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        if (studyAutoIntervalMinutes) {
          studyAutoIntervalMinutes.value = chip.getAttribute("data-minutes") || "60";
          syncStudyAutoPresetChips();
        }
      });
    });

    if (studyInfoAutoForm) {
      studyInfoAutoForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        saveStudyAutoBtn.disabled = true;
        saveStudyAutoBtn.textContent = "저장 중...";
        if (studyAutoFeedback) studyAutoFeedback.className = "hidden";
        try {
          const payload = readStudyAutoFormValues();
          await saveStudyAutoConfigToServer(payload);
          if (studyAutoFeedback) {
            studyAutoFeedback.className = "form-msg ok";
            studyAutoFeedback.textContent = payload.enabled
              ? ("✓ 학습 정보 자동 업데이트 설정 저장 완료 (" + payload.intervalMinutes + "분마다 최대 " + payload.batchSize + "문항)")
              : "✓ 학습 정보 자동 업데이트가 비활성화(OFF)로 저장되었습니다.";
          }
          showManageFeedback("ok", payload.enabled
            ? ("📘 학습 정보 자동 업데이트가 " + payload.intervalMinutes + "분 주기로 활성화되었습니다.")
            : "📘 학습 정보 자동 업데이트가 비활성화(OFF)되었습니다.");
          await loadStats();
        } catch (err) {
          if (studyAutoFeedback) {
            studyAutoFeedback.className = "form-msg err";
            studyAutoFeedback.textContent = "설정 저장 실패: " + err.message;
          }
        } finally {
          saveStudyAutoBtn.disabled = false;
          saveStudyAutoBtn.textContent = "설정 저장";
        }
      });
    }

    if (runStudyAutoNowBtn) {
      runStudyAutoNowBtn.addEventListener("click", async function () {
        runStudyAutoNowBtn.disabled = true;
        if (saveStudyAutoBtn) saveStudyAutoBtn.disabled = true;
        runStudyAutoNowBtn.textContent = "AI 생성 실행 중...";
        if (studyAutoFeedback) studyAutoFeedback.className = "hidden";
        try {
          const payload = readStudyAutoFormValues();
          await saveStudyAutoConfigToServer(payload);

          const res = await fetch(STUDY_AUTO_CONFIG_URL + "/run-now", {
            method: "POST",
            headers: getAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({ model: payload.model, batchSize: payload.batchSize }),
          });
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || !data.ok) {
            throw new Error(data.error || ("HTTP " + res.status));
          }

          const genCount = Number(data.updatedCount ?? data.generatedCount ?? (Array.isArray(data.items) ? data.items.length : 0)) || 0;
          if (Array.isArray(data.items)) {
            applyUpdatedStudyInfoItemsLocally(data.items);
          }
          if (studyAutoFeedback) {
            studyAutoFeedback.className = "form-msg ok";
            studyAutoFeedback.textContent = genCount > 0
              ? ("✓ 즉시 실행 완료! " + genCount + "개 문항의 학습 정보를 업데이트했습니다.")
              : "✓ 업데이트할 학습 정보 누락 문항이 없습니다.";
          }
          showManageFeedback("ok", "📘 학습 정보 자동 업데이트 즉시 실행으로 " + genCount + "개 문항이 업데이트되었습니다.");
          await loadStats();
          if (typeof render === "function" && Array.isArray(bank) && bank.length > 0) {
            render();
          }
        } catch (err) {
          if (studyAutoFeedback) {
            studyAutoFeedback.className = "form-msg err";
            studyAutoFeedback.textContent = "즉시 실행 실패: " + err.message;
          }
          loadStudyAutoConfig();
        } finally {
          runStudyAutoNowBtn.disabled = false;
          if (saveStudyAutoBtn) saveStudyAutoBtn.disabled = false;
          runStudyAutoNowBtn.textContent = "▶ 지금 1회 실행";
        }
      });
    }

    if (statsSortSelect) {
      statsSortSelect.addEventListener("change", function () {
        const v = statsSortSelect.value;
        updateStatsFilterResetBtn();
        if (v === "no_asc" || v === "no_desc" || v === "newest") {
          loadStats();
        } else {
          renderStats();
        }
      });
    }
    if (statsSearchInput) {
      statsSearchInput.addEventListener("input", function () {
        statsSearch = statsSearchInput.value;
        scheduleStatsReload();
      });
      statsSearchInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          if (statsFilterTimer) clearTimeout(statsFilterTimer);
          statsSearch = statsSearchInput.value;
          loadStats();
        }
      });
    }
    if (statsTopicInput) {
      statsTopicInput.addEventListener("input", function () {
        statsTopic = statsTopicInput.value;
        scheduleStatsReload();
      });
      statsTopicInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          if (statsFilterTimer) clearTimeout(statsFilterTimer);
          statsTopic = statsTopicInput.value;
          loadStats();
        }
      });
    }
    if (statsLevelSelect) {
      statsLevelSelect.addEventListener("change", function () {
        statsLevel = statsLevelSelect.value;
        updateStatsFilterResetBtn();
        loadStats();
      });
    }
    if (statsAuthorSelect) {
      statsAuthorSelect.addEventListener("change", function () {
        statsAuthorKey = statsAuthorSelect.value;
        updateStatsFilterResetBtn();
        loadStats();
      });
    }
    if (statsResetFiltersBtn) {
      statsResetFiltersBtn.addEventListener("click", resetStatsFilters);
    }
    refreshStatsBtn.addEventListener("click", loadStats);

    const quickCreateAnyoneBtnEl = document.getElementById("quickCreateAnyoneBtn");
    if (quickCreateAnyoneBtnEl) {
      quickCreateAnyoneBtnEl.addEventListener("click", function () {
        switchMode("create");
      });
    }



    if (daySelect) {
      daySelect.addEventListener("change", function (e) {
        gradeWarningMsg = "";
        isStudyCardFlipped = false;
        activeDay = Number(e.target.value) || 1;
        currentQuizIndex = 0;
        try { localStorage.setItem(QUIZ_ACTIVE_DAY_KEY, String(activeDay)); } catch (e) {}
        if (quizCategory === "favorites") {
          render();
        } else {
          loadBank();
        }
      });
    }
    document.querySelectorAll("[data-diffmode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        selectQuizDiffMode(btn.getAttribute("data-diffmode") || "rank");
      });
    });
    const resetDayBtn = document.getElementById("resetDayBtn");
    if (resetDayBtn) {
      resetDayBtn.addEventListener("click", function () {
        gradeWarningMsg = "";
        isStudyCardFlipped = false;
        const dayItems = pickQuestionsForDay(activeDay);
        dayItems.forEach(function (entry) {
          const k = getAnswerStorageKey(entry);
          delete answered[k];
          delete submittedAnswers[k];
          delete gradedQuestions[k];
          if (quizCategory === "essential") {
            delete answered[activeDay + "_" + entry.idx];
            delete submittedAnswers[activeDay + "_" + entry.idx];
            delete gradedQuestions[activeDay + "_" + entry.idx];
          }
        });
        writeStorage(ANS_KEY, answered);
        writeStorage(SUBMITTED_KEY, submittedAnswers);
        writeStorage(GRADED_KEY, gradedQuestions);
        currentQuizIndex = 0;
        render();
      });
    }
    const wrongNoteModal = document.getElementById("wrongNoteModal");
    const openWrongNoteBtn = document.getElementById("openWrongNoteBtn");
    const closeWrongModalBtn = document.getElementById("closeWrongModalBtn");

    function openWrongModal() {
      if (!wrongNoteModal) return;
      renderWrong();
      wrongNoteModal.classList.add("open");
    }

    function closeWrongModal() {
      if (!wrongNoteModal) return;
      wrongNoteModal.classList.remove("open");
    }

    if (openWrongNoteBtn) openWrongNoteBtn.addEventListener("click", openWrongModal);
    if (closeWrongModalBtn) closeWrongModalBtn.addEventListener("click", closeWrongModal);
    if (wrongNoteModal) {
      wrongNoteModal.addEventListener("click", function (e) {
        if (e.target === wrongNoteModal) closeWrongModal();
      });
    }

    const clearWrongBtn = document.getElementById("clearWrongBtn");
    if (clearWrongBtn) {
      clearWrongBtn.addEventListener("click", function () {
        wrongNotes = [];
        writeStorage(WRONG_KEY, wrongNotes);
        renderWrong();
      });
    }

    if (wrongList) {
      wrongList.addEventListener("click", function (event) {
        const deleteButton = event.target.closest(".wrong-delete-btn");
        if (!deleteButton) return;
        const index = Number(deleteButton.dataset.wrongIndex);
        if (!Number.isInteger(index) || index < 0 || index >= wrongNotes.length) return;
        wrongNotes.splice(index, 1);
        writeStorage(WRONG_KEY, wrongNotes);
        renderWrong();
      });
    }

    const COMMENTS_DELETE_BASE_URL = API_BASE + "/api/comments";
    const questionCommentsCache = {};
    const commentsModal = document.getElementById("commentsModal");
    const closeCommentsModalBtn = document.getElementById("closeCommentsModalBtn");
    const commentsModalSubtitle = document.getElementById("commentsModalSubtitle");
    const commentsListEl = document.getElementById("commentsList");
    const commentForm = document.getElementById("commentForm");
    const commentLoginNotice = document.getElementById("commentLoginNotice");
    const commentGoLoginBtn = document.getElementById("commentGoLoginBtn");
    const commentReplyBanner = document.getElementById("commentReplyBanner");
    const commentReplyBannerText = document.getElementById("commentReplyBannerText");
    const cancelReplyBtn = document.getElementById("cancelReplyBtn");
    const commentContentInput = document.getElementById("commentContent");
    const commentSubmitBtn = document.getElementById("commentSubmitBtn");
    const commentFeedbackEl = document.getElementById("commentFeedback");

    function isCommentAuthReady() {
      return Boolean(authSession && authSession.user && authSession.access_token);
    }

    function syncCommentComposerAuth() {
      const loggedIn = isCommentAuthReady();
      if (commentForm) commentForm.classList.toggle("hidden", !loggedIn);
      if (commentLoginNotice) commentLoginNotice.classList.toggle("hidden", loggedIn);
      if (!loggedIn) {
        setReplyTarget(null, "");
      }
      if (commentsModal && commentsModal.classList.contains("open") && activeCommentQid) {
        renderCommentsModalBody();
      }
    }

    let activeCommentQid = "";
    let activeCommentQNo = null;
    let replyParentId = null;
    let pendingDeleteCommentId = null;

    function getCurrentUserSub() {
      if (authSession && authSession.user && authSession.user.id) {
        return String(authSession.user.id);
      }
      const token = authSession && authSession.access_token ? authSession.access_token : "";
      const payload = parseJwtPayload(token);
      return payload && payload.sub ? String(payload.sub) : "";
    }

    function getCurrentUserDisplayName() {
      if (userProfileState && userProfileState.nickname) {
        return String(userProfileState.nickname).trim();
      }
      const user = authSession && authSession.user ? authSession.user : null;
      if (!user) return "";
      const nick = user.user_metadata && user.user_metadata.nickname ? String(user.user_metadata.nickname).trim() : "";
      if (nick) return nick;
      if (user.email) return String(user.email).split("@")[0];
      return "회원";
    }

    function countCommentsTree(list) {
      if (!Array.isArray(list)) return 0;
      let total = 0;
      list.forEach(function (c) {
        total += 1;
        if (Array.isArray(c.replies) && c.replies.length > 0) {
          total += countCommentsTree(c.replies);
        }
      });
      return total;
    }

    function formatCommentTime(raw) {
      if (!raw) return "";
      const normalized = String(raw).indexOf("T") === -1 ? String(raw).replace(" ", "T") + "Z" : String(raw);
      const d = new Date(normalized);
      if (isNaN(d.getTime())) return String(raw);
      return d.toLocaleString("ko-KR", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    }

    function updateCardCommentButtonCount(qid) {
      const btn = document.getElementById("cardCommentBtn");
      if (!btn || btn.getAttribute("data-comment-qid") !== String(qid)) return;
      const entry = questionCommentsCache[qid];
      const cnt = entry ? entry.count : 0;
      btn.classList.toggle("has-comments", cnt > 0);
      const iconSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
      btn.innerHTML = iconSvg + '<span>의견</span>' + (cnt > 0 ? ('<span class="comment-count-num">' + cnt + '</span>') : '');
    }

    function updateCommentsSubtitle() {
      if (!commentsModalSubtitle) return;
      const entry = questionCommentsCache[activeCommentQid];
      const cnt = entry && entry.loaded ? entry.count : null;
      const parts = [];
      if (activeCommentQNo !== null && activeCommentQNo !== undefined) {
        parts.push("#" + activeCommentQNo);
      }
      if (cnt !== null) {
        parts.push(cnt + "건");
      }
      commentsModalSubtitle.textContent = parts.join(" · ");
    }

    function showCommentFeedback(type, msg) {
      if (!commentFeedbackEl) return;
      if (!msg) {
        commentFeedbackEl.className = "hidden";
        commentFeedbackEl.textContent = "";
        return;
      }
      commentFeedbackEl.className = "form-msg " + (type === "ok" ? "ok" : "err");
      commentFeedbackEl.textContent = msg;
    }

    function setReplyTarget(parentId, authorName) {
      replyParentId = parentId || null;
      if (commentReplyBanner && commentReplyBannerText) {
        if (replyParentId) {
          commentReplyBannerText.textContent = (authorName || "작성자") + "님에게 답글 작성 중";
          commentReplyBanner.classList.remove("hidden");
          if (commentContentInput) commentContentInput.focus();
        } else {
          commentReplyBanner.classList.add("hidden");
          commentReplyBannerText.textContent = "";
        }
      }
    }

    function canDeleteComment(comment) {
      const token = authSession && authSession.access_token ? authSession.access_token : "";
      if (!token || !comment) return false;
      if (isAdminUser()) return true;
      const sub = getCurrentUserSub();
      return Boolean(sub && comment.userKey && String(comment.userKey) === sub);
    }

    function renderCommentNode(comment, isReply) {
      const itemCls = isReply ? "comment-reply-item" : "comment-item";
      const authorLabel = comment.authorName || "익명";
      const timeLabel = formatCommentTime(comment.createdAt);
      const deletable = canDeleteComment(comment);
      const isPendingDel = pendingDeleteCommentId === Number(comment.id);

      let deleteHtml = "";
      if (deletable) {
        if (isPendingDel) {
          deleteHtml =
            '<button type="button" class="comment-link-btn confirm-danger" data-del-confirm="' + esc(comment.id) + '">삭제 확인</button>' +
            '<button type="button" class="comment-link-btn" data-del-cancel="1">취소</button>';
        } else {
          deleteHtml = '<button type="button" class="comment-link-btn danger" data-del-ask="' + esc(comment.id) + '">삭제</button>';
        }
      }

      const repliesHtml = (Array.isArray(comment.replies) && comment.replies.length > 0)
        ? ('<div class="comment-replies">' + comment.replies.map(function (r) { return renderCommentNode(r, true); }).join("") + '</div>')
        : "";

      const canReply = isCommentAuthReady();
      const replyHtml = canReply
        ? ('<button type="button" class="comment-link-btn" data-reply-id="' + esc(comment.id) + '" data-reply-author="' + esc(authorLabel) + '">답글</button>')
        : "";
      const actionsInner = replyHtml + deleteHtml;
      const actionsHtml = actionsInner
        ? ('<div class="comment-actions">' + actionsInner + '</div>')
        : "";

      return (
        '<div class="' + itemCls + '">' +
          '<div class="comment-item-head">' +
            '<div class="comment-author-meta"><span class="comment-author-name">' + esc(authorLabel) + '</span></div>' +
            '<span class="comment-time">' + esc(timeLabel) + '</span>' +
          '</div>' +
          '<div class="comment-body">' + esc(comment.content) + '</div>' +
          actionsHtml +
          repliesHtml +
        '</div>'
      );
    }

    function renderCommentsModalBody() {
      if (!commentsListEl) return;
      const entry = questionCommentsCache[activeCommentQid];
      if (!entry || entry.loading) {
        commentsListEl.innerHTML = '<div class="stats-empty" style="padding:24px 14px;">의견을 불러오는 중...</div>';
        return;
      }
      if (entry.error) {
        commentsListEl.innerHTML =
          '<div class="stats-empty" style="padding:22px 14px; display:flex; flex-direction:column; gap:10px; align-items:center;">' +
            '<span style="color:var(--bad-text);">' + esc(entry.error) + '</span>' +
            '<button type="button" class="btn-sm" id="retryLoadCommentsBtn">다시 불러오기</button>' +
          '</div>';
        const retryBtn = document.getElementById("retryLoadCommentsBtn");
        if (retryBtn) {
          retryBtn.addEventListener("click", function () { fetchQuestionComments(activeCommentQid, true); });
        }
        return;
      }
      if (!Array.isArray(entry.comments) || entry.comments.length === 0) {
        const emptyMsg = isCommentAuthReady()
          ? "아직 등록된 의견이 없습니다. 첫 의견을 남겨 보세요."
          : "아직 등록된 의견이 없습니다.";
        commentsListEl.innerHTML = '<div class="stats-empty" style="padding:28px 14px;">' + emptyMsg + '</div>';
        return;
      }
      commentsListEl.innerHTML = entry.comments.map(function (c) { return renderCommentNode(c, false); }).join("");

      commentsListEl.querySelectorAll("[data-reply-id]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          setReplyTarget(Number(btn.getAttribute("data-reply-id")), btn.getAttribute("data-reply-author") || "");
        });
      });
      commentsListEl.querySelectorAll("[data-del-ask]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          pendingDeleteCommentId = Number(btn.getAttribute("data-del-ask"));
          renderCommentsModalBody();
        });
      });
      commentsListEl.querySelectorAll("[data-del-cancel]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          pendingDeleteCommentId = null;
          renderCommentsModalBody();
        });
      });
      commentsListEl.querySelectorAll("[data-del-confirm]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          deleteCommentById(Number(btn.getAttribute("data-del-confirm")));
        });
      });
    }

    async function fetchQuestionComments(qid, force) {
      if (!qid) return;
      const existing = questionCommentsCache[qid];
      if (!force && existing && (existing.loaded || existing.loading)) {
        return;
      }
      questionCommentsCache[qid] = {
        loaded: false,
        loading: true,
        error: "",
        comments: existing ? existing.comments : [],
        count: existing ? existing.count : 0,
      };
      if (commentsModal && commentsModal.classList.contains("open") && activeCommentQid === qid) {
        renderCommentsModalBody();
      }
      try {
        const res = await fetch(
          API_BASE + "/api/questions/" + encodeURIComponent(qid) + "/comments",
          { method: "GET", cache: "no-store", headers: getAuthHeaders() }
        );
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ("HTTP " + res.status));
        }
        const list = Array.isArray(data.comments) ? data.comments : [];
        questionCommentsCache[qid] = {
          loaded: true,
          loading: false,
          error: "",
          comments: list,
          count: countCommentsTree(list),
        };
      } catch (err) {
        questionCommentsCache[qid] = {
          loaded: false,
          loading: false,
          error: "의견을 불러오지 못했습니다 (" + (err && err.message ? err.message : "오류") + ")",
          comments: [],
          count: 0,
        };
      }
      updateCardCommentButtonCount(qid);
      if (commentsModal && commentsModal.classList.contains("open") && activeCommentQid === qid) {
        updateCommentsSubtitle();
        renderCommentsModalBody();
      }
    }

    async function deleteCommentById(commentId) {
      if (!commentId || !activeCommentQid) return;
      showCommentFeedback("", "");
      try {
        const res = await fetch(
          COMMENTS_DELETE_BASE_URL + "/" + encodeURIComponent(String(commentId)),
          { method: "DELETE", headers: getAuthHeaders() }
        );
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ("HTTP " + res.status));
        }
        pendingDeleteCommentId = null;
        if (replyParentId === commentId) {
          setReplyTarget(null, "");
        }
        await fetchQuestionComments(activeCommentQid, true);
        showCommentFeedback("ok", "의견이 삭제되었습니다.");
      } catch (err) {
        pendingDeleteCommentId = null;
        renderCommentsModalBody();
        showCommentFeedback("err", "삭제 실패: " + (err && err.message ? err.message : "오류"));
      }
    }

    function openCommentsModal(qid, qNo) {
      if (!commentsModal || !qid) return;
      activeCommentQid = String(qid);
      activeCommentQNo = qNo;
      pendingDeleteCommentId = null;
      setReplyTarget(null, "");
      showCommentFeedback("", "");
      syncCommentComposerAuth();
      updateCommentsSubtitle();
      renderCommentsModalBody();
      commentsModal.classList.add("open");
      fetchQuestionComments(activeCommentQid, true);
    }

    function closeCommentsModal() {
      if (!commentsModal) return;
      commentsModal.classList.remove("open");
      pendingDeleteCommentId = null;
      setReplyTarget(null, "");
      showCommentFeedback("", "");
    }

    if (closeCommentsModalBtn) closeCommentsModalBtn.addEventListener("click", closeCommentsModal);
    if (commentsModal) {
      commentsModal.addEventListener("click", function (e) {
        if (e.target === commentsModal) closeCommentsModal();
      });
    }
    if (cancelReplyBtn) {
      cancelReplyBtn.addEventListener("click", function () {
        setReplyTarget(null, "");
      });
    }
    if (commentGoLoginBtn) {
      commentGoLoginBtn.addEventListener("click", function () {
        closeCommentsModal();
        setAuthMode("login");
        switchMode("auth");
      });
    }
    if (commentForm) {
      commentForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        if (!activeCommentQid) return;
        if (!isCommentAuthReady()) {
          showCommentFeedback("err", "로그인 후 의견을 등록할 수 있습니다.");
          syncCommentComposerAuth();
          return;
        }
        const content = commentContentInput ? commentContentInput.value.trim() : "";
        if (!content) {
          showCommentFeedback("err", "의견 내용을 입력해 주세요.");
          return;
        }
        const body = {
          content: content,
          authorName: getCurrentUserDisplayName(),
        };
        if (replyParentId !== null) {
          body.parentId = replyParentId;
        }

        if (commentSubmitBtn) {
          commentSubmitBtn.disabled = true;
          commentSubmitBtn.textContent = "등록 중...";
        }
        showCommentFeedback("", "");
        try {
          const res = await fetch(
            API_BASE + "/api/questions/" + encodeURIComponent(activeCommentQid) + "/comments",
            {
              method: "POST",
              headers: getAuthHeaders({ "Content-Type": "application/json" }),
              body: JSON.stringify(body),
            }
          );
          const data = await res.json().catch(function () { return {}; });
          if (!res.ok || data.ok === false) {
            throw new Error(data.error || ("HTTP " + res.status));
          }
          if (commentContentInput) commentContentInput.value = "";
          setReplyTarget(null, "");
          await fetchQuestionComments(activeCommentQid, true);
          let rewardSuffix = "";
          if (data && data.rank && typeof applyRankPayload === "function") {
            const earned = Number(data.rank.earnedPoints ?? data.rank.awardedPoints ?? data.rank.rewardedPoints ?? data.rank.pointsEarned ?? 0);
            applyRankPayload(data.rank);
            if (earned > 0) rewardSuffix = " (+" + earned + "P)";
          } else if (typeof fetchMyRank === "function") {
            const prevPts = (myRankState.rank && typeof myRankState.rank.totalPoints === "number") ? myRankState.rank.totalPoints : null;
            await fetchMyRank(true);
            const nextPts = (myRankState.rank && typeof myRankState.rank.totalPoints === "number") ? myRankState.rank.totalPoints : null;
            if (prevPts !== null && nextPts !== null && nextPts > prevPts) {
              rewardSuffix = " (+" + (nextPts - prevPts) + "P)";
            }
          }
          showCommentFeedback("ok", "의견이 등록되었습니다." + rewardSuffix);
        } catch (err) {
          showCommentFeedback("err", "등록 실패: " + (err && err.message ? err.message : "오류"));
        } finally {
          if (commentSubmitBtn) {
            commentSubmitBtn.disabled = false;
            commentSubmitBtn.textContent = "등록";
          }
        }
      });
    }

    const DEFAULT_RANK_TIER_NAMES = [
      ["임차인 (후순위)", "임차인"],
      ["임차인 (소액우선변제)", "임차인"],
      ["임차인 (대항력)", "임차인"],
      ["임차인 (우선변제)", "임차인"],
      ["임차인 (임차권 등기)", "임차인"],
      ["임차인 (전세권 포함)", "임차인"],
      ["전세권자 (배당요구 X)", "전세권자"],
      ["전세권자 (선순위)", "전세권자"],
      ["전세권자 (배당요구 O)", "전세권자"],
      ["전세권자 (경매신청)", "전세권자"],
      ["소유권자 (지분소유자)", "소유권자"],
      ["소유권자 (가등기권자)", "소유권자"],
      ["소유권자 (공유물분할청구권자)", "소유권자"],
      ["소유권자 (경매신청인)", "소유권자"],
      ["소유권자 (가처분권자)", "소유권자"],
      ["유치권자 (유치권신고자)", "유치권자"],
      ["유치권자 (가짜 유치권자)", "유치권자"],
      ["유치권자 (일반 유치권자)", "유치권자"],
      ["근저당권자 (후순위)", "근저당권자"],
      ["근저당권자 (선순위)", "근저당권자"],
      ["임대인", "최상위 권리 및 소유"],
      ["건물주", "최상위 권리 및 소유"],
      ["당해세채권자 (국가)", "최상위 권리 및 소유"],
    ];
    const DEFAULT_RANK_TIERS = DEFAULT_RANK_TIER_NAMES.map(function ([name, group], index) {
      return {
        key: "lv" + (index + 1),
        label: "Lv" + (index + 1) + " " + name,
        group: group,
        minPoints: index * 1000,
        maxPoints: index < 22 ? (index + 1) * 1000 - 1 : null,
      };
    });
    const DEFAULT_RANK_RULES = {
      dailyGoalCount: 5,
      correctPoints: 20,
      wrongPoints: 5,
      dailyGoalBonus: 30,
      streakBonusPerDay: 10,
      maxStreakBonus: 100,
      commentPoints: 10,
      maxDailyCommentRewardCount: 5,
      timezone: "Asia/Seoul",
    };

    const LEGACY_TIER_VISUALS = {
      bronze: { color: "#cd7f32", accent: "#f0b27a", dark: "#784212" },
      silver: { color: "#94a3b8", accent: "#e2e8f0", dark: "#475569" },
      gold: { color: "#f5b82e", accent: "#fde68a", dark: "#92400e" },
      platinum: { color: "#2dd4bf", accent: "#99f6e4", dark: "#115e59" },
      diamond: { color: "#3b82f6", accent: "#bfdbfe", dark: "#1e3a8a" },
      master: { color: "#a855f7", accent: "#e9d5ff", dark: "#581c87" },
      grandmaster: { color: "#f43f5e", accent: "#fde047", dark: "#881337" },
    };

    const headerRankBtn = document.getElementById("headerRankBtn");
    const headerRankIcon = document.getElementById("headerRankIcon");
    const headerRankLabel = document.getElementById("headerRankLabel");
    const headerRankPts = document.getElementById("headerRankPts");
    const menuRankCard = document.getElementById("menuRankCard");
    const menuRankEmblem = document.getElementById("menuRankEmblem");
    const menuRankTitle = document.getElementById("menuRankTitle");
    const menuRankPts = document.getElementById("menuRankPts");
    const menuRankMeta = document.getElementById("menuRankMeta");
    const menuRankProgressFill = document.getElementById("menuRankProgressFill");
    const rankModal = document.getElementById("rankModal");
    const closeRankModalBtn = document.getElementById("closeRankModalBtn");
    const rankModalSubtitle = document.getElementById("rankModalSubtitle");
    const rankModalBody = document.getElementById("rankModalBody");

    const myRankState = {
      loaded: false,
      loading: false,
      error: "",
      ownerKey: "",
      rank: null,
      tiers: DEFAULT_RANK_TIERS.slice(),
      rules: Object.assign({}, DEFAULT_RANK_RULES),
    };
    const leaderboardState = {
      loaded: false,
      loading: false,
      error: "",
      totalUsers: 0,
      items: [],
      myRank: null,
    };
    let activeRankTab = "me";

    function getCurrentRankOwnerKey() {
      const sub = getCurrentUserSub();
      if (sub) return "jwt:" + sub;
      return "guest:" + getOrCreateUserKey();
    }

    function getTierVisual(tierKey) {
      const k = String(tierKey || "lv1").toLowerCase();
      const lvMatch = /^lv(\d+)$/.exec(k);
      if (lvMatch) {
        const lv = Number(lvMatch[1]);
        if (lv <= 6) return { color: "#cd7f32", accent: "#f0b27a", dark: "#784212" };
        if (lv <= 11) return { color: "#0f766e", accent: "#99f6e4", dark: "#134e4a" };
        if (lv <= 17) return { color: "#2563eb", accent: "#bfdbfe", dark: "#1e3a8a" };
        if (lv <= 20) return { color: "#7c3aed", accent: "#ddd6fe", dark: "#4c1d95" };
        return { color: "#dc2626", accent: "#fecaca", dark: "#7f1d1d" };
      }
      return LEGACY_TIER_VISUALS[k] || LEGACY_TIER_VISUALS.bronze;
    }

    function getTierLevelNumber(tierKey) {
      const k = String(tierKey || "lv1").toLowerCase();
      const lvMatch = /^lv(\d+)$/.exec(k);
      if (lvMatch) return Number(lvMatch[1]);
      const tiers = Array.isArray(myRankState.tiers) && myRankState.tiers.length > 0 ? myRankState.tiers : DEFAULT_RANK_TIERS;
      const idx = tiers.findIndex(function (t) { return String(t.key).toLowerCase() === k; });
      return idx >= 0 ? idx + 1 : 1;
    }

    function getTierDisplayLabel(tier) {
      const label = tier && tier.label ? String(tier.label) : "";
      return /^Lv\s*\d+\s*/i.test(label) ? label : ("Lv" + getTierLevelNumber(tier && tier.key) + (label ? (" " + label) : ""));
    }

    function getTierNameOnly(tier) {
      const label = tier && tier.label ? String(tier.label) : "";
      return label.replace(/^Lv\s*\d+\s*/i, "").trim();
    }

    function renderTierEmblemSvg(tierKey, size) {
      const k = String(tierKey || "lv1").toLowerCase();
      const s = Number(size) || 20;
      const v = getTierVisual(k);
      if (k === "diamond") {
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<polygon points="6,3 18,3 22,9 12,21 2,9" fill="' + v.color + '" stroke="' + v.dark + '" stroke-width="1.3" stroke-linejoin="round"/>' +
          '<polygon points="6,3 12,9 2,9" fill="' + v.accent + '" fill-opacity="0.7"/>' +
          '<polygon points="18,3 12,9 22,9" fill="' + v.accent + '" fill-opacity="0.45"/>' +
          '<polygon points="12,9 18,3 6,3" fill="' + v.accent + '" fill-opacity="0.9"/>' +
        '</svg>';
      }
      if (k === "master") {
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<path d="M12 2L19 5.5V11.5C19 16.5 15.8 20.4 12 22C8.2 20.4 5 16.5 5 11.5V5.5L12 2Z" fill="' + v.color + '" stroke="' + v.dark + '" stroke-width="1.3" stroke-linejoin="round"/>' +
          '<path d="M7.5 13.5L9 8.5L12 11L15 8.5L16.5 13.5H7.5Z" fill="' + v.accent + '" stroke="' + v.dark + '" stroke-width="0.9" stroke-linejoin="round"/>' +
        '</svg>';
      }
      if (k === "grandmaster") {
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<path d="M12 1.8L20 5.3V11.6C20 16.8 16.4 20.7 12 22.4C7.6 20.7 4 16.8 4 11.6V5.3L12 1.8Z" fill="' + v.color + '" stroke="' + v.dark + '" stroke-width="1.3" stroke-linejoin="round"/>' +
          '<path d="M6.8 14L8.2 8.2L12 10.9L15.8 8.2L17.2 14L12 16.6L6.8 14Z" fill="' + v.accent + '" stroke="' + v.dark + '" stroke-width="0.9" stroke-linejoin="round"/>' +
          '<circle cx="12" cy="6.2" r="1.3" fill="' + v.accent + '"/>' +
        '</svg>';
      }
      if (k === "platinum") {
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<path d="M12 2L19 5.5V11.5C19 16.5 15.8 20.4 12 22C8.2 20.4 5 16.5 5 11.5V5.5L12 2Z" fill="' + v.color + '" stroke="' + v.dark + '" stroke-width="1.3" stroke-linejoin="round"/>' +
          '<polygon points="12,6.8 13.5,10 17,10.4 14.4,12.7 15.1,16.1 12,14.3 8.9,16.1 9.6,12.7 7,10.4 10.5,10" fill="' + v.accent + '"/>' +
        '</svg>';
      }
      if (k === "gold") {
        return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<path d="M12 2L19 5.5V11.5C19 16.5 15.8 20.4 12 22C8.2 20.4 5 16.5 5 11.5V5.5L12 2Z" fill="' + v.color + '" stroke="' + v.dark + '" stroke-width="1.3" stroke-linejoin="round"/>' +
          '<path d="M12 6.5L14.2 10.2L12 16.5L9.8 10.2L12 6.5Z" fill="' + v.accent + '"/>' +
        '</svg>';
      }
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<path d="M12 2.2L19 5.6V11.5C19 16.3 15.8 20.2 12 21.8C8.2 20.2 5 16.3 5 11.5V5.6L12 2.2Z" fill="' + v.color + '" stroke="' + v.dark + '" stroke-width="1.3" stroke-linejoin="round"/>' +
        '<path d="M8.5 11L12 13.8L15.5 11" stroke="' + v.accent + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
    }

    function formatPointsNum(val) {
      const n = Number(val);
      return isFinite(n) ? n.toLocaleString("ko-KR") : "0";
    }

    function renderRankSummaryChips() {
      const r = myRankState.rank;
      const tier = (r && r.tier) ? r.tier : { key: "lv1", label: "Lv1 임차인 (후순위)", progressPercent: 0, nextTier: { key: "lv2", label: "Lv2 임차인 (소액우선변제)", pointsNeeded: 1000 } };
      const tierKey = String(tier.key || "lv1").toLowerCase();
      const tierLabel = getTierDisplayLabel(tier);
      const lv = getTierLevelNumber(tierKey);
      const pts = r ? Number(r.totalPoints || 0) : 0;
      const streak = r ? Number(r.currentStreak || 0) : 0;
      const pct = Math.max(0, Math.min(100, Number(tier.progressPercent || 0)));
      const visual = getTierVisual(tierKey);

      if (headerRankBtn) {
        headerRankBtn.style.borderColor = visual.color;
        headerRankBtn.title = tierLabel + " · " + formatPointsNum(pts) + "P (클릭해 랭크 보기)";
        headerRankBtn.setAttribute("aria-label", "내 랭크 " + tierLabel + " " + formatPointsNum(pts) + "포인트");
      }
      if (headerRankIcon) {
        headerRankIcon.innerHTML = renderTierEmblemSvg(tierKey, 16);
      }
      if (headerRankLabel) {
        headerRankLabel.textContent = tierLabel;
      }
      if (headerRankPts) {
        headerRankPts.textContent = formatPointsNum(pts) + "P";
      }

      if (menuRankEmblem) {
        menuRankEmblem.innerHTML = renderTierEmblemSvg(tierKey, 34);
      }
      if (menuRankTitle) {
        menuRankTitle.textContent = tierLabel;
      }
      if (menuRankPts) {
        menuRankPts.textContent = formatPointsNum(pts) + "P";
      }
      if (menuRankMeta) {
        const posText = (r && r.position !== null && r.position !== undefined)
          ? (r.position + "위" + (r.totalUsers ? " / " + r.totalUsers + "명" : ""))
          : "순위 집계 전";
        menuRankMeta.textContent = posText + " · 연속 " + streak + "일";
      }
      if (menuRankProgressFill) {
        menuRankProgressFill.style.width = pct + "%";
        menuRankProgressFill.style.background = visual.color;
      }
    }

    function applyRankPayload(rankPayload) {
      if (!rankPayload || typeof rankPayload !== "object") return;
      if (rankPayload.tier && typeof rankPayload.totalPoints === "number") {
        myRankState.rank = rankPayload;
        myRankState.loaded = true;
        myRankState.error = "";
        myRankState.ownerKey = getCurrentRankOwnerKey();
        renderRankSummaryChips();
        if (rankModal && rankModal.classList.contains("open") && activeRankTab === "me") {
          renderRankModalBody();
        }
      } else {
        fetchMyRank(true);
      }
    }

    async function fetchMyRank(force) {
      const ownerKey = getCurrentRankOwnerKey();
      if (!force && myRankState.loading && myRankState.ownerKey === ownerKey) return;
      if (!force && myRankState.loaded && myRankState.ownerKey === ownerKey) return;
      myRankState.loading = true;
      myRankState.ownerKey = ownerKey;
      myRankState.error = "";
      try {
        const hasToken = Boolean(authSession && authSession.access_token);
        const url = hasToken ? RANK_ME_URL : (RANK_ME_URL + "?userKey=" + encodeURIComponent(getOrCreateUserKey()));
        const res = await fetch(url, { method: "GET", cache: "no-store", headers: getAuthHeaders() });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ("HTTP " + res.status));
        }
        myRankState.rank = data.rank || null;
        if (Array.isArray(data.tiers) && data.tiers.length > 0) myRankState.tiers = data.tiers;
        if (data.rules && typeof data.rules === "object") myRankState.rules = data.rules;
        myRankState.loaded = true;
        myRankState.error = "";
      } catch (err) {
        myRankState.error = "랭크 정보를 불러오지 못했습니다 (" + (err && err.message ? err.message : "오류") + ")";
      } finally {
        myRankState.loading = false;
      }
      renderRankSummaryChips();
      if (rankModal && rankModal.classList.contains("open")) {
        renderRankModalBody();
      }
    }

    async function fetchRankLeaderboard(force) {
      if (!force && leaderboardState.loading) return;
      leaderboardState.loading = true;
      leaderboardState.error = "";
      if (rankModal && rankModal.classList.contains("open") && activeRankTab === "leaderboard") {
        renderRankModalBody();
      }
      try {
        const hasToken = Boolean(authSession && authSession.access_token);
        const qs = hasToken ? "?limit=20" : ("?limit=20&userKey=" + encodeURIComponent(getOrCreateUserKey()));
        const res = await fetch(RANK_LEADERBOARD_URL + qs, { method: "GET", cache: "no-store", headers: getAuthHeaders() });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || ("HTTP " + res.status));
        }
        leaderboardState.totalUsers = Number(data.totalUsers || 0);
        leaderboardState.items = Array.isArray(data.leaderboard) ? data.leaderboard : [];
        leaderboardState.myRank = data.myRank || null;
        if (Array.isArray(data.tiers) && data.tiers.length > 0) myRankState.tiers = data.tiers;
        if (data.rules && typeof data.rules === "object") myRankState.rules = data.rules;
        leaderboardState.loaded = true;
        leaderboardState.error = "";
      } catch (err) {
        leaderboardState.error = "랭킹 보드를 불러오지 못했습니다 (" + (err && err.message ? err.message : "오류") + ")";
      } finally {
        leaderboardState.loading = false;
      }
      if (rankModal && rankModal.classList.contains("open") && activeRankTab === "leaderboard") {
        renderRankModalBody();
      }
    }

    function syncRankAuthChange() {
      const nextOwner = getCurrentRankOwnerKey();
      if (myRankState.ownerKey !== nextOwner) {
        const hadPrevOwner = Boolean(myRankState.ownerKey);
        myRankState.loaded = false;
        myRankState.rank = null;
        leaderboardState.loaded = false;
        renderRankSummaryChips();
        fetchMyRank(true);
        if (hadPrevOwner && quizCategory !== "favorites" && (quizDiffMode === "rank" || quizDiffMode === "하" || quizDiffMode === "중" || quizDiffMode === "상")) {
          loadBank();
        }
      }
    }

    function renderRankTabMe() {
      if (myRankState.loading && !myRankState.rank) {
        return '<div class="stats-empty" style="padding:28px 14px;">내 랭크 정보를 불러오는 중...</div>';
      }
      if (myRankState.error && !myRankState.rank) {
        return '<div class="stats-empty" style="padding:22px 14px; display:flex; flex-direction:column; gap:10px; align-items:center;">' +
          '<span style="color:var(--bad-text);">' + esc(myRankState.error) + '</span>' +
          '<button type="button" class="btn-sm" id="retryRankMeBtn">다시 불러오기</button>' +
        '</div>';
      }
      const r = myRankState.rank || {
        position: null,
        totalUsers: 0,
        displayName: getCurrentUserDisplayName() || "게스트",
        totalPoints: 0,
        tier: { key: "lv1", label: "Lv1 임차인 (후순위)", progressPercent: 0, nextTier: { key: "lv2", label: "Lv2 임차인 (소액우선변제)", pointsNeeded: 1000 } },
        currentStreak: 0,
        longestStreak: 0,
        totalAnswered: 0,
        totalCorrect: 0,
        accuracyRate: 0,
        today: { answeredCount: 0, correctCount: 0, goalCount: 5, goalCompleted: false, basePoints: 0, bonusPoints: 0, commentCount: 0, commentPoints: 0 },
      };
      const tier = r.tier || { key: "lv1", label: "Lv1 임차인 (후순위)", progressPercent: 0, nextTier: null };
      const tierKey = String(tier.key || "lv1").toLowerCase();
      const lv = getTierLevelNumber(tierKey);
      const visual = getTierVisual(tierKey);
      const pct = Math.max(0, Math.min(100, Number(tier.progressPercent || 0)));
      const posLabel = (r.position !== null && r.position !== undefined)
        ? (r.position + "위" + (r.totalUsers ? " / " + r.totalUsers + "명" : ""))
        : "순위 집계 전 (첫 풀이 후 반영)";
      const nextCaption = tier.nextTier
        ? ('다음: ' + esc(getTierDisplayLabel(tier.nextTier)) + ' · ' + formatPointsNum(tier.nextTier.pointsNeeded) + 'P 남음')
        : "최고 티어 달성 🎉";

      const today = r.today || {};
      const goalCount = Math.max(1, Number(today.goalCount || myRankState.rules.dailyGoalCount || 5));
      const answeredToday = Number(today.answeredCount || 0);
      const todayPct = Math.max(0, Math.min(100, Math.round((answeredToday / goalCount) * 100)));
      const goalBadge = today.goalCompleted
        ? '<span style="color:var(--ok-text); font-size:0.75rem; font-weight:700;">달성 완료 ✓</span>'
        : ('<span style="color:var(--muted); font-size:0.75rem; font-weight:600;">' + answeredToday + ' / ' + goalCount + '문항</span>');
      const maxCommentCnt = Number(myRankState.rules.maxDailyCommentRewardCount || 5);
      const todayCommentCnt = Number(today.commentCount || 0);
      const todayCommentPts = Number(today.commentPoints || 0);

      return (
        '<div class="rank-hero-card" style="border-color:' + visual.color + ';">' +
          '<div class="rank-hero-top">' +
            '<div style="flex-shrink:0; display:flex; align-items:center;">' + renderTierEmblemSvg(tierKey, 52) + '</div>' +
            '<div class="rank-hero-info">' +
              '<div class="rank-hero-tier-row">' +
                '<span class="rank-level-tag">Lv.' + lv + '</span>' +
                '<span class="rank-hero-title">' + esc(getTierNameOnly(tier)) + '</span>' +
              '</div>' +
              '<div class="rank-hero-sub">' + esc(posLabel) + '</div>' +
            '</div>' +
            '<div class="rank-hero-pts">' + formatPointsNum(r.totalPoints || 0) + 'P</div>' +
          '</div>' +
          '<div>' +
            '<div class="rank-progress-track" style="height:8px; margin-top:0;">' +
              '<div class="rank-progress-fill" style="width:' + pct + '%; background:' + visual.color + ';"></div>' +
            '</div>' +
            '<div class="rank-progress-caption">' +
              '<span>진행률 ' + pct + '%</span>' +
              '<span>' + nextCaption + '</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="rank-stat-grid">' +
          '<div class="rank-stat-tile"><div class="rank-stat-label">연속 학습</div><div class="rank-stat-value">' + Number(r.currentStreak || 0) + '일</div></div>' +
          '<div class="rank-stat-tile"><div class="rank-stat-label">최장 연속</div><div class="rank-stat-value">' + Number(r.longestStreak || 0) + '일</div></div>' +
          '<div class="rank-stat-tile"><div class="rank-stat-label">정답률</div><div class="rank-stat-value">' + Number(r.accuracyRate || 0) + '%</div></div>' +
          '<div class="rank-stat-tile"><div class="rank-stat-label">총 풀이</div><div class="rank-stat-value">' + Number(r.totalAnswered || 0) + '문항</div></div>' +
        '</div>' +
        '<div class="rank-today-card">' +
          '<div class="rank-today-head"><span>오늘의 ' + goalCount + '문제</span>' + goalBadge + '</div>' +
          '<div class="rank-progress-track" style="height:7px;">' +
            '<div class="rank-progress-fill" style="width:' + todayPct + '%; background:' + (today.goalCompleted ? 'var(--ok-text)' : 'var(--primary)') + ';"></div>' +
          '</div>' +
          '<div class="rank-today-chips">' +
            '<span class="rank-today-chip">기본 +' + formatPointsNum(today.basePoints || 0) + 'P</span>' +
            '<span class="rank-today-chip">보너스 +' + formatPointsNum(today.bonusPoints || 0) + 'P</span>' +
            '<span class="rank-today-chip">의견 +' + formatPointsNum(todayCommentPts) + 'P (' + todayCommentCnt + '/' + maxCommentCnt + ')</span>' +
          '</div>' +
        '</div>' +
        ((currentRankDifficulty && currentRankDifficulty.applied && currentRankDifficulty.actualMix)
          ? ('<div class="rank-today-card" style="padding:10px 12px;">' +
              '<div class="rank-today-head"><span>현재 난이도 배분</span><span class="rank-diff-mix">하 ' + Number(currentRankDifficulty.actualMix.easy || 0) + ' · 중 ' + Number(currentRankDifficulty.actualMix.medium || 0) + ' · 상 ' + Number(currentRankDifficulty.actualMix.hard || 0) + '</span></div>' +
              '<div class="sub-note" style="margin-top:4px; font-size:0.75rem;">' + esc(currentRankDifficulty.description || "") + '</div>' +
            '</div>')
          : '')
      );
    }

    function renderLeaderboardRow(item, myUserKey) {
      const tier = item.tier || { key: "lv1", label: "Lv1 임차인 (후순위)" };
      const tierKey = String(tier.key || "lv1").toLowerCase();
      const lv = getTierLevelNumber(tierKey);
      const pos = Number(item.position || 0);
      const posCls = pos === 1 ? "top-1" : (pos === 2 ? "top-2" : (pos === 3 ? "top-3" : ""));
      const isMe = Boolean(myUserKey && item.userKey && String(item.userKey) === String(myUserKey));
      const currentSub = getCurrentUserSub();
      const canResetUser = isAdminUser() && item.userKey && String(item.userKey) !== String(currentSub);
      const resetButton = canResetUser
        ? ('<button type="button" class="rank-lb-reset" data-reset-user-key="' + esc(item.userKey) + '">활동 초기화</button>')
        : "";
      return (
        '<div class="rank-lb-row' + (isMe ? ' is-me' : '') + '">' +
          '<span class="rank-lb-pos ' + posCls + '">' + (pos || "-") + '</span>' +
          '<span style="flex-shrink:0; display:flex; align-items:center;">' + renderTierEmblemSvg(tierKey, 24) + '</span>' +
          '<div class="rank-lb-main">' +
            '<div class="rank-lb-name">' + esc(item.displayName || "학습자") + (isMe ? ' <span class="rank-level-tag" style="margin-left:4px; vertical-align:middle;">나</span>' : '') + '</div>' +
            '<div class="rank-lb-sub">Lv.' + lv + ' ' + esc(getTierNameOnly(tier)) + ' · 연속 ' + Number(item.currentStreak || 0) + '일 · 정답률 ' + Number(item.accuracyRate || 0) + '%</div>' +
          '</div>' +
          '<span class="rank-lb-pts">' + formatPointsNum(item.totalPoints || 0) + 'P</span>' +
          resetButton +
        '</div>'
      );
    }

    function renderRankTabLeaderboard() {
      if (leaderboardState.loading && !leaderboardState.loaded) {
        return '<div class="stats-empty" style="padding:28px 14px;">랭킹 보드를 불러오는 중...</div>';
      }
      if (leaderboardState.error) {
        return '<div class="stats-empty" style="padding:22px 14px; display:flex; flex-direction:column; gap:10px; align-items:center;">' +
          '<span style="color:var(--bad-text);">' + esc(leaderboardState.error) + '</span>' +
          '<button type="button" class="btn-sm" id="retryLeaderboardBtn">다시 불러오기</button>' +
        '</div>';
      }
      if (!Array.isArray(leaderboardState.items) || leaderboardState.items.length === 0) {
        return '<div class="stats-empty" style="padding:28px 14px;">아직 등록된 랭킹 기록이 없습니다.<br/>문제를 채점해 첫 기록을 남겨 보세요.</div>';
      }
      const myKey = getCurrentUserSub() || getOrCreateUserKey();
      const rowsHtml = leaderboardState.items.map(function (item) {
        return renderLeaderboardRow(item, myKey);
      }).join("");
      const inTop = leaderboardState.items.some(function (it) { return it.userKey && String(it.userKey) === String(myKey); });
      const pinnedMeHtml = (!inTop && leaderboardState.myRank)
        ? ('<div style="margin-top:4px; padding-top:8px; border-top:1px dashed var(--border);">' +
            '<div style="font-size:0.72rem; color:var(--muted); margin-bottom:6px; font-weight:600;">내 순위</div>' +
            renderLeaderboardRow(leaderboardState.myRank, myKey) +
          '</div>')
        : "";
      return rowsHtml + pinnedMeHtml;
    }

    function renderRankTabTiers() {
      const tiers = Array.isArray(myRankState.tiers) && myRankState.tiers.length > 0 ? myRankState.tiers : DEFAULT_RANK_TIERS;
      const rules = myRankState.rules || DEFAULT_RANK_RULES;
      const currentKey = myRankState.rank && myRankState.rank.tier ? String(myRankState.rank.tier.key).toLowerCase() : "lv1";

      const ladderHtml = tiers.map(function (t, idx) {
        const isCurrent = String(t.key).toLowerCase() === currentKey;
        const rangeText = t.maxPoints !== null && t.maxPoints !== undefined
          ? (formatPointsNum(t.minPoints) + " ~ " + formatPointsNum(t.maxPoints) + "P")
          : (formatPointsNum(t.minPoints) + "+ P");
        return (
          '<div class="rank-tier-row' + (isCurrent ? ' is-current' : '') + '">' +
            '<span style="flex-shrink:0; display:flex; align-items:center;">' + renderTierEmblemSvg(t.key, 26) + '</span>' +
            '<span class="rank-level-tag">Lv.' + getTierLevelNumber(t.key) + '</span>' +
            '<span class="rank-tier-name">' + esc(getTierNameOnly(t)) + (isCurrent ? ' <span style="font-size:0.7rem; color:var(--primary); font-weight:700;">(현재)</span>' : '') + '</span>' +
            '<span class="rank-tier-range">' + rangeText + '</span>' +
          '</div>'
        );
      }).join("");

      const rulesHtml =
        '<div class="rank-rules-box">' +
          '<div style="font-size:0.8rem; font-weight:700; color:var(--text-strong); margin-bottom:2px;">점수 적립 규칙</div>' +
          '<div class="rank-rule-item"><span>문제 정답</span><span class="rank-rule-pts">+' + Number(rules.correctPoints || 20) + 'P</span></div>' +
          '<div class="rank-rule-item"><span>문제 오답 (참여)</span><span class="rank-rule-pts">+' + Number(rules.wrongPoints || 5) + 'P</span></div>' +
          '<div class="rank-rule-item"><span>일일 ' + Number(rules.dailyGoalCount || 5) + '문제 완료 보너스</span><span class="rank-rule-pts">+' + Number(rules.dailyGoalBonus || 30) + 'P</span></div>' +
          '<div class="rank-rule-item"><span>연속 학습 보너스 (하루당)</span><span class="rank-rule-pts">+' + Number(rules.streakBonusPerDay || 10) + 'P (최대 +' + Number(rules.maxStreakBonus || 100) + 'P)</span></div>' +
          '<div class="rank-rule-item"><span>의견·답글 작성 (일 ' + Number(rules.maxDailyCommentRewardCount || 5) + '회)</span><span class="rank-rule-pts">+' + Number(rules.commentPoints || 10) + 'P</span></div>' +
        '</div>';

      return ladderHtml + rulesHtml;
    }

    function renderRankModalBody() {
      if (!rankModalBody) return;
      if (rankModalSubtitle) {
        if (activeRankTab === "leaderboard") {
          rankModalSubtitle.textContent = leaderboardState.totalUsers > 0 ? ("총 " + leaderboardState.totalUsers + "명") : "";
        } else if (myRankState.rank && myRankState.rank.tier) {
          rankModalSubtitle.textContent = getTierDisplayLabel(myRankState.rank.tier);
        } else {
          rankModalSubtitle.textContent = "";
        }
      }
      if (activeRankTab === "leaderboard") {
        rankModalBody.innerHTML = renderRankTabLeaderboard();
        const retryBtn = document.getElementById("retryLeaderboardBtn");
        if (retryBtn) retryBtn.addEventListener("click", function () { fetchRankLeaderboard(true); });
        rankModalBody.querySelectorAll("[data-reset-user-key]").forEach(function (button) {
          button.addEventListener("click", function () {
            void resetRankUserActivity(button.getAttribute("data-reset-user-key"));
          });
        });
      } else if (activeRankTab === "tiers") {
        rankModalBody.innerHTML = renderRankTabTiers();
      } else {
        rankModalBody.innerHTML = renderRankTabMe();
        const retryBtn = document.getElementById("retryRankMeBtn");
        if (retryBtn) retryBtn.addEventListener("click", function () { fetchMyRank(true); });
      }
    }

    async function resetRankUserActivity(targetUserKey) {
      if (!isAdminUser()) {
        window.alert("관리자만 사용자 활동을 초기화할 수 있습니다.");
        return;
      }
      if (!targetUserKey || targetUserKey === getCurrentUserSub()) return;
      if (!window.confirm("이 사용자의 모든 활동을 회원가입 직후 상태로 초기화할까요?")) return;
      if (!authSession || !authSession.access_token) {
        window.alert("관리자 로그인이 필요합니다.");
        return;
      }

      const button = rankModalBody && rankModalBody.querySelector('[data-reset-user-key="' + CSS.escape(targetUserKey) + '"]');
      if (button) {
        button.disabled = true;
        button.textContent = "초기화 중...";
      }

      try {
        const res = await fetch(USER_RESET_ACTIVITY_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + authSession.access_token
          },
          body: JSON.stringify({ userKey: targetUserKey })
        });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || !data.ok) {
          throw new Error(data.error || data.message || "사용자 활동 초기화에 실패했습니다.");
        }

        window.alert(data.message || "사용자 활동이 초기화되었습니다.");
        await fetchRankLeaderboard(true);
      } catch (err) {
        window.alert(err && err.message ? err.message : "사용자 활동 초기화에 실패했습니다.");
        if (button) {
          button.disabled = false;
          button.textContent = "활동 초기화";
        }
      }
    }

    async function fetchRankTiers() {
      try {
        const res = await fetch(RANK_TIERS_URL, { method: "GET", cache: "no-store" });
        const data = await res.json().catch(function () { return {}; });
        if (!res.ok || data.ok === false) return;
        if (Array.isArray(data.tiers) && data.tiers.length > 0) myRankState.tiers = data.tiers;
        if (data.rules && typeof data.rules === "object") myRankState.rules = data.rules;
        if (rankModal && rankModal.classList.contains("open") && activeRankTab === "tiers") {
          renderRankModalBody();
        }
      } catch (err) {
        console.warn("티어 기준표 조회 실패:", err);
      }
    }

    function setActiveRankTab(tab) {
      activeRankTab = tab || "me";
      document.querySelectorAll("[data-rank-tab]").forEach(function (btn) {
        const isActive = btn.getAttribute("data-rank-tab") === activeRankTab;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-selected", String(isActive));
      });
      renderRankModalBody();
      if (activeRankTab === "leaderboard") {
        fetchRankLeaderboard(false);
      } else if (activeRankTab === "tiers" && !myRankState.loaded) {
        fetchRankTiers();
      } else if (activeRankTab === "me" && !myRankState.loaded) {
        fetchMyRank(false);
      }
    }

    function openRankModal(initialTab) {
      if (!rankModal) return;
      setActiveRankTab(initialTab || "me");
      rankModal.classList.add("open");
      fetchMyRank(true);
      if (activeRankTab === "leaderboard") {
        fetchRankLeaderboard(true);
      }
    }

    function closeRankModal() {
      if (!rankModal) return;
      rankModal.classList.remove("open");
    }

    if (headerRankBtn) {
      headerRankBtn.addEventListener("click", function () { openRankModal("me"); });
    }
    if (menuRankCard) {
      menuRankCard.addEventListener("click", function () {
        if (menuModal) menuModal.classList.remove("open");
        openRankModal("me");
      });
    }
    if (closeRankModalBtn) {
      closeRankModalBtn.addEventListener("click", closeRankModal);
    }
    if (rankModal) {
      rankModal.addEventListener("click", function (e) {
        if (e.target === rankModal) closeRankModal();
      });
    }
    document.querySelectorAll("[data-rank-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setActiveRankTab(btn.getAttribute("data-rank-tab"));
      });
    });

    (async function initApp() {
      renderRankSummaryChips();
      restoreAuthSession();
      updateAuthUI();
      renderWrong();
      await handleAuthHashOnLoad();
      startAuthRefreshTimer();
      await syncUserProfileFromBackend();
      if (typeof syncStudyAutoScheduler === "function") syncStudyAutoScheduler();
      fetchMyRank(true);
      loadBank();
    })();
