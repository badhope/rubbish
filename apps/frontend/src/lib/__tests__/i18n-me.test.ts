import { describe, expect, it } from 'vitest'
import { translateText } from '@/lib/i18n'

// Round 11 · Me review: 我的 and the public profile in English mode.
describe('English copy for 我的', () => {
  it('reads counted strings as whole English sentences', () => {
    expect(translateText('你有 3 份草稿', 'en')).toBe('You have 3 drafts')
    expect(translateText('你有 1 份草稿', 'en')).toBe('You have 1 draft')
    expect(translateText('读到 45%', 'en')).toBe('45% read')
    expect(translateText('升级还差 90 经验', 'en')).toBe('90 XP to the next level')
    expect(translateText('第 2 / 5 页', 'en')).toBe('Page 2 of 5')
    expect(translateText('0 位作者', 'en')).toBe('0 authors')
    expect(translateText('共 1 个列表 · 可新建、编辑和删除；公开后别人也能连读', 'en')).toBe(
      '1 list · create, edit and delete; public lists can be read straight through by others',
    )
    expect(translateText('在主题帖上点“收藏”，以后从这一页回来。共 4 条。', 'en')).toBe(
      'Press “Save” on a thread to come back to it from here. 4 saved.',
    )
  })

  it('keeps names and titles as written inside a translated label', () => {
    expect(translateText('从阅读记录移除：形骸：当细胞学会思考之后', 'en')).toBe('Remove from reading history: 形骸：当细胞学会思考之后')
    expect(translateText('列表操作：跑刀与游戏劳动', 'en')).toBe('List actions: 跑刀与游戏劳动')
    expect(translateText('匹配标签：生命科学、抗衰老', 'en')).toBe('Matching tags: 生命科学、抗衰老')
  })

  it('does not blend a number rule into the middle of a sentence', () => {
    // The generic "N 天" and "N 篇作品" rules used to turn these into "近 30 days页面访问" and "累计 5 works通过并公开。"
    expect(translateText('阅读、下载、收藏、评论与近 30 天页面访问', 'en')).toBe(
      'Reads, downloads, saves, comments and page visits over the last 30 days',
    )
    expect(translateText('累计 5 篇作品通过并公开。', 'en')).toBe('Five works accepted and made public.')
    expect(translateText('匹配 3 个标签', 'en')).toBe('Matches 3 tags')
  })

  it('names the parts of 收藏 and the creation stages', () => {
    for (const [zh, en] of [
      ['阅读列表', 'Reading lists'], ['帖子收藏', 'Saved threads'], ['最近阅读', 'Recently read'],
      ['关注与订阅', 'Following'], ['为你推荐', 'For you'], ['第四站', 'Stop 4'], ['创作进度', 'Where your work stands'],
    ]) expect(translateText(zh, 'en')).toBe(en)
  })

  it('translates account labels while keeping titles and spacing intact', () => {
    const title = '30 天  5 篇作品'
    for (const prefix of ['删除通知：', '删除消息：']) {
      expect(translateText(prefix + title, 'en')).toBe('Delete notification: ' + title)
      expect(translateText(prefix + title, 'zh')).toBe(prefix + title)
    }
    expect(translateText('列表操作：' + title, 'en')).toBe('List actions: ' + title)
    expect(translateText('已从阅读记录移除「' + title + '」', 'en')).toBe(`Removed “${title}” from reading history`)
  })

  it('keeps counts, time limits and security instructions in complete sentences', () => {
    expect(translateText('当前身份可使用 1 个工具。', 'en')).toBe('Your role has access to 1 tool.')
    expect(translateText('当前身份可使用 12 个工具。', 'en')).toBe('Your role has access to 12 tools.')
    expect(translateText('2 个使用中 · 累计调用 1 次', 'en')).toBe('2 active · 1 call in total')
    expect(translateText('展开 0 条', 'en')).toBe('Show all (0)')
    expect(translateText('科目领域，已选 3 个，最多 6 个', 'en')).toBe('Subject areas, 3 of 6 selected')
    expect(translateText('审稿人领域，已选 1 个，最多 10 个', 'en')).toBe('Reviewer areas, 1 of 10 selected')
    expect(translateText('明文只返回一次；建议 90 天轮换。', 'en')).toContain('every 90 days')
    expect(translateText('输入「DELETE MY ACCOUNT」', 'en')).toBe('Type DELETE MY ACCOUNT')
  })
})
