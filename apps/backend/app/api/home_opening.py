"""Public navigation that remains usable before the app has downloaded."""

from __future__ import annotations

from html import escape

from app.api.public_opening import Opening, PublicLink
from app.core.site_name import NAME_EN, NAME_ZH

# These are static destinations, never a source of article data or account state.
# The slug also selects the corresponding ring image and the route chunk hint.
_SECTIONS = (
    ("advances", "科学前沿", "Advances", "#7fb6f2"),
    ("perspectives", "未来展望", "Perspectives", "#efb95a"),
    ("open", "开放平台", "Open", "#76cf9c"),
    ("rubbish", "荒诞科学", "Rubbish", "#f39a72"),
    ("inquiry", "质疑交锋", "Inquiry", "#c3d0de"),
    ("ai-lab", "AI 实验室", "AI Lab", "#a995f2"),
)
FRONT_STILLS = {"": "home", **{slug: slug.replace("-", "") for slug, *_ in _SECTIONS}}

_STYLE = """<style>
#boot-splash{position:fixed;inset:0;z-index:88;overflow:auto;background:var(--paper);color:white;
 font:16px/1.4 system-ui,"PingFang SC",sans-serif}
#boot-splash *{box-sizing:border-box}
#boot-splash a{color:inherit;text-decoration:none;display:flex;align-items:center;min-height:44px}
#boot-splash a:is(:hover,:focus-visible){text-decoration:underline;text-underline-offset:5px;color:#e6c586}
#boot-splash .boot-in{max-width:1304px;margin:auto;padding:0 32px}
#boot-splash .boot-top{display:flex;gap:24px;align-items:center;min-height:64px;
 border-bottom:1px solid #ffffff36;font-size:15px}
#boot-splash .boot-top b{font:700 22px Georgia,serif;letter-spacing:.08em;margin-right:auto}
#boot-splash .boot-head{display:grid;grid-template-columns:1fr 1fr;align-items:center;
 min-height:clamp(356px,57svh - 92px,588px)}
#boot-splash .boot-title{margin:0;font:700 clamp(52px,9vw,132px)/1.14 "Songti SC","SimSun",serif;
 letter-spacing:.06em}
#boot-splash .boot-title[lang=en]{font:700 clamp(34px,5.6vw,82px)/1.03 Georgia,serif;
 letter-spacing:-.035em}
#boot-splash .boot-other{color:#e6c586;font:500 clamp(19px,2.6vw,36px)/1.35 Georgia,"SimSun",serif;
 display:block;margin-top:14px}
#boot-splash .boot-orbit{position:relative;justify-self:center;width:min(40vw,clamp(356px,57svh - 92px,588px));aspect-ratio:1}
#boot-splash .boot-orbit::before,#boot-splash .boot-orbit::after{content:"";position:absolute;
 inset:7% 25%;border:1px solid #e6c58652;border-radius:50%;transform:rotate(55deg)}
#boot-splash .boot-orbit::after{transform:rotate(-55deg);border-color:#7fb6f252}
#boot-splash .boot-orbit i{position:absolute;z-index:1;inset:0;background:url(/sec6/ring-home.webp) center/contain no-repeat}
#boot-splash nav{display:grid;--parts:6;grid-template-columns:repeat(var(--parts),minmax(0,1fr));
 padding-top:17px;background:linear-gradient(90deg,#ddd 1.5px,transparent 1.5px) 0 0/calc(100% / var(--parts)) 14px repeat-x,
 linear-gradient(90deg,#888 1px,transparent 1px) 0 0/calc(100% / var(--parts) / 15) 6px repeat-x}
#boot-splash nav a{min-height:60px;gap:10px;font:700 clamp(16px,1.5vw,20px)/1.3 Georgia,"Songti SC",serif}
#boot-splash nav a::before{content:"";display:block;width:19px;height:19px;flex:none;border:1px solid var(--ring);
 border-radius:50%;background:linear-gradient(-45deg,transparent 47%,var(--ring) 49% 51%,transparent 53%)}
#boot-splash{--ink:#131720;--muted:#475568;--rule:#20263830;--paper:#fff}
#boot-splash[data-inquiry]{--paper:#f3f4f6}
html.dark #boot-splash{--ink:#fafafa;--muted:#b6c2cd;--rule:#ffffff36;--paper:#101318}
@media(prefers-color-scheme:dark){
 html:not([data-palette]) #boot-splash{--ink:#fafafa;--muted:#b6c2cd;--rule:#ffffff36;--paper:#101318}
}
#boot-splash .boot-feed{color:var(--ink);background:var(--paper)}
#boot-splash .boot-feed a:is(:hover,:focus-visible){color:inherit}
#boot-splash .boot-band{background:black}
#boot-splash [data-open-link]{border-bottom:1px solid var(--rule);gap:clamp(10px,2vw,26px);
 min-height:72px;padding:12px 0}
#boot-splash [data-open-link] small{min-width:4em;font-size:14px;color:var(--muted)}
#boot-splash [data-open-link] strong{flex:1;overflow-wrap:anywhere;text-wrap:balance;
 font:700 clamp(17px,1.65vw,24px)/1.45 Georgia,"Songti SC",serif;
 display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#boot-splash .boot-status{display:flex;gap:20px;align-items:center;margin-top:22px;
 padding:14px 0;color:var(--muted);font-size:14px}
#boot-splash .boot-status a{visibility:hidden;animation:offer-retry 0s 12s forwards;
 color:var(--ink);text-decoration:underline;text-underline-offset:4px}
#boot-splash[data-failed] .boot-status a{visibility:visible;animation:none}
#boot-splash[data-failed] .boot-status [role=status]{display:none}
html:lang(en) #boot-splash [lang^=zh],html:not(:lang(en)) #boot-splash [lang=en],
#boot-splash:is([data-home],[data-inquiry])~#initial-opening,#boot-splash:is([data-home],[data-inquiry])~#root .page-opening-route{display:none}
@media(min-width:768px) and (max-width:1023px){
 #boot-splash nav a{font-size:15px;flex-direction:column;justify-content:start}
 #boot-splash .boot-head{min-height:clamp(320px,57svh - 132px,548px)}
}
@media(max-width:767px){
 #boot-splash .boot-in{padding:0 16px}
 #boot-splash .boot-top{min-height:57px;gap:18px;font-size:14px}
 #boot-splash .boot-head{--floor:370px;--links:106px;
  --height:clamp(var(--floor),100svh - 261px - (100vw - 48px) * .625,520px);
  display:flex;flex-direction:column-reverse;min-height:calc(var(--height) - var(--links));
  padding:0 0 18px;text-align:center;justify-content:space-between}
 #boot-splash .boot-orbit{width:min(56vw,calc(var(--height) - 204px));margin-bottom:-10px}
 #boot-splash .boot-title{font-size:min(15vw,68px)}
 html:lang(en) #boot-splash .boot-head{--floor:400px;--links:121px}
 html:lang(en) #boot-splash .boot-orbit{width:min(54vw,calc(var(--height) - 240px))}
 #boot-splash .boot-title[lang=en]{max-width:12em;font-size:min(8.8vw,39px)}
 #boot-splash .boot-other{font-size:clamp(16px,5vw,21px);margin-top:6px}
 #boot-splash nav{--parts:3;padding-top:12px;margin:0 -16px}
 #boot-splash nav a{font-size:clamp(14px,4vw,17px);min-height:47px;gap:6px;justify-content:center}
 #boot-splash nav a::before{width:16px;height:16px}
 html:lang(en) #boot-splash nav a{flex-direction:column;min-height:54px;
  font-size:clamp(13px,3.6vw,16px);gap:4px;padding:4px 0}
 #boot-splash .boot-status{margin-top:0;padding:6px 0}
}
</style>"""


def _label(zh: str, en: str) -> str:
    return f'<span lang="zh-CN">{escape(zh)}</span><span lang="en">{escape(en)}</span>'


_INQUIRY_STYLE = """<style>
#boot-splash[data-inquiry] .boot-band{background:#1c2128}
#boot-splash[data-inquiry] nav a:not([aria-current]){color:#c1c6d0}
#boot-splash nav a[aria-current]{color:#fff;text-decoration:underline;text-underline-offset:5px}
#boot-splash .boot-query{padding:clamp(24px,3.3vw,48px) 0 26px;position:relative;isolation:isolate}
#boot-splash .boot-query::before{content:"";position:absolute;inset:0;z-index:-1;
 background:#1c2128 url(/sec6/ring-inquiry.webp) right center/min(44%,520px) auto no-repeat;
 background-blend-mode:screen}
#boot-splash h1{margin:0;font:700 clamp(40px,7vw,98px)/1.15 Georgia,"Songti SC",serif}
#boot-splash .boot-query p{max-width:56%;margin:14px 0 24px;font-size:clamp(16px,1.45vw,20px)}
#boot-splash .boot-raise{display:inline-flex;padding:0 20px;border-radius:32px;font-size:15px;
 color:#1c2128;background:white}
#boot-splash form{max-width:min(60%,640px);margin-top:24px;font-size:16px}
#boot-splash form>div{display:flex;align-items:center;gap:10px;padding:6px 6px 6px 18px;
 background:white;color:#15171b;border-radius:40px;margin-top:8px}
#boot-splash form>div:focus-within{outline:3px solid #e6c586;outline-offset:3px}
#boot-splash #boot-q{min-width:0;min-height:44px;flex:1;font:inherit;background:white;color:inherit;
 border:0;outline:0;box-shadow:none;padding:0}
#boot-splash button{font:inherit;font-weight:600;cursor:pointer;min-height:44px;
 padding:0 20px;color:white;background:#253242;border:0;border-radius:32px}
#boot-splash h2{font:700 24px/1.4 Georgia,"Songti SC",serif;margin:0;padding:24px 0 12px}
@media(max-width:767px){
 #boot-splash[data-inquiry] nav a{font-size:14px}
 #boot-splash .boot-query::before{opacity:.32;background-size:64%;background-position:130% 20%}
 #boot-splash .boot-query{padding:16px 0 22px}
 #boot-splash h1{font-size:clamp(40px,12vw,48px)}
 #boot-splash .boot-query p{max-width:none;margin:10px 0 16px}
 #boot-splash form{max-width:none;margin-top:21px}
}
</style>"""


def _navigation(current: str = "") -> str:
    links = []
    for slug, zh, en, color in _SECTIONS:
        here = ' aria-current="page"' if slug == current else ""
        links.append(f'<a href="/{slug}" style="--ring:{color}"{here}>{_label(zh, en)}</a>')
    return "<nav>" + "".join(links) + "</nav>"


def _masthead() -> str:
    return (
        '<div class="boot-top"><b><a href="/">si6</a></b>'
        f'<a href="/catalog">{_label("作品目录", "Works")}</a>'
        f'<a href="/search">{_label("搜索", "Search")}</a>'
        f'<a href="/me">{_label("我的", "Account")}</a></div>'
    )


def _status() -> str:
    return (
        '<div class="boot-status">'
        f'<span role="status">{_label("正在打开页面…", "Opening page…")}</span>'
        f'<a href="">{_label("重新加载", "Reload page")}</a></div>'
    )


def _headline(item: PublicLink, kind: str, label: str = "") -> str:
    title = _label(item.title, item.translation) if item.translation else escape(item.title)
    return (
        f'<a data-open-link="{kind}" href="{escape(item.href)}">'
        f'{label}<strong>{title}</strong><span aria-hidden="true">→</span></a>'
    )


def _features(opening: Opening | None) -> str:
    if not opening:
        return ""
    links = ""
    if opening.work:
        label = _label("最新论文", "New paper") if opening.paper else _label("新作", "Latest")
        links += _headline(opening.work, "work", f"<small>{label}</small>")
    if opening.news:
        links += _headline(opening.news, "news", f"<small>{_label('新闻', 'News')}</small>")
    return links


def inquiry_opening(opening: Opening, english: bool) -> str:
    """Native GET search works while the router and API client download."""
    heading = (
        _label("搜索结果", "Search results")
        if opening.query
        else _label("最近的质疑", "Recent concerns")
    )
    results = "".join(_headline(item, "concern") for item in opening.concerns)
    if not results:
        results = f"<p data-open-empty>{_label('这里没有相关的质疑。', 'No matching public concerns.')}</p>"
    lead = _label(
        "找到一篇已发表的论文，看懂针对它的质疑，再自己核对证据。",
        "Find a published paper, understand a concern about it, and check the evidence yourself.",
    )
    language = '<input type="hidden" name="lang" value="en">' if english else ""
    return (
        _STYLE + _INQUIRY_STYLE + '<div id="boot-splash" data-inquiry data-i18n-skip>'
        '<div class="boot-band"><div class="boot-in">'
        f'{_masthead()}{_navigation("inquiry")}<div class="boot-query">'
        f"<h1>{_label('质疑交锋', 'Inquiry')}</h1><p>{lead}</p>"
        f'<a class="boot-raise" href="/inquiry/new">{_label("提出质疑", "Raise a concern")}</a>'
        f'<form method="get" action="/inquiry" role="search">{language}'
        f'<label for="boot-q">{_label("找一篇论文", "Find a paper")}</label><div>'
        f'<input id="boot-q" name="q" type="search" value="{escape(opening.query)}" '
        'maxlength="200" autocomplete="off">'
        f'<button type="submit">{_label("查找", "Search")}</button></div></form></div>'
        '</div></div><div class="boot-in boot-feed">'
        f"<h2>{heading}</h2>{results}"
        f"{_status()}</div></div>"
    )


def home_opening(names: str, opening: Opening | None = None) -> str:
    """The links navigate normally, even if all scripts and styles are still pending."""
    return (
        _STYLE + '<div id="boot-splash" data-home data-i18n-skip>'
        '<div class="boot-band"><div class="boot-in">'
        f'{_masthead()}<div class="boot-head"><div>{names}'
        '<div class="boot-other" aria-hidden="true">'
        f"{_label(NAME_EN, NAME_ZH)}</div></div>"
        '<div class="boot-orbit" aria-hidden="true"><i></i></div></div>'
        f"{_navigation()}</div></div>"
        f'<div class="boot-in boot-feed">{_features(opening)}{_status()}</div></div>'
    )
