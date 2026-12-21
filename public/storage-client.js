(function (global) {
  "use strict";

  var keys = {
    quizDiff: "auction_365_quiz_diff_mode_v1",
    activeDay: "auction_quiz_active_day_v1",
    theme: "auction_365_theme_v1",
    wrong: "auction_365_wrong_daily5_v1",
    answers: "auction_365_ans_daily5_v1",
    submitted: "auction_365_submitted_daily5_v1",
    graded: "auction_365_graded_daily5_v1",
    userKey: "auction_quiz_user_key_v1",
    authSession: "auction_quiz_auth_session_v1",
    authRemember: "auction_quiz_auth_remember_v1",
    authOAuthPending: "auction_quiz_auth_oauth_remember_pending_v1"
  };

  function readJson(storage, key, fallback) {
    try {
      var value = storage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(storage, key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function rawGet(storage, key) {
    try {
      return storage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function rawSet(storage, key, value) {
    try {
      storage.setItem(key, String(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function remove(storage, key) {
    try {
      storage.removeItem(key);
    } catch (e) {}
  }

  global.AuctionStorage = {
    keys: keys,
    local: localStorage,
    session: sessionStorage,
    readJson: readJson,
    writeJson: writeJson,
    rawGet: rawGet,
    rawSet: rawSet,
    remove: remove
  };
})(window);
