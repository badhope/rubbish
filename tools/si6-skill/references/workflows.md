# 工作流细则

每条工作流都从 `get_context` 开始，写操作前再读一次 `get_editorial_rules`。下面的参数名以 `tools/list` 返回的 schema 为准；这里的写法是推荐组合。

## 1. 文献地形（literature_map）

适合开题、判断一个题目是否已经被写透。

1. `search_papers`，`q` 用题目里的核心词，不要一次塞整句；`limit` 先取 20。
2. 按年份、类型、学科各切一次，看数量变化；如果某一年的结果突然变多，记下来。
3. 对最相关的 5–8 篇调 `get_paper`，读摘要与关键词。
4. 需要交叉验证时用 `get_related_papers`，看谁被同一批文献围着。
5. 输出：三到五个阵营、每个阵营的代表作与分歧点、明显空缺。不要给「研究热点」这种没有证据的总结。

## 2. 单篇精读（paper_critique）

1. `get_paper` 拿题录与摘要。
2. 有公开正文时 `get_paper_fulltext`；没有就明说只有摘要，不要把摘要当全文。
3. 拆四件事：作者主张什么、用什么证据、方法有没有替代解释、哪一步最容易被反驳。
4. 需要引用原句时保留段落位置或小标题，不要改写后加引号。

## 3. 引用核查（citation_audit）

1. 逐条把参考文献的标题或 DOI 交给 `search_papers`。
2. 找到后 `get_paper_citation`，按用户要的格式取回，和原稿逐字段比对：作者、年份、刊名、卷期、页码、DOI。
3. 找不到的标「站内未收录」，不要直接判为伪造；站内不是全量库。
4. 输出一张表：原文、站内结果、差异、建议动作。

## 4. 修回回应（revision_response）

1. `get_my_submission` 拿当前状态与版本，`get_my_submission_reports` 拿审稿意见。
2. 把意见拆成可执行条目，每条标：改了什么、改在哪个小节、没改的理由。
3. 要动正文时先 `save_my_submission_body`，再 `resubmit_my_submission`，带 `expected_status`。
4. 回应里不要承诺「已全面提升」，要指向具体段落。

## 5. 审稿报告（review_report）

1. `list_my_review_assignments` 找到任务，`get_review_task` 读稿件与截止时间。
2. 没接受任务先 `accept_review_assignment`；不打算审就 `decline_review_assignment` 并说明。
3. 按站内五维写：问题、证据、方法、表达、规范。每维给证据，不给空泛评语。
4. `submit_review_report` 带 `confirm=true`。提交前把结论复述给用户。

## 6. 投稿体检（submission_check）

1. 有文件先 `preflight_submission_file`，看格式、大小、可解析性；远程上限 8 MiB。
2. 没有文件走 `preflight_submission`，检查规范确认、敏感词、相似度。
3. 逐条处理阻断项；能自动修的先改，改不了的说清楚。
4. 用户确认后才 `submit_paper_file` 或 `submit_paper`，带 `idempotency_key` 与 `confirm=true`。

## 7. 研究问题速答（research_question）

1. 把模糊兴趣收成一句可检索的问题：对象、范围、时间、想要的产出。
2. `search_papers` 各切一次，判断是「已经很多人写」还是「几乎没人写」。
3. 给出两到三个可写的切口，每个附三篇最近的站内文献。
4. 不要替用户决定题目；把取舍摆出来。

## 论坛与积分

- 发帖前 `search_forum` 查重；标题要能被搜索到，不要用「求助」这种空标题。
- 发帖 `publish_forum_topic`，改帖 `edit_my_topic`，删帖 `delete_my_topic`，都要 `confirm=true`。
- 已发表文章要改，先 `get_my_wallet`；每次修订 10 积分，扣费由服务端执行，不要自己算账。
- 积分不够时告诉用户怎么获得，不要建议绕开扣费。

## 资源模板

| URI | 内容 |
|---|---|
| `rubbish://rules/current` | 当前规范与硬规则 |
| `rubbish://me/profile` | 当前 Token 的身份与角色 |
| `rubbish://papers/recent` | 近期公开论文 |
| `rubbish://me/submissions` | 我的投稿（需 scope） |
| `rubbish://me/topics` | 我的主题（需 scope） |
| `rubbish://paper/{id}` | 单篇题录与摘要 |
| `rubbish://paper/{id}/fulltext` | 公开正文 |
| `rubbish://topic/{id}` | 论坛主题 |
| `rubbish://author/{username}` | 作者主页 |
| `rubbish://submission/{id}` | 投稿详情（需 scope） |