import { createFileRoute, redirect } from '@tanstack/react-router'

/**
 * 问题详情与讨论详情本来就在 /forum/$topicId 渲染（含回答、采纳、悬赏与邀请回答）。
 * 保留 /qa/$questionId 作为兼容入口，旧链接直接落到合并后的帖子页。
 */
export const Route = createFileRoute('/qa/$questionId')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/forum/$topicId',
      params: { topicId: String(params.questionId) },
      replace: true,
    })
  },
})
