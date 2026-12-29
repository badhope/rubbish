import { describe, expect, it } from 'vitest'
import { notificationDestination } from '@/lib/notification-link'
import type { NotificationResponse } from '@/lib/types'

function note(overrides: Partial<NotificationResponse>): NotificationResponse {
  return {
    id: 1,
    type: 'system',
    title: '通知',
    body: null,
    related_type: null,
    related_id: null,
    is_read: false,
    created_at: '2026-11-22T10:00:00+08:00',
    ...overrides,
  }
}

describe('notificationDestination', () => {
  it('sends a review invitation to the linked assignment', () => {
    expect(
      notificationDestination(
        note({ type: 'review.invited', related_type: 'review_assignment', related_id: '42' }),
      ),
    ).toMatchObject({
      to: '/studio/review',
      search: { tab: 'assignments', assignment: 42 },
      label: '去互评',
    })
  })

  it('sends an accepted review invitation to the editor\'s submission', () => {
    expect(
      notificationDestination(
        note({ type: 'review.accepted', related_type: 'submission', related_id: '305' }),
      ),
    ).toMatchObject({
      to: '/studio/editorial',
      search: { submission: 305 },
      label: '去处理',
    })
  })

  it('sends a submission result to the author detail', () => {
    expect(
      notificationDestination(
        note({ type: 'submission.decision', related_type: 'submission', related_id: '331' }),
      ),
    ).toMatchObject({
      to: '/studio/works',
      search: { submission: 331 },
      label: '看结果',
    })
  })

  it('sends an accepted decision to the published work, not the submission desk', () => {
    expect(
      notificationDestination(
        note({ type: 'submission.decision', related_type: 'resource', related_id: '306' }),
      ),
    ).toMatchObject({
      to: '/catalog/$resourceId',
      params: { resourceId: '306' },
      label: '读成稿',
    })
  })

  it('labels a third-party adjudication invitation as adjudication, not ordinary review', () => {
    expect(
      notificationDestination(
        note({
          type: 'review.adjudicator_invited',
          related_type: 'review_assignment',
          related_id: '42',
        }),
      ),
    ).toMatchObject({
      to: '/studio/review',
      search: { tab: 'assignments', assignment: 42 },
      label: '去裁决',
    })
  })

  it('sends a reviewer rework request straight to the exact assignment', () => {
    expect(
      notificationDestination(
        note({
          type: 'review.rework_requested',
          related_type: 'review_assignment',
          related_id: '42',
        }),
      ),
    ).toMatchObject({
      to: '/studio/review',
      search: { tab: 'assignments', assignment: 42 },
      label: '去补意见',
    })
  })

  it('falls back to the review desk for legacy rework notices', () => {
    expect(
      notificationDestination(
        note({ type: 'review.rework_requested', related_type: 'submission', related_id: '351' }),
      ),
    ).toMatchObject({
      to: '/studio/review',
      search: { tab: 'assignments' },
      label: '去互评台',
    })
  })

  it('sends a rework request to the author work detail', () => {
    expect(
      notificationDestination(
        note({ type: 'submission.rework_requested', related_type: 'submission', related_id: '351' }),
      ),
    ).toMatchObject({
      to: '/studio/works',
      search: { submission: 351 },
      label: '去修改',
    })
  })

  it('sends triage rework and materials to the author work detail', () => {
    expect(
      notificationDestination(
        note({ type: 'submission.triage_rework', related_type: 'submission', related_id: '352' }),
      ),
    ).toMatchObject({ to: '/studio/works', search: { submission: 352 }, label: '去修改' })
    expect(
      notificationDestination(
        note({ type: 'submission.triage_materials', related_type: 'submission', related_id: '353' }),
      ),
    ).toMatchObject({ to: '/studio/works', search: { submission: 353 }, label: '去补材料' })
  })

  it('sends a comment to the public work', () => {
    expect(
      notificationDestination(
        note({ type: 'comment.new', related_type: 'resource', related_id: '306' }),
      ),
    ).toMatchObject({
      to: '/catalog/$resourceId',
      params: { resourceId: '306' },
      label: '读作品',
    })
  })

  it('sends a forum reply to the thread', () => {
    expect(
      notificationDestination(
        note({ type: 'forum.reply', related_type: 'forum_topic', related_id: '18' }),
      ),
    ).toMatchObject({
      to: '/forum/$topicId',
      params: { topicId: '18' },
      label: '看回复',
    })
  })

  it('sends site feedback to the feedback wall item', () => {
    expect(
      notificationDestination(
        note({ type: 'site.feedback', related_type: 'feedback', related_id: '91' }),
      ),
    ).toMatchObject({
      to: '/forum',
      search: { view: 'feedback', feedback: 91 },
      label: '去反馈墙',
    })
  })

  it('sends a claim to the specific card in the claim queue', () => {
    expect(
      notificationDestination(
        note({ type: 'claim.created', related_type: 'author_claim', related_id: '77' }),
      ),
    ).toMatchObject({
      to: '/admin/people',
      search: { section: 'claims', claim: 77 },
      label: '去审批',
    })
  })

  it('sends an applicant to their application record', () => {
    expect(
      notificationDestination(
        note({ type: 'gamification.role_application', related_type: 'role_application', related_id: '12' }),
      ),
    ).toMatchObject({
      to: '/me',
      search: { tab: 'points', section: 'growth', application: 12 },
      label: '看申请',
    })
  })

  it('sends an admin to the exact role application card', () => {
    expect(
      notificationDestination(
        note({
          type: 'gamification.role_application',
          related_type: 'role_application_admin',
          related_id: '12',
        }),
      ),
    ).toMatchObject({
      to: '/admin/people',
      search: { section: 'roles', application: 12 },
      label: '去审批',
    })
  })

  it('does not treat a legacy claim notification resource id as a claim id', () => {
    expect(
      notificationDestination(
        note({ type: 'claim.created', related_type: 'resource', related_id: '289' }),
      ),
    ).toMatchObject({
      to: '/admin/people',
      search: { section: 'claims' },
      label: '去审批',
    })
  })

  it('does not guess a destination for an unknown opaque reference', () => {
    expect(
      notificationDestination(note({ type: 'system', related_type: 'unknown_thing', related_id: '9' })),
    ).toBeNull()
  })

  it('sends a release scheduling failure to the issue plan page', () => {
    expect(
      notificationDestination(
        note({
          type: 'release.scheduled_failed',
          related_type: 'issue',
          related_id: '1/06',
        }),
      ),
    ).toMatchObject({
      to: '/studio/editorial',
      search: { tab: 'plan', volume: '1', issue: '06' },
      label: '去重新排期',
    })
  })

  it('labels a claim decision as a claim result instead of a generic read', () => {
    expect(
      notificationDestination(
        note({ type: 'claim.decision', related_type: 'resource', related_id: '306' }),
      ),
    ).toMatchObject({
      to: '/catalog/$resourceId',
      params: { resourceId: '306' },
      label: '看认领结果',
    })
  })

  it('sends an admin to the exact appeal in the moderation queue', () => {
    expect(
      notificationDestination(
        note({ type: 'appeal.created', related_type: 'appeal', related_id: '88' }),
      ),
    ).toMatchObject({
      to: '/admin/content',
      search: { section: 'appeals', appeal: 88 },
      label: '去处理申诉',
    })
  })

  it('sends the author to their own appeal record', () => {
    expect(
      notificationDestination(
        note({ type: 'appeal.decision', related_type: 'appeal', related_id: '88' }),
      ),
    ).toMatchObject({
      to: '/me',
      search: { tab: 'creator', appeal: 88 },
      label: '看申诉结果',
    })
  })

  it('routes editor-only workflow notices to the editorial desk, not the editor own works', () => {
    expect(
      notificationDestination(
        note({ type: 'submission.withdrawn', related_type: 'submission', related_id: '331' }),
      ),
    ).toMatchObject({
      to: '/studio/editorial',
      search: { submission: 331 },
    })
    expect(
      notificationDestination(
        note({ type: 'submission.file_infected', related_type: 'submission', related_id: '331' }),
      ),
    ).toMatchObject({
      to: '/studio/editorial',
      search: { submission: 331 },
      label: '去处理文件',
    })
  })

  it('does not send a reviewer whose assignment was cancelled into the author works', () => {
    expect(
      notificationDestination(
        note({
          type: 'review.assignment_cancelled',
          related_type: 'submission',
          related_id: '331',
        }),
      ),
    ).toMatchObject({
      to: '/studio/review',
      search: { tab: 'assignments' },
    })
  })

  it('sends forum moderation results to the topic and SLA reminders to the queue', () => {
    expect(
      notificationDestination(
        note({ type: 'forum.moderation', related_type: 'forum_topic', related_id: '41' }),
      ),
    ).toMatchObject({
      to: '/forum/$topicId',
      params: { topicId: '41' },
      label: '查看主题帖',
    })
    expect(
      notificationDestination(
        note({ type: 'forum.moderation_sla', related_type: 'forum_topic', related_id: '41' }),
      ),
    ).toMatchObject({
      to: '/studio/editorial',
      search: { tab: 'moderation', sub: 'queue', topic: 41 },
      label: '去核验',
    })
  })

  it('does not pretend a site-wide notification has a destination', () => {
    expect(
      notificationDestination(note({ type: 'site.notice', related_type: 'site', related_id: null })),
    ).toBeNull()
  })

  it('lands a mention/reply on the exact floor, and old topic-only rows still work', () => {
    expect(
      notificationDestination(
        note({ type: 'forum.mention', related_type: 'forum_topic_reply', related_id: '36:118' }),
      ),
    ).toMatchObject({
      to: '/forum/$topicId',
      params: { topicId: '36' },
      search: { reply: 118 },
      label: '去看被提到的那层',
    })
    expect(
      notificationDestination(
        note({ type: 'forum.reply', related_type: 'forum_topic_reply', related_id: '36:118' }),
      ),
    ).toMatchObject({ to: '/forum/$topicId', params: { topicId: '36' }, search: { reply: 118 } })
    // 旧数据：纯主题 id，没有楼层 → 只到帖子，不瞎猜楼层
    expect(
      notificationDestination(note({ type: 'forum.reply', related_type: 'forum_topic', related_id: '36' })),
    ).toMatchObject({ to: '/forum/$topicId', params: { topicId: '36' } })
  })

  it('sends an answer invitation to the question it points at', () => {
    expect(
      notificationDestination(
        note({ type: 'forum.answer_invite', related_type: 'forum_topic', related_id: '88' }),
      ),
    ).toMatchObject({
      to: '/forum/$topicId',
      params: { topicId: '88' },
      label: '去回答这个问题',
    })
  })

  it('sends a report result back to the topic the reporter flagged', () => {
    expect(
      notificationDestination(
        note({ type: 'forum.report_result', related_type: 'forum_topic', related_id: '41' }),
      ),
    ).toMatchObject({
      to: '/forum/$topicId',
      params: { topicId: '41' },
      label: '看举报处理结果',
    })
  })

  it('labels a reply to my comment as a reply on the resource', () => {
    expect(
      notificationDestination(
        note({ type: 'comment.response', related_type: 'resource', related_id: '306' }),
      ),
    ).toMatchObject({
      to: '/catalog/$resourceId',
      params: { resourceId: '306' },
      label: '看回复',
    })
  })

  it('sends a series update to the public series page', () => {
    expect(
      notificationDestination(
        note({ type: 'series.update', related_type: 'reading_list', related_id: '7' }),
      ),
    ).toMatchObject({
      to: '/series/$listId',
      params: { listId: '7' },
      label: '读系列更新',
    })
  })

  it('opens the DM thread for new dm notifications and falls back for legacy numeric ids', () => {
    expect(
      notificationDestination(
        note({ type: 'dm.message', related_type: 'dm', related_id: 'alice' }),
      ),
    ).toMatchObject({
      to: '/messages',
      search: { tab: 'dm', to: 'alice' },
      label: '看私信',
    })
    expect(
      notificationDestination(
        note({ type: 'dm.message', related_type: 'dm', related_id: '42' }),
      ),
    ).toMatchObject({
      to: '/messages',
      search: { tab: 'dm' },
      label: '去私信',
    })
  })

  it('opens the resource for collection-application decisions', () => {
    expect(
      notificationDestination(
        note({ type: 'collection_application.decision', related_type: 'resource', related_id: '352' }),
      ),
    ).toMatchObject({ to: '/catalog/$resourceId', params: { resourceId: '352' } })
    expect(
      notificationDestination(note({ type: 'collection_application.decision' })),
    ).toMatchObject({ to: '/issues' })
  })

  it('sends topic-host decisions to the tag page', () => {
    expect(
      notificationDestination(
        note({ type: 'topic_host.decision', related_type: 'tag', related_id: '科幻' }),
      ),
    ).toMatchObject({ to: '/tags/$tag', params: { tag: '科幻' }, label: '去话题页' })
  })

  it('sends sanctions to the appeals page', () => {
    expect(
      notificationDestination(
        note({ type: 'sanction.created', related_type: 'user_sanction', related_id: '9' }),
      ),
    ).toMatchObject({ to: '/appeals', label: '看处罚与申诉' })
  })
})
