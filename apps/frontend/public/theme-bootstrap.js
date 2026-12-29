// Anti-flash theme bootstrap, loaded as an external file because the
// CSP script-src 'self' directive disallows inline scripts.
(function () {
  var palettes = ['jade', 'sepia', 'forest', 'midnight'];
  var palette = 'jade';
  try {
    var savedPalette = localStorage.getItem('palette');
    if (savedPalette && palettes.indexOf(savedPalette) >= 0) palette = savedPalette;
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
