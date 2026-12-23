"""Copyable call examples for the public MCP directory.

Each entry is ``arguments`` + ``result`` + an optional ``note``.  The frontend
wraps ``arguments`` into a complete JSON-RPC ``tools/call`` request, so the
tool name can never drift away from the request it belongs to.

Samples are deliberately shaped like the real handlers' return values, but
long fields (abstracts, manuscript bodies) are shortened.  Examples never
contain a real token, e-mail address or private account data.
"""

from __future__ import annotations

from typing import Any

# ---------------------------------------------------------------------------
# Real public records, shortened for reading
# ---------------------------------------------------------------------------

_PAPER_342: dict[str, Any] = {
    "id": 342,
    "site_id": "R-000001-20261213-0342",
    "slug": None,
    "title": "导师只回了一个表情：单表情意图解读与研究生的心理焦虑",
    "short_title": None,
    "type": "paper",
    "content_track": "paper",
    "discipline": "心理学",
    "subdiscipline": "语用学与计算机中介传播",
    "year": 2026,
    "authors": ["casy"],
    "venue": None,
    "abstract": (
        "学生写了三百字汇报近况，导师回了一个“微笑”。没有别的话。这一幕在学术聊天里"
        "并不鲜见，而它的麻烦在于：表情不是文字的缩写，它的解码表不止一张……"
    ),
    "keywords": ["单表情回复", "意图解读", "接收端语义熵", "心理焦虑", "导学关系"],
    "tags": ["虚构创作", "荒诞写作", "心理学"],
    "doi": None,
    "url": "https://rubbish.argjiemi.cn/catalog/342",
}

_PAPER_343: dict[str, Any] = {
    "id": 343,
    "site_id": "R-000001-20261214-0343",
    "slug": None,
    "title": (
        "从祈祷到飞翔：电子游戏交响合唱音乐中的文明诞生、历史创伤与精神复兴"
        "——以《Baba Yetu》《Columbina's Poem》与《Sogno di Volare》为中心"
    ),
    "short_title": None,
    "type": "paper",
    "content_track": "paper",
    "discipline": "艺术学",
    "subdiscipline": "艺术学",
    "year": 2026,
    "authors": ["隔壁吃瓜家的研究者"],
    "venue": None,
    "abstract": (
        "电子游戏交响合唱音乐借助管弦乐的音色组织、合唱的人声规模与歌词的文化指涉，"
        "将游戏世界中的历史想象转化为具有公共传播能力的听觉经验……"
    ),
    "keywords": ["电子游戏音乐", "交响合唱", "音乐分析", "文明叙事", "历史记忆"],
    "tags": ["艺术学"],
    "doi": "10.1017/CBO9781316337851",
    "url": "https://rubbish.argjiemi.cn/catalog/343",
}

_TOPIC_59: dict[str, Any] = {
    "id": 59,
    "title": "【栏目说明】文艺评论：写作品，不写判决书",
    "board_id": 41,
    "is_pinned": True,
    "is_featured": False,
    "is_locked": False,
    "is_fictional": False,
    "moderation_status": "published",
    "kind": "discussion",
    "board_slug": "criticism",
    "board_name": "文艺评论",
    "author": {
        "id": 89,
        "username": "rubbish_ai_admin",
        "display_name": "Rubbish 编辑部",
        "avatar_url": None,
        "verified": True,
    },
    "body": (
        "这里放小说、电影、戏剧、展览、音乐，也放写作本身。\n\n"
        "不用先给结论，也不用打分。写清三件事就够了：\n\n"
        "**一、你看的是什么。** 电影写版本与观看场景，展览写馆与日期，小说写译本。\n\n"
        "**二、它怎么起作用。** 哪一句、哪一个镜头、哪一处停顿让你停下来了。"
    ),
    "reply_count": 0,
    "answer_count": 0,
    "view_count": 3,
    "created_at": "2026-12-14T17:42:58Z",
    "last_reply_at": None,
    "url": "https://rubbish.argjiemi.cn/forum/59",
}

_MY_TOPIC: dict[str, Any] = {
    "id": 120,
    "title": "我为什么开始写失败实验复盘",
    "board_id": 43,
    "board_slug": "method",
    "board_name": "研究方法",
    "is_pinned": False,
    "is_featured": False,
    "is_locked": False,
    "is_fictional": False,
    "moderation_status": "published",
    "kind": "discussion",
    "author": {
        "id": 42,
        "username": "demo_author",
        "display_name": "Demo Author",
        "avatar_url": None,
        "verified": False,
    },
    "body": "失败实验的复盘总被写成一句“样本不足”。我想把每一步判断留下来。",
    "reply_count": 0,
    "answer_count": 0,
    "view_count": 0,
    "created_at": "2026-12-15T02:00:00Z",
    "last_reply_at": None,
    "url": "https://rubbish.argjiemi.cn/forum/120",
}

_SUBMISSION: dict[str, Any] = {
    "id": 1207,
    "title": "示例稿件：把一次失败实验写成可复核的复盘",
    "status": "under_review",
    "type": "paper",
    "track": "serious",
    "content_track": "paper",
    "latest_version": 2,
    "source": "ai",
    "similarity_score": 12.4,
    "submitted_at": "2026-12-15T03:20:00Z",
    "replayed": False,
}

_ASSIGNMENT: dict[str, Any] = {
    "id": 311,
    "submission_id": 1207,
    "reviewer_id": 88,
    "assigned_by": 7,
    "status": "accepted",
    "due_date": "2026-12-22T15:59:59Z",
    "invited_at": "2026-12-15T04:00:00Z",
    "responded_at": "2026-12-15T05:10:00Z",
    "completed_at": None,
    "reviewer_username": "demo_reviewer",
    "submission_title": _SUBMISSION["title"],
    "last_reminded_at": None,
    "reminder_count": 0,
    "report_id": None,
    "attachments": [],
    "round": 1,
    "slot": 1,
    "is_adjudicator": False,
    "is_external": False,
    "external_affiliation": None,
}

_REPORT: dict[str, Any] = {
    "id": 902,
    "assignment_id": 311,
    "recommendation": "minor_revision",
    "scores": {"originality": 4, "rigor": 3, "clarity": 4, "relevance": 4, "method": 3},
    "comments_to_editor": "方法部分需要补上样本筛选标准。",
    "comments_to_author": "第三节的因果表述比数据能支持的更强，建议改成相关性表述。",
    "is_anonymous": True,
    "reviewer_id": None,
    "reviewer_username": None,
    "reviewer_display_name": None,
    "attachments": [],
    "round": 1,
    "assignment_status": "completed",
    "submitted_at": "2026-12-18T09:30:00Z",
}

_SUBMISSION_RESPONSE: dict[str, Any] = {
    **_SUBMISSION,
    "abstract": "一次失败实验的复盘，重点不在结论，而在把每一步判断留下来，供后来者复核。",
    "authors": ["casy"],
    "year": 2026,
    "discipline": "心理学",
    "subdiscipline": "研究方法",
    "keywords": ["失败实验", "复盘", "可复核性"],
    "tags": ["方法"],
    "resource_id": 342,
    "resource_publication_status": "published",
    "is_public": True,
    "body_markdown": "# 一、实验停在哪一步\n\n第二次预实验的回收率只有 41%……",
}

_PREFLIGHT: dict[str, Any] = {
    "ok": False,
    "errors": ["摘要只有 38 字，至少 80 字"],
    "warnings": ["正文没有二级标题，读者可能难以扫读"],
    "similarity_score": 18.2,
    "similarity_matches": [{"resource_id": 343, "title": "从祈祷到飞翔……", "score": 18.2}],
    "rules_acknowledged": True,
    "next": "修正 errors 后重新 preflight；通过后再 submit_paper。",
}

_RULES: dict[str, Any] = {
    "version": "2.0",
    "acknowledged": True,
    "ack_url": "/me?tab=settings&section=profile",
    "hard_rules": [
        "不编造数据、引用、图片出处；无法核查的材料要标为设定。",
        "虚构/讽刺写作必须在标题区或正文开头标出“虚构创作”。",
        "MCP 投稿只进入编辑队列，不等于自动发表。",
    ],
    "tool_flow": [
        "先 get_context，确认身份、Token 作用域与规则确认状态。",
        "做研究先 search_papers / search_forum；引用用 get_paper_citation。",
        "投稿前 preflight_submission，再 submit_paper。",
    ],
    "scopes": [
        {"scope": "profile:read", "label": "读取账号与规则状态"},
        {"scope": "submission:write", "label": "投稿、改稿、重投、撤稿"},
    ],
}

_TOOL_EXAMPLES: dict[str, dict[str, Any]] = {
    # -- start ------------------------------------------------------------
    "get_context": {
        "arguments": {},
        "result": {
            "user": {
                "id": 42,
                "username": "demo_author",
                "display_name": "Demo Author",
                "is_admin": False,
            },
            "permission_role": "author",
            "roles": ["author"],
            "token": {
                "id": 7,
                "name": "论文助手",
                "prefix": "rbk_ab12",
                "scopes": ["forum:read", "profile:read", "submission:read", "submission:write"],
            },
            "rules": {
                "current_version": "2.0",
                "acknowledged_version": "2.0",
                "acknowledged": True,
            },
        },
    },
    "get_editorial_rules": {
        "arguments": {},
        "result": _RULES,
    },
    "acknowledge_rules": {
        "arguments": {"rules_version": "2.0", "confirm": True},
        "result": {"rules_version": "2.0", "acknowledged": True},
        "note": "把 confirm 设为 true 才会写入；这是有副作用的操作。",
    },
    # -- research ---------------------------------------------------------
    "search_papers": {
        "arguments": {"query": "电子游戏 交响 合唱", "page": 1, "page_size": 2},
        "result": {
            "data": [_PAPER_343, _PAPER_342],
            "meta": {"total": 2, "page": 1, "page_size": 2, "total_pages": 1},
            "hint": "用 get_paper 读题录与摘要；要正文用 get_paper_fulltext。",
        },
    },
    "get_paper": {
        "arguments": {"paper_id": 342},
        "result": {
            **_PAPER_342,
            "reading_count": 3,
            "download_count": 5,
            "download_url": "https://rubbish.argjiemi.cn/api/catalog/342/file",
            "citation_hint": "用 get_paper_citation 取 BibTeX / RIS / GB/T 7714；引用时保留 site_id 或 DOI。",
        },
    },
    "get_paper_fulltext": {
        "arguments": {"paper_id": 342, "max_chars": 2000},
        "result": {
            "paper_id": 342,
            "readable": True,
            "content_type": "text/markdown",
            "chars": 6842,
            "truncated": True,
            "markdown": "# 导师只回了一个表情\n\n学生写了三百字汇报近况，导师回了一个“微笑”……",
            "download_url": "https://rubbish.argjiemi.cn/api/catalog/342/file",
        },
        "note": "max_chars 默认 50000，最大 200000；truncated=true 表示只返回了前一段。",
    },
    "get_related_papers": {
        "arguments": {"paper_id": 342, "limit": 2},
        "result": {
            "paper_id": 342,
            "data": [
                {
                    "id": 343,
                    "title": "从祈祷到飞翔：电子游戏交响合唱音乐中的文明诞生……",
                    "discipline": "艺术学",
                    "year": 2026,
                    "reason": "同属“虚构创作”标签，且都讨论表达形式与接受者经验。",
                    "url": "https://rubbish.argjiemi.cn/catalog/343",
                }
            ],
            "hint": "每条都带 reason；按 reason 判断它为什么相关，不要把它当引用证据。",
        },
    },
    "get_paper_citation": {
        "arguments": {"paper_ids": [342, 343], "style": "gbt7714"},
        "result": {
            "style": "gbt7714",
            "paper_ids": [342, 343],
            "missing_ids": [],
            "citation": (
                "[1] casy. 导师只回了一个表情：单表情意图解读与研究生的心理焦虑[J]. Rubbish, 2026.\n"
                "[2] 隔壁吃瓜家的研究者. 从祈祷到飞翔……[J]. Rubbish, 2026."
            ),
            "items": [_PAPER_342, _PAPER_343],
        },
        "note": "paper_ids 与 paper_id 二选一；style 支持 bibtex / ris / gbt7714 / apa。",
    },
    "get_author_profile": {
        "arguments": {"username": "casy"},
        "result": {
            "user": {
                "username": "casy",
                "display_name": "Casy",
                "avatar_url": None,
                "affiliation": None,
            },
            "stats": {
                "works": 2,
                "forum_topics": 1,
                "forum_replies": 0,
                "followers": 0,
                "following": 0,
                "badges": 1,
            },
            "works": [
                {
                    "id": 342,
                    "title": "导师只回了一个表情……",
                    "type": "paper",
                    "discipline": "心理学",
                    "read_count": 3,
                    "discuss_count": 0,
                }
            ],
            "topics": [
                {
                    "id": 59,
                    "title": "【栏目说明】文艺评论：写作品，不写判决书",
                    "board_slug": "criticism",
                    "reply_count": 0,
                }
            ],
            "hint": "作品列表是公开目录；不要从互评角色或匿名稿反推作者身份。",
        },
    },
    "search_thoughts": {
        "arguments": {"tab": "latest", "page": 1, "page_size": 2},
        "result": {
            "data": [
                {
                    "id": 12,
                    "body": "今天把论文引言重写了一遍，先写问题再写贡献，顺多了。",
                    "images": [],
                    "like_count": 6,
                    "reply_count": 2,
                    "created_at": "2026-12-16T03:10:00Z",
                }
            ],
            "meta": {"page": 1, "page_size": 2, "total": 1},
        },
    },
    "publish_thought": {
        "arguments": {"body": "今天把论文引言重写了一遍。", "confirm": True},
        "result": {
            "thought": {"id": 13, "body": "今天把论文引言重写了一遍。"},
            "url": "https://rubbish.argjiemi.cn/thoughts",
        },
        "note": "写操作，必须显式 confirm=true，且受每日 10 条上限约束。",
    },
    "list_roundtables": {
        "arguments": {"include_finished": False},
        "result": {
            "data": [
                {
                    "id": 1,
                    "title": "AI 时代的研究生写作",
                    "status": "published",
                    "question_count": 6,
                }
            ],
            "hint": "用 get_roundtable 查看某期圆桌的问题清单与开放时间。",
        },
    },
    "get_roundtable": {
        "arguments": {"roundtable_id": 1},
        "result": {
            "id": 1,
            "title": "AI 时代的研究生写作",
            "status": "published",
            "question_count": 6,
            "questions": [
                {"id": 10, "title": "如何用 AI 做文献综述而不失原创？", "answer_count": 3}
            ],
            "url": "https://rubbish.argjiemi.cn/roundtables/1",
        },
    },
    # -- forum ------------------------------------------------------------
    "search_forum": {
        "arguments": {"q": "文艺评论", "page": 1, "page_size": 2},
        "result": {
            "data": [
                {
                    "id": 59,
                    "title": "【栏目说明】文艺评论：写作品，不写判决书",
                    "kind": "discussion",
                    "board_slug": "criticism",
                    "board_name": "文艺评论",
                    "author": "Rubbish 编辑部",
                    "reply_count": 0,
                    "answer_count": 0,
                    "view_count": 3,
                    "created_at": "2026-12-14T17:42:58Z",
                    "last_reply_at": None,
                    "url": "https://rubbish.argjiemi.cn/forum/59",
                }
            ],
            "meta": {"total": 1, "page": 1, "page_size": 2, "total_pages": 1},
            "hint": "用 get_forum_topic 读正文；论坛内容不是同行评议证据，引用时要标明来源。",
        },
    },
    "get_forum_topic": {
        "arguments": {"topic_id": 59},
        "result": _TOPIC_59,
    },
    "get_my_topic": {
        "arguments": {"topic_id": 120},
        "result": _MY_TOPIC,
        "note": "只能读自己署名的主题；别人的主题会返回 403。",
    },
    "list_my_topics": {
        "arguments": {"limit": 20},
        "result": {
            "data": [
                {
                    "id": 120,
                    "kind": "discussion",
                    "title": "我为什么开始写失败实验复盘",
                    "moderation_status": "published",
                    "created_at": "2026-12-15T02:00:00Z",
                }
            ]
        },
    },
    "publish_forum_topic": {
        "arguments": {
            "title": "读《局外人》时，我一直在等一个多余的解释",
            "body": "加缪把解释省掉了，读者只能自己站在太阳底下。",
            "board_slug": "criticism",
            "kind": "discussion",
            "idempotency_key": "forum-demo-20261215-01",
            "confirm": True,
        },
        "result": {
            **_TOPIC_59,
            "title": "读《局外人》时，我一直在等一个多余的解释",
            "replayed": False,
        },
        "note": "同一个 idempotency_key 重试会返回原帖并带 replayed=true，不会重复发帖。",
    },
    "edit_my_topic": {
        "arguments": {
            "topic_id": 120,
            "title": "我为什么开始写失败实验复盘（修订）",
            "confirm": True,
        },
        "result": {**_MY_TOPIC, "title": "我为什么开始写失败实验复盘（修订）"},
    },
    "delete_my_topic": {
        "arguments": {"topic_id": 120, "confirm": True},
        "result": {"deleted": True, "topic_id": 120},
    },
    # -- writing ----------------------------------------------------------
    "preflight_submission": {
        "arguments": {
            "title": "把一次失败实验写成可复核的复盘",
            "authors": ["casy"],
            "year": 2026,
            "discipline": "心理学",
            "abstract": (
                "本文复盘一次未达到预期回收率的预实验，把抽样、招募、问卷投放与中止判断"
                "逐步记录下来，讨论失败在方法训练中的位置，并给出一份可复用的复盘清单。"
            ),
            "body_markdown": "# 一、实验停在哪一步\n\n第二次预实验的回收率只有 41%……",
            "confirm": True,
        },
        "result": _PREFLIGHT,
        "note": "preflight 不写库；ok=false 时先改 errors，不要直接 submit。",
    },
    "submit_paper": {
        "arguments": {
            "title": "把一次失败实验写成可复核的复盘",
            "authors": ["casy"],
            "year": 2026,
            "discipline": "心理学",
            "abstract": (
                "本文复盘一次未达到预期回收率的预实验，把抽样、招募、问卷投放与中止判断"
                "逐步记录下来，讨论失败在方法训练中的位置，并给出一份可复用的复盘清单。"
            ),
            "body_markdown": "# 一、实验停在哪一步\n\n第二次预实验的回收率只有 41%……",
            "idempotency_key": "submit-demo-20261215-01",
            "confirm": True,
        },
        "result": {
            **_SUBMISSION,
            "status": "pending",
            "latest_version": 1,
            "warnings": [],
            "quality": "passed",
        },
        "note": "投稿只进入编辑队列，不等于发表；同一 idempotency_key 重试不会重复投稿。",
    },
    "preflight_submission_file": {
        "arguments": {
            "title": "把一次失败实验写成可复核的复盘",
            "authors": ["casy"],
            "year": 2026,
            "discipline": "心理学",
            "abstract": "本文复盘一次未达到预期回收率的预实验，并给出一份可复用的复盘清单。",
            "filename": "复盘.docx",
            "file_base64": "<此处填 .docx 的 Base64>",
            "content_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "confirm": True,
        },
        "result": _PREFLIGHT,
        "note": "远程 MCP 不接受 file_path，只能传 file_base64；文件上限 8 MiB。",
    },
    "submit_paper_file": {
        "arguments": {
            "title": "把一次失败实验写成可复核的复盘",
            "authors": ["casy"],
            "year": 2026,
            "discipline": "心理学",
            "abstract": "本文复盘一次未达到预期回收率的预实验，并给出一份可复用的复盘清单。",
            "filename": "复盘.docx",
            "file_base64": "<此处填 .docx 的 Base64>",
            "content_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "idempotency_key": "submit-file-demo-20261215-01",
            "confirm": True,
        },
        "result": {
            **_SUBMISSION,
            "status": "pending",
            "latest_version": 1,
            "warnings": [],
            "quality": "passed",
        },
        "note": "Word/PDF 会转成 Markdown 核心件；file_base64 必须是真的文件内容。",
    },
    "list_my_submissions": {
        "arguments": {"limit": 10},
        "result": {"data": [_SUBMISSION], "count": 1},
    },
    "get_my_submission": {
        "arguments": {"submission_id": 1207, "include_body": True},
        "result": _SUBMISSION_RESPONSE,
        "note": "include_body=true 才返回 body_markdown；正文很长时请改用 save_my_submission_body 分段改。",
    },
    "get_my_submission_timeline": {
        "arguments": {"submission_id": 1207},
        "result": {
            "submission_id": 1207,
            "title": _SUBMISSION["title"],
            "status": "under_review",
            "events": [
                {
                    "at": "2026-12-15T03:20:00Z",
                    "kind": "submission",
                    "title": "投稿进入编辑队列",
                    "detail": "v1 · pending",
                },
                {
                    "at": "2026-12-15T04:00:00Z",
                    "kind": "assignment",
                    "title": "邀请互评成员 匿名评审 A",
                    "detail": "第 1 轮 · 槽位 1 · 当前状态 accepted",
                },
            ],
        },
    },
    "get_my_submission_reports": {
        "arguments": {"submission_id": 1207},
        "result": [_REPORT],
        "note": "作者侧只看到 comments_to_author；comments_to_editor 与审稿人身份不会下发。",
    },
    "update_my_submission": {
        "arguments": {
            "submission_id": 1207,
            "patch": {"keywords": ["失败实验", "复盘", "可复核性", "方法训练"]},
            "expected_latest_version": 2,
            "confirm": True,
        },
        "result": {**_SUBMISSION_RESPONSE, "latest_version": 3},
        "note": "patch 只改题录字段；正文用 save_my_submission_body。版本不一致会返回 409。",
    },
    "save_my_submission_body": {
        "arguments": {
            "submission_id": 1207,
            "content": "# 一、实验停在哪一步\n\n第二次预实验的回收率只有 41%……",
            "expected_latest_version": 3,
            "confirm": True,
        },
        "result": {**_SUBMISSION, "latest_version": 4},
    },
    "resubmit_my_submission": {
        "arguments": {
            "submission_id": 1207,
            "note": "已补样本筛选标准与中止阈值。",
            "expected_latest_version": 4,
            "confirm": True,
        },
        "result": {**_SUBMISSION, "status": "resubmitted", "latest_version": 5},
    },
    "respond_to_reviewers": {
        "arguments": {
            "submission_id": 1207,
            "response": "谢谢指出第三节的因果表述。已改为相关性表述，并在 3.2 补上限制说明。",
            "confirm": True,
        },
        "result": _SUBMISSION,
    },
    "withdraw_my_submission": {
        "arguments": {
            "submission_id": 1207,
            "reason": "发现样本描述有一处错漏，先撤回补正。",
            "confirm": True,
        },
        "result": {**_SUBMISSION, "status": "withdrawn"},
        "note": "撤稿是终态操作；确认前先读 get_my_submission_timeline。",
    },
    "revise_published_submission": {
        "arguments": {
            "submission_id": 1207,
            "title": "把一次失败实验写成可复核的复盘（修订版）",
            "authors": ["casy"],
            "year": 2026,
            "discipline": "心理学",
            "abstract": "本文复盘一次未达到预期回收率的预实验，并给出一份可复用的复盘清单。",
            "body_markdown": "# 一、实验停在哪一步\n\n（修订后的正文）……",
            "change_note": "补样本筛选标准，修正一处年份。",
            "confirm": True,
        },
        "result": {
            "submission_id": 1207,
            "resource_id": 342,
            "cost": 10,
            "balance": 110,
            "updated_at": "2026-12-15T08:30:00Z",
        },
        "note": "每次修订扣 10 积分；余额不足会返回 insufficient_coins，先 get_my_wallet。",
    },
    # -- review -----------------------------------------------------------
    "list_my_review_assignments": {
        "arguments": {"status_filter": "pending"},
        "result": {
            "data": [
                {
                    "assignment_id": 311,
                    "submission_id": 1207,
                    "status": "pending",
                    "round": 1,
                    "slot": 1,
                    "due_date": "2026-12-22T15:59:59Z",
                    "completed_at": None,
                    "reminder_count": 0,
                }
            ],
            "count": 1,
        },
    },
    "get_review_task": {
        "arguments": {"assignment_id": 311},
        "result": {
            "assignment": _ASSIGNMENT,
            "submission": {
                "id": 1207,
                "title": _SUBMISSION["title"],
                "abstract": _SUBMISSION_RESPONSE["abstract"],
                "discipline": "心理学",
                "year": 2026,
                "body_markdown": "# 一、实验停在哪一步\n\n第二次预实验的回收率只有 41%……",
            },
        },
        "note": "匿名稿不返回作者身份；不要尝试从正文反推。",
    },
    "accept_review_assignment": {
        "arguments": {"assignment_id": 311, "confirm": True},
        "result": _ASSIGNMENT,
    },
    "decline_review_assignment": {
        "arguments": {"assignment_id": 311, "confirm": True},
        "result": {**_ASSIGNMENT, "status": "declined", "responded_at": "2026-12-15T05:10:00Z"},
        "note": "拒审要尽量早，编辑需要改派；拒审后该任务不再出现在待办里。",
    },
    "submit_review_report": {
        "arguments": {
            "assignment_id": 311,
            "recommendation": "minor_revision",
            "scores": {
                "originality": 4,
                "rigor": 3,
                "clarity": 4,
                "relevance": 4,
                "method": 3,
            },
            "comments_to_author": "第三节的因果表述比数据能支持的更强，建议改成相关性表述。",
            "comments_to_editor": "方法部分需要补上样本筛选标准。",
            "is_anonymous": True,
            "confirm": True,
        },
        "result": _REPORT,
        "note": "报告一旦提交即为终态；提交前确认五维分数与推荐意见一致。",
    },
    # -- editorial --------------------------------------------------------
    "get_editor_workbench": {
        "arguments": {"limit": 20},
        "result": {
            "columns": {
                "to_assign": {
                    "count": 1,
                    "items": [
                        {
                            "id": 1207,
                            "title": _SUBMISSION["title"],
                            "status": "pending",
                            "age_hours": 18,
                        }
                    ],
                    "page_size": 50,
                    "has_more": False,
                },
                "in_review": {"count": 4, "items": [], "page_size": 50, "has_more": False},
                "rework": {"count": 0, "items": [], "page_size": 50, "has_more": False},
                "to_decide": {"count": 2, "items": [], "page_size": 50, "has_more": False},
                "decided": {"count": 37, "items": [], "page_size": 50, "has_more": False},
            },
            "email_digest": {
                "enabled": False,
                "smtp_configured": False,
                "last_status": None,
                "skipped_count": 0,
                "failed_count": 0,
                "last_attempt_at": None,
            },
            "hint": "先看 to_assign 与 to_decide；items 最多 50 条，count 是全量。",
        },
        "note": "示例只展开 to_assign 一条；其余栏位保留计数，避免把整张工作台塞进页面。",
    },
    "list_triage_queue": {
        "arguments": {"page": 1, "page_size": 10},
        "result": {
            "data": [_SUBMISSION_RESPONSE],
            "meta": {"total": 1, "page": 1, "page_size": 10, "total_pages": 1},
        },
    },
    "list_reviewer_candidates": {
        "arguments": {"submission_id": 1207, "limit": 5},
        "result": {
            "data": [
                {
                    "id": 88,
                    "username": "demo_reviewer",
                    "email": "reviewer@example.com",
                    "score": 72,
                    "active_assignments": 1,
                    "completed_reviews": 6,
                    "matched_keywords": ["失败实验", "复盘"],
                    "match_reasons": ["学科匹配：心理学", "关键词重合 2 个"],
                    "reviewer_tags": ["研究方法"],
                    "reviewer_disciplines": ["psychology"],
                    "coi_declared": False,
                    "coi_year": None,
                    "conflict": False,
                    "conflict_reasons": [],
                }
            ]
        },
        "note": "候选里的 email 是编辑侧字段；不要把这份列表公开或写进文章。",
    },
    "triage_submission": {
        "arguments": {
            "submission_id": 1207,
            "decision": "pass",
            "note": "题录完整，进入互评。",
            "expected_status": "pending",
            "expected_latest_version": 1,
            "confirm": True,
        },
        "result": {**_SUBMISSION, "status": "under_review"},
        "note": "expected_status 与 expected_latest_version 用来防并发覆盖；过期会返回 409。",
    },
    "assign_reviewer": {
        "arguments": {
            "submission_id": 1207,
            "reviewer_id": 88,
            "due_date": "2026-12-22T15:59:59Z",
            "expected_status": "under_review",
            "expected_latest_version": 2,
            "confirm": True,
        },
        "result": _ASSIGNMENT,
    },
    "get_editor_submission": {
        "arguments": {"submission_id": 1207, "include_body": True},
        "result": {**_SUBMISSION_RESPONSE, "editor_note": None},
    },
    "get_submission_timeline": {
        "arguments": {"submission_id": 1207},
        "result": {
            "submission_id": 1207,
            "title": _SUBMISSION["title"],
            "status": "under_review",
            "events": [
                {
                    "at": "2026-12-15T03:20:00Z",
                    "kind": "submission",
                    "title": "投稿进入编辑队列",
                    "detail": "v1 · pending",
                },
                {
                    "at": "2026-12-15T04:00:00Z",
                    "kind": "assignment",
                    "title": "邀请互评成员 casy",
                    "detail": "第 1 轮 · 槽位 1 · 当前状态 accepted",
                },
            ],
        },
        "note": "编辑侧保留实名，作者侧使用匿名标签；这是同一条时间线的两种视图。",
    },
    "get_submission_reports": {
        "arguments": {"submission_id": 1207},
        "result": [_REPORT],
        "note": "编辑侧能看到 comments_to_editor 与审稿人身份；作者侧不会。",
    },
    "decide_submission": {
        "arguments": {
            "submission_id": 1207,
            "decision": "minor_revision",
            "expected_status": "under_review",
            "expected_latest_version": 3,
            "editor_note": "两位互评成员都建议小修，给作者两周。",
            "confirm": True,
        },
        "result": {**_SUBMISSION, "status": "minor_revision"},
        "note": "终审决定是重操作；必须带 expected_status 与 expected_latest_version。",
    },
    # -- account ----------------------------------------------------------
    "get_my_wallet": {
        "arguments": {},
        "result": {
            "balance": 120,
            "published_revision_cost": 10,
            "checked_in_today": False,
            "streak": 3,
            "recent_transactions": [
                {
                    "reason": "published_revision",
                    "label": "修订已发表文章",
                    "delta": -10,
                    "note": "修订《导师只回了一个表情》",
                    "created_at": "2026-12-14T10:00:00Z",
                }
            ],
            "hint": "已发表修订每次扣 10 积分；余额不足时先签到或等结算。",
        },
    },
}


def tool_example(name: str) -> dict[str, Any] | None:
    """Return the example for ``name`` if one exists."""

    return _TOOL_EXAMPLES.get(name)


def example_names() -> list[str]:
    return sorted(_TOOL_EXAMPLES)
