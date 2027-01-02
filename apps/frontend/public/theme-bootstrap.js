// Anti-flash theme bootstrap, loaded as an external file because the
// CSP script-src 'self' directive disallows inline scripts.
(function () {
  var palettes = ['jade', 'sepia', 'forest', 'midnight'];
  var palette = 'jade';
  try {
    var savedPalette = localStorage.getItem('palette');
    if (savedPalette && palettes.indexOf(savedPalette) >= 0) palette = savedPalette;
    else if (savedPalette !== null) localStorage.removeItem('palette');
  } catch (e) {}
  document.documentElement.setAttribute('data-palette', palette);
  try {
    var stored = localStorage.getItem('theme');
    // 未设置过（首次访问）跟随系统：系统是深色就用站点自己的深色主题，
    // 避免手机浏览器把亮色页面「自动深色」成浅底浅字。
    var dark =
      stored === 'dark' ||
      ((stored === 'system' || stored === null) &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) {}
})();

// The loading screen shows the site's name before the app starts, so the language has to be known this early too.
// Same order as readInitialLang in src/lib/i18n.ts: the address, then the saved choice, then the browser.
(function () {
  var known = function (value) { return /^en(-US|-GB)?$/.test(value || '') ? 'en' : /^zh(-CN|-Hans)?$/.test(value || '') ? 'zh' : null; };
  var saved = null;
  try { saved = localStorage.getItem('rubbish.lang'); } catch (e) {}
  var asked = /[?&]lang=([\w-]+)/.exec(location.search);
  var lang = known(asked && asked[1]) || known(saved);
  if (!lang) {
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
    lang = list.some(function (value) { return value.toLowerCase().indexOf('en') === 0; }) ? 'en' : 'zh';
  }
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
})();

// Loading the entry module can fail before React or the lazy-chunk guard exists.
// Only retry a failed same-origin entry. Slow pages merely offer a manual retry.
(function () {
  var href = location.href;
  var timer;
  var leaving = false;
  function opening() {
    var root = document.getElementById('root');
    return !leaving && location.href === href && root && !root.hasChildNodes();
  }
  function reveal() {
    if (!opening()) return;
    var splash = document.getElementById('boot-splash');
    if (splash && splash.hasAttribute('aria-hidden')) splash.remove();
  }
  // The public document still accepts links and searches without the app.
  // Remember interactions even if focus moves away before the retry fires.
  var engaged = false;
  function watchOpening(splash) {
    if (!splash) return;
    function markUsed() { engaged = true; }
    ['focusin', 'pointerdown', 'click', 'input', 'submit'].forEach(function (type) {
      splash.addEventListener(type, markUsed, { once: true });
    });
    // Keep an unfinished IME composition intact across the React handoff.
    var query = splash.querySelector('#boot-q');
    if (!query) return;
    var finish = function () { query.removeAttribute('data-composing'); };
    query.addEventListener('compositionstart', function () { query.setAttribute('data-composing', ''); });
    query.addEventListener('input', function (event) {
      if (event.isComposing) query.setAttribute('data-composing', '');
    });
    query.addEventListener('compositionend', finish);
    query.addEventListener('blur', finish);
  }
  watchOpening(document.querySelector('#boot-splash[data-home], #boot-splash[data-inquiry]'));
  function onEntryError(event) {
    var entry = event.target;
    if (!entry || entry.tagName !== 'SCRIPT' || entry.type !== 'module' || !entry.src ||
        new URL(entry.src).origin !== location.origin || !opening()) return;
    window.removeEventListener('error', onEntryError, true);
    var splash = document.getElementById('boot-splash');
    var status = document.getElementById('initial-opening');
    var controls = splash && splash.querySelector('.boot-status');
    if (controls) {
      // Keep the working document and reuse the translated error from the generic opening.
      splash.setAttribute('data-failed', '');
      var error = status && status.querySelector('.opening-error');
      if (error) {
        controls.setAttribute('aria-live', 'polite');
        controls.prepend(error);
      }
    } else {
      if (splash) splash.remove();
      if (status) status.setAttribute('data-failed', '');
    }
    timer = window.setTimeout(function () {
      if (!opening() || engaged || (controls && splash.contains(document.activeElement))) return;
      var query = document.getElementById('boot-q');
      if (query && query.value !== query.defaultValue) return;
      try {
        // Share the lazy-chunk guard's budget. No storage means no automatic reload.
        var key = 'rubbish-preload-guard';
        var previous = JSON.parse(sessionStorage.getItem(key) || 'null');
        var now = Date.now();
        if (previous && now - previous.t <= 60000 && previous.n >= 1) return;
        sessionStorage.setItem(key, JSON.stringify({ t: now, n: 1 }));
      } catch (e) { return; }
      location.reload();
    }, 850);
  }
  window.addEventListener('error', onEntryError, true);
  window.addEventListener('pagehide', function () {
    leaving = true;
    window.clearTimeout(timer);
    window.removeEventListener('error', onEntryError, true);
  }, { once: true });
  window.addEventListener('DOMContentLoaded', function () {
    window.removeEventListener('error', onEntryError, true);
    var retry = document.getElementById('opening-retry');
    if (retry) retry.onclick = function (event) {
      event.preventDefault();
      location.reload();
    };
  }, { once: true });
  window.setTimeout(reveal, 12000);
})();
