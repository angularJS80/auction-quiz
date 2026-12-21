(function (global) {
  "use strict";

  var API_BASE = "https://auction-quiz-api.unbone80.workers.dev";

  function getUrl(path) {
    if (/^https?:\/\//i.test(path)) return path;
    return API_BASE + (path.startsWith("/") ? path : "/" + path);
  }

  async function request(path, options) {
    var response = await fetch(getUrl(path), options);
    var data = await response.json().catch(function () { return {}; });

    if (!response.ok || data.ok === false) {
      var error = new Error(data.error || data.message || ("HTTP " + response.status));
      error.status = response.status;
      throw error;
    }

    return data;
  }

  global.AuctionApi = {
    baseUrl: API_BASE,
    url: getUrl,
    request: request
  };
})(window);
