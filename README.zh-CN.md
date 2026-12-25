<div align="center">

<img src="docs/assets/logo-horizontal.svg" alt="Rubbish" width="300" />

# Rubbish

**把没用的问题，认真写完。**

[去站里读](https://rubbish.argjiemi.cn/) · [English](README.md) · [最近改了什么](CHANGELOG.md)

[![CI](https://github.com/badhope/rubbish/actions/workflows/ci.yml/badge.svg)](https://github.com/badhope/rubbish/actions/workflows/ci.yml)
[![License: PolyForm Noncommercial](https://img.shields.io/badge/license-PolyForm--Noncommercial--1.0.0-orange.svg)](LICENSE)
[![StarBridge 星桥 · 本站帮点](https://starbridge.badhope.top/badge/3.svg)](https://starbridge.badhope.top/p/badhope/rubbish)

</div>

有些问题不值得开题，却值得写清楚：为什么隔壁收银队总是更快？冬天起床到底要克服几层阻力？如果导师是一种需要被“养”的动物，操作性条件反射够不够用？

Rubbish 是一个以学术与知识氛围为主的高质量内容社区：提问、回答、讨论、关注是主体，作品是沉淀。长篇调查、失败的实验、写到一半的小说、一本正经的胡说，都可以在这里找到位置。读者可以认真反驳，也可以只留一句“这也能写？”

名字是自嘲，不是选稿标准。

> 导师在群里转来一篇前沿推文，让学生有空看看。偏偏三个月前，学生就在组会上讲过原文。那天催他略过方法、直接讲结论的，也是导师。

—— [《人工智能时代，临床医学研究生如何在“古墓派”导师门下生存》](https://rubbish.argjiemi.cn/catalog/321)

![Rubbish 首页](docs/screenshots/home-2026.png)

*现在的首页。没有排行榜，也不替你决定下一篇该读什么。*

## 桌上最近有什么

- [《当“吃不死”成为最高标准：高校食堂外包制度的讨论》](https://rubbish.argjiemi.cn/catalog/322)  
  把“自营一定公益、外包一定黑心”拆开，放回管办分离和退出—呼吁的框架里。

- [《冬天起床为什么这么难？——一个热力学与动力学混合模型》](https://rubbish.argjiemi.cn/catalog/232)  
  用热传导、自由能和一层层阻力，解释被窝为什么像长在身上。

- [《导师为什么总转发公众号？——一次转发日志的描述性研究》](https://rubbish.argjiemi.cn/catalog/151)  
  60 天、214 条转发，统计时段、来源与主题；只描述信息怎么流动，不替导师下结论。

- [《谁杀死了〈明末〉：切片舆论下的劣币驱逐良币》](https://rubbish.argjiemi.cn/catalog/335)  
  从通关经验、传播机制和行业后果，复盘一场游戏舆论如何走到团队解散。

这些不是“选题”，是有人真的去查了资料、做了记录，然后把过程留了下来。

## 它不太像论文网站

这里也认真，但认真不用穿制服。

- **长文有版本记录。** 一篇东西可以改，改过哪几版、什么时候改的都留着，不是发完就定稿。
- **虚构要标出来。** 小说、段子、想象出来的实验可以写，但必须让读者知道自己在读什么。
- **不按影响因子、学校或头衔排队。** 一篇东西好不好，先看它有没有把话说明白。
- **登录后读全文。** 境外匿名可读公开作品与讨论；大陆及港澳台匿名先看封面与摘要，登录后读全文。想提问、回答与写作，注册并登录即可。没有为了停留时长设计的无限下拉。
- **规则放在明处。** 有审核、有举报、有审计记录；边界会写出来，不靠暗箱。

## 你可以做什么

用邮箱验证码登录后，读全文、提问、回答、关注。写长文去作品，三种主题（研究长文、荒诞写作、自由创作）共用一个发布表单，可套模板，公开后有稳定页面；短话留在讨论问答。觉得哪篇论证不对，就在文下或论坛里回，不必先站队。

站里还有一张[工具库](https://rubbish.argjiemi.cn/toolbox)，现在 197 条：89 条合法免费资源，加上查文献、写作工具、数据、课程和三个官方客户端。每条都写了代价或门槛。

如果你想把它搬到自己服务器上：它是一个 FastAPI 服务、一个 React 前端和一份 PostgreSQL，Docker Compose 与 Caddy 都在仓库里，一台小机器就能跑。步骤见 [DEPLOY.zh-CN.md](DEPLOY.zh-CN.md)。

仓库里还有一些给写作者和编辑用的工具：MCP 客户端、导出、互评与版本记录。它们不改变上面的规则，只是让长文更容易被认真对待。

## 关于这个项目

这是一个个人项目。不接广告，不做付费墙，也不打算长成内容平台。服务器是一台小机器，代码托管在 GitHub、Gitee、GitCode；当前发布主线在 Gitee，GitHub 镜像可能晚一版。如果哪里坏了，我会去修。

如果这里让你想起一个一直没写下来的问题，去把它写完。觉得这个地方还值得存在，点个 Star 就行——不用转发，也不用替我宣传。

技术文档在 [`docs/`](docs/)；架构与部署分别见 [ARCHITECTURE.zh-CN.md](docs/ARCHITECTURE.zh-CN.md) 和 [DEPLOY.zh-CN.md](DEPLOY.zh-CN.md)。源码采用 [PolyForm Noncommercial License 1.0.0](LICENSE)，商业用途需要单独授权。
