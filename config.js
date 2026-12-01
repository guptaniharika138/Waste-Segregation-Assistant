// Shared WasteWise settings. Loaded before script.js and dashboard.js.
//
// HOW THE PARTS FIT TOGETHER
//   * The Node.js backend (backend/server.js) owns the database and the API.
//     It must be running:   npm start      -> http://localhost:3000
//   * The website can be opened in two ways:
//       1. http://localhost:3000        (served by the backend itself; same address as the API)
//       2. VS Code Live Server (http://127.0.0.1:5500 or http://localhost:5500).
//          Live Server only serves HTML/CSS/JS. The pages then call the backend
//          at LOCAL_API_BASE below, so the backend still has to be running.
//
// SETTINGS YOU MAY CHANGE
//   BACKEND_PORT          port used by `npm start` (3000 by default)
//   PRODUCTION_API_BASE   when the site is deployed on a real domain, put the API
//                         address here, e.g. "https://api.my-wastewise.example".
//                         Leave "" if the API is on the same domain as the pages.
(function () {
  "use strict";

  var BACKEND_PORT = 3000;
  var LOCAL_API_BASE = "http://localhost:" + BACKEND_PORT;
  var PRODUCTION_API_BASE = "";

  var host = location.hostname;
  var isLocal =
    location.protocol === "file:" ||
    host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  var servedByBackend = isLocal && String(location.port) === String(BACKEND_PORT);

  // An inline script may set window.WASTEWISE_API_BASE before this file (handy for tests).
  var base;
  if (typeof window.WASTEWISE_API_BASE === "string") {
    base = window.WASTEWISE_API_BASE;
  } else if (isLocal) {
    base = servedByBackend ? "" : LOCAL_API_BASE;   // "" = same origin
  } else {
    base = PRODUCTION_API_BASE;
  }

  window.WASTEWISE_API_BASE = base;
  window.WASTEWISE_BACKEND_URL = base || (isLocal ? LOCAL_API_BASE : location.origin);
  window.wwApiUrl = function (path) { return window.WASTEWISE_API_BASE + path; };

  // -------------------------------------------------------------------------
  // "Backend is not running" banner (only on pages that need the API:
  // <body data-needs-backend>). Retries by itself every few seconds.
  // -------------------------------------------------------------------------
  var banner = null;
  var timer = null;

  function injectStyle() {
    if (document.getElementById("wwBackendStyle")) return;
    var style = document.createElement("style");
    style.id = "wwBackendStyle";
    style.textContent =
      "#wwBackendBanner{display:flex;gap:14px;align-items:flex-start;max-width:880px;margin:14px auto 0;padding:14px 18px;" +
      "background:linear-gradient(100deg,#FF2D9522,#007BA722);border:1px solid #FF2D95AA;border-radius:16px;color:#E6EBF2;" +
      "font:15px/1.6 Outfit,Arial,sans-serif;box-shadow:0 10px 30px #00000066;width:calc(100% - 28px)}" +
      "#wwBackendBanner strong{display:block;color:#fff;font-size:16px;margin-bottom:2px}" +
      "#wwBackendBanner code{padding:2px 8px;color:#fff;background:#0A0A0A;border:1px solid #007BA7;border-radius:8px;font-family:Consolas,monospace}" +
      "#wwBackendBanner ol{margin:6px 0 8px;padding-left:20px}" +
      "#wwBackendBanner small{color:#A9B6C7}" +
      "#wwBackendBanner button{flex:none;margin-left:auto;padding:9px 18px;color:#fff;background:#007BA7;border:0;border-radius:99px;" +
      "font:700 14px Outfit,Arial,sans-serif;cursor:pointer}" +
      "#wwBackendBanner button:hover{background:#FF2D95}" +
      "@media(max-width:640px){#wwBackendBanner{flex-direction:column}#wwBackendBanner button{margin-left:0;width:100%}}";
    document.head.appendChild(style);
  }

  function showBanner() {
    if (banner) return;
    injectStyle();
    banner = document.createElement("div");
    banner.id = "wwBackendBanner";
    banner.setAttribute("role", "alert");
    banner.innerHTML =
      "<div><strong>⚠️ WasteWise backend is not running</strong>" +
      "Without it predictions cannot be saved and the dashboard cannot load. " +
      "Live Server only shows the pages; the Node.js backend must run separately:" +
      "<ol><li>In VS Code open the terminal (Ctrl + `).</li>" +
      "<li>Run <code>npm start</code> in the project folder.</li>" +
      "<li>Wait for <code>WasteWise running at http://localhost:" + BACKEND_PORT + "</code>, then this message disappears.</li></ol>" +
      "<small>Checking " + window.wwApiUrl("/api/health") + " (this page: " + location.origin + ")</small></div>" +
      "<button type=\"button\">Retry now</button>";
    banner.querySelector("button").addEventListener("click", check);
    var nav = document.querySelector("nav.navbar");
    if (nav && nav.parentNode) nav.parentNode.insertBefore(banner, nav.nextSibling);
    else document.body.insertBefore(banner, document.body.firstChild);
  }

  function hideBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  // Resolves true when OUR backend answers. Never throws.
  function check() {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timeout = setTimeout(function () { if (controller) controller.abort(); }, 4000);
    return fetch(window.wwApiUrl("/api/health") + "?_=" + Date.now(), {
      cache: "no-store", signal: controller ? controller.signal : undefined
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) { return !!(data && data.status === "ok"); })
      .catch(function () { return false; })
      .then(function (up) {
        clearTimeout(timeout);
        if (up) {
          var wasDown = !!banner;
          hideBanner();
          if (timer) { clearInterval(timer); timer = null; }
          if (wasDown) window.dispatchEvent(new Event("wastewise:backend-up"));
        } else {
          showBanner();
          if (!timer) timer = setInterval(check, 5000);
        }
        return up;
      });
  }
  window.wwCheckBackend = check;

  document.addEventListener("DOMContentLoaded", function () {
    if (document.body && document.body.hasAttribute("data-needs-backend")) check();
  });
})();
