import { createFileRoute, redirect } from '@tanstack/react-router'

/**
 * 问答与讨论共用同一个 ForumTopic 模型，已经合并进 /forum?kind=question。
 * 旧书签、站内旧链接和外部引用继续走这个地址，统一 301 到合并后的列表。
 */
export const Route = createFileRoute('/qa/')({
  beforeLoad: ({ location }) => {
    const params = new URLSearchParams(location.searchStr || '')
    const tab = params.get('tab')
    const sort = tab === 'latest' ? 'latest' : tab === 'unanswered' ? 'unanswered' : 'hot'
    throw redirect({
      to: '/forum',
      search: { kind: 'question', sort },
      replace: true,
    })
  },
})
