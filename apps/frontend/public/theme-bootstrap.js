// Anti-flash theme bootstrap, loaded as an external file because the
// CSP script-src 'self' directive disallows inline scripts.
(function () {
  document.documentElement.setAttribute('data-palette', 'jade');
  try {
    var stored = localStorage.getItem('theme');
    // 未设置过（首次访问）跟随系统：系统是深色就用站点自己的深色主题，
    // 避免手机浏览器把亮色页面「自动深色」成浅底浅字。
    var dark =
      stored === 'dark' ||
      ((stored === 'system' || stored === null) &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
    // 全站只有一套品牌配色；旧的本地配色值一律归一到紫。
    try { localStorage.removeItem('palette'); } catch (e) {}
  } catch (e) {}
})();
