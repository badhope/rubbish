"""Public navigation that remains usable before the app has downloaded."""

from __future__ import annotations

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
#boot-splash{position:fixed;inset:0;z-index:88;overflow:auto;background:#000;color:white;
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
#boot-splash .boot-status{display:flex;gap:20px;align-items:center;margin-top:22px;
 padding:14px 0;border-top:1px solid #ffffff36;color:#aaa;font-size:14px}
#boot-splash .boot-status a{visibility:hidden;animation:offer-retry 0s 12s forwards;
 color:#e6c586;text-decoration:underline;text-underline-offset:4px}
html:lang(en) #boot-splash [lang^=zh],html:not(:lang(en)) #boot-splash [lang=en],
#boot-splash[data-home]~#initial-opening,#boot-splash[data-home]~#root .page-opening-route{display:none}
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
    return f'<span lang="zh-CN">{zh}</span><span lang="en">{en}</span>'


def home_opening(names: str) -> str:
    """The links navigate normally, even if all scripts and styles are still pending."""
    sections = "".join(
        f'<a href="/{slug}" style="--ring:{color}">{_label(zh, en)}</a>'
        for slug, zh, en, color in _SECTIONS
    )
    return (
        _STYLE + '<div id="boot-splash" data-home data-i18n-skip><div class="boot-in">'
        '<div class="boot-top"><b>si6</b>'
        f'<a href="/catalog">{_label("作品目录", "Works")}</a>'
        f'<a href="/search">{_label("搜索", "Search")}</a>'
        f'<a href="/me">{_label("我的", "Account")}</a></div>'
        f'<div class="boot-head"><div>{names}'
        '<div class="boot-other" aria-hidden="true">'
        f"{_label(NAME_EN, NAME_ZH)}</div></div>"
        '<div class="boot-orbit" aria-hidden="true"><i></i></div></div>'
        f"<nav>{sections}</nav>"
        '<div class="boot-status">'
        f'<span role="status">{_label("正在打开页面…", "Opening page…")}</span>'
        f'<a href="">{_label("重新加载", "Reload page")}</a></div>'
        "</div></div>"
    )
