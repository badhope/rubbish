"""工具库扩成分类书架：补 AI、办公文档、导航页与刷题，并把文档工具归到一格。"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "152_toolbox_hub"
down_revision = "151_sanction_acknowledged"
branch_labels = None
depends_on = None


# slug, name, url, category, summary, caveat, tags, sort_order
NEW_ITEMS: tuple[tuple[str, str, str, str, str, str, str, int], ...] = (
    (
        "ilovepdf",
        "iLovePDF",
        "https://www.ilovepdf.com/zh-cn",
        "office",
        "把 Word、Excel、PPT 转成 PDF，合并、压缩、拆页和 OCR 也在一处；临时改一份文件不必装软件。",
        "免费档有文件大小与次数限制；敏感合同、未公开稿别往公共网页传，内网文件交给 Stirling PDF。",
        "PDF,Word转PDF,格式转换,办公",
        1,
    ),
    (
        "wps",
        "WPS Office",
        "https://www.wps.cn/",
        "office",
        "国内常见的一站式办公套件，文字、表格、演示和 PDF 放在同一窗口，导出 PDF 的路径很短。",
        "桌面端免费版带广告与云盘引导，部分 PDF 高级转换、批量处理要开会员；可只拿它做本地文档。",
        "办公,Word,PDF,国产",
        2,
    ),
    (
        "tencent-docs",
        "腾讯文档",
        "https://docs.qq.com/",
        "office",
        "在线 Word、表格和收集表，别人发来链接就能改；写完直接导出 PDF，小组协作省一轮传文件。",
        "需要微信或 QQ 登录；外发链接和权限要手查，复杂排版导出后仍以本地 Word 校对为准。",
        "在线文档,协作,Word转PDF,国产",
        3,
    ),
    (
        "deepseek",
        "DeepSeek",
        "https://chat.deepseek.com/",
        "ai",
        "国产推理模型，论文思路、公式推导、代码和长文改写都能聊；网页版直接可用，不必先配 API。",
        "免费对话有频率限制，联网检索要手动开；模型会编文献和数字，引文必须回原库核对。",
        "AI,大模型,国产,论文,推理",
        1,
    ),
    (
        "doubao",
        "豆包",
        "https://www.doubao.com/chat/",
        "ai",
        "字节的日常助手，问答、写作、读文件和 AI 搜索都在一个入口；手机与网页能接着同一段对话。",
        "免费额度够日常使用，长文档和深度搜索有次数限制；涉及学术引用与事实结论要二次核验。",
        "AI,国产,助手,写作,搜索",
        2,
    ),
    (
        "kimi",
        "Kimi",
        "https://www.kimi.com/",
        "ai",
        "长上下文见长，把几篇论文、访谈稿或会议纪要一起放进去做摘要与对照，不容易丢前文。",
        "免费版有上下文和文件数量上限，高峰期会排队；长文摘要适合当提纲，别把结论直接当原文引用。",
        "AI,国产,长文本,论文,阅读",
        3,
    ),
    (
        "metaso",
        "秘塔 AI 搜索",
        "https://metaso.cn/",
        "ai",
        "先给带出处的答案再列来源，学术、播客和文库模式能切换；查一个陌生概念比翻十条链接快。",
        "免费档有搜索次数限制，来源覆盖不全；答案只能当线索，正式引用仍回知网、arXiv 或原始论文。",
        "AI,国产,搜索,文献,出处",
        4,
    ),
    (
        "qianwen",
        "通义千问",
        "https://www.qianwen.com/",
        "ai",
        "阿里系模型，支持长文档、代码和图像理解；写提纲、改摘要、做表格归纳都能接。",
        "部分模型与高级功能有免费额度限制，登录后才能保存历史；生成内容需自己核对事实与引用。",
        "AI,国产,大模型,文档,代码",
        5,
    ),
    (
        "chatglm",
        "智谱清言",
        "https://chatglm.cn/",
        "ai",
        "智谱的通用助手，GLM 系列模型可切；写作润色、翻译、读论文和做资料整理都有对应入口。",
        "免费版有上下文与调用次数限制；上传未发表数据前先看隐私说明，重要结论不要只信单一回答。",
        "AI,国产,大模型,写作,翻译",
        6,
    ),
    (
        "academic-resource-nav",
        "学术资源导航",
        "https://www.resource.edu.cn/",
        "nav",
        "按文献库、学位论文、开放获取、课程与工具分门的学术导航页，开题时一口气把常用入口认全。",
        "导航站只做索引，个别校外入口要学校权限或已改版；点进去后以数据库官网的当期入口为准。",
        "导航,学术,文献,科研",
        1,
    ),
    (
        "chongbuluo",
        "虫部落 · 快搜",
        "https://search.chongbuluo.com/",
        "nav",
        "把搜索、论文、电子书、图片和工具塞进一排标签的聚合搜索页，临时找资源少开十几个书签。",
        "聚合入口夹杂第三方站点与广告，版权和可用性要自己判断；不要用来替代图书馆与官方数据库。",
        "导航,搜索,聚合,工具",
        2,
    ),
    (
        "tophub",
        "今日热榜",
        "https://tophub.today/",
        "nav",
        "把各平台热榜和资讯源并在一页，做选题、看行业风向时快速扫一眼大家在讨论什么。",
        "热榜不等于事实与质量，信息流容易刷过头；引用时要回原文，别直接照抄榜单标题。",
        "导航,热榜,资讯,选题",
        3,
    ),
    (
        "design-nav",
        "设计导航",
        "https://www.designnavs.com/",
        "nav",
        "面向设计师的网址导航，灵感、图库、字体、配色与 UI 参考分栏排好，做封面和排版时省得翻收藏夹。",
        "部分站点收费、需登录或已停止更新，商用素材要逐条确认许可；别把导航页当免费素材库。",
        "导航,设计,灵感,素材",
        4,
    ),
    (
        "leetcode-cn",
        "力扣 LeetCode 中国站",
        "https://leetcode.cn/",
        "practice",
        "从数组、链表到动态规划和系统设计的分级题单，刷面试也刷编程基本功，中文题解很多。",
        "题库、周赛和面试频道有会员权益，部分题解质量参差；别背题解，写完要自己压边界样例。",
        "刷题,算法,编程,面试",
        1,
    ),
    (
        "nowcoder",
        "牛客网",
        "https://www.nowcoder.com/",
        "practice",
        "笔试真题、专项练习、面经和讨论区都在一块，校招前想按公司或岗位找题很方便。",
        "免费题库够用但广告与课程推广不少，面经带个人运气与时效；刷题计划别被推销带着走。",
        "刷题,笔试,校招,编程",
        2,
    ),
    (
        "luogu",
        "洛谷",
        "https://www.luogu.com.cn/",
        "practice",
        "中文算法题库与训练题单，从入门到省选都有路径，社区题解和比赛记录适合系统练。",
        "部分高级题单与社区功能要登录或付费，题目偏算法竞赛；找工作笔试需另补工程题。",
        "刷题,算法,竞赛,编程",
        3,
    ),
)

# 原有条目只换抽屉，不改摘要、使用记录和讨论。
RECATEGORIZE: dict[str, tuple[str, str]] = {
    "stirling-pdf": ("free", "office"),
    "pdf24": ("free", "office"),
    "libreoffice": ("free", "office"),
    "pandoc": ("tool", "office"),
}


def upgrade() -> None:
    bind = op.get_bind()
    for slug, (old_category, new_category) in RECATEGORIZE.items():
        bind.execute(
            sa.text(
                """
                UPDATE toolbox_items
                SET category = :new_category
                WHERE slug = :slug AND category = :old_category
                """
            ),
            {
                "slug": slug,
                "old_category": old_category,
                "new_category": new_category,
            },
        )
    stmt = sa.text(
        """
        INSERT INTO toolbox_items
            (tenant_id, slug, name, url, category, summary, caveat, tags,
             sort_order, is_active, created_at)
        SELECT id, CAST(:slug AS VARCHAR(40)), :name, :url, :category, :summary,
               :caveat, :tags, :sort_order, TRUE, CURRENT_TIMESTAMP
        FROM tenants
        WHERE NOT EXISTS (
            SELECT 1 FROM toolbox_items
            WHERE tenant_id = tenants.id AND slug = CAST(:slug AS VARCHAR(40))
        )
        ON CONFLICT DO NOTHING
        """
    )
    for slug, name, url, category, summary, caveat, tags, sort_order in NEW_ITEMS:
        bind.execute(
            stmt,
            {
                "slug": slug,
                "name": name,
                "url": url,
                "category": category,
                "summary": summary,
                "caveat": caveat,
                "tags": tags,
                "sort_order": sort_order,
            },
        )


def downgrade() -> None:
    bind = op.get_bind()
    for slug, name, _url, _category, _summary, _caveat, _tags, _sort_order in NEW_ITEMS:
        bind.execute(
            sa.text("DELETE FROM toolbox_items WHERE slug = :slug AND name = :name"),
            {"slug": slug, "name": name},
        )
    for slug, (old_category, new_category) in RECATEGORIZE.items():
        bind.execute(
            sa.text(
                """
                UPDATE toolbox_items
                SET category = :old_category
                WHERE slug = :slug AND category = :new_category
                """
            ),
            {
                "slug": slug,
                "old_category": old_category,
                "new_category": new_category,
            },
        )
