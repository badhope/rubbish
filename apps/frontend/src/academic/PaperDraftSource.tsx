import { useMemo } from 'react'
import { normalizeAbstract } from '@/lib/abstract'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { resourceQuery } from '@/hooks/api/resource-query'
import { withPaperDraft } from './paper-draft'

type Props = {
  id: number
  draft: string
  onDismiss: () => void
  onInsert: (draft: string) => void
}

export function PaperDraftSource({ id, draft, onDismiss, onInsert }: Props) {
  const article = useQuery({ ...resourceQuery(id), retry: false })
  const data = article.data
  const paper = !article.isError && data?.publication_status === 'published' && data.type === 'paper'
    && data.content_track !== 'essay' ? data : null
  const abstract = useMemo(() => normalizeAbstract(paper?.abstract ?? '').trim(), [paper?.abstract])
  const text = paper && withPaperDraft(draft, paper.title, abstract)
  return (
    <div className="ac-paper-source">
      <div>
        {paper ? (
          <>
            <Link to="/catalog/$resourceId" params={{ resourceId: String(id) }} title={paper.title}>
              {paper.title}
            </Link>
            <span role="status">
              {!text ? '草稿太长，请先精简内容。' : text.truncated
                ? '仅加入摘要节选，发送前可编辑。' : '仅加入草稿，发送前可编辑。'}
            </span>
          </>
        ) : <span role="status">{article.isPending ? '正在读取论文…' : '论文暂不可用，仍可直接提问。'}</span>}
      </div>
      {paper && (
        <button type="button" className="ac-paper-add" disabled={!text} onClick={() => text && onInsert(text.value)}>
          {abstract ? '加入摘要' : '加入标题'}
        </button>
      )}
      <button type="button" aria-label="移除论文" onClick={onDismiss}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )
}
