import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'

import { detectLang, paragraphChoices, topicsByPassage, type MarginTopic, type ParagraphChoice, type Passage } from '@/lib/margins'
import { useMarginTopic, useWorkMargins } from '@/hooks/api/use-work-margins'
import { MarginComposer } from './margin-composer'
import { PrivateNotes } from './private-notes'
import { MarginLayer } from './margin-layer'
import { MarginsSection, MarginThreadsSheet } from './margins-section'

/**
 * Research-paper margin discussions: the same reader flow already used by
 * essays (Manifold-style inline notes + our forum threads), without owning the
 * paper layout. The parent renders it inside a `position: relative` wrapper
 * around the manuscript so gutter marks can line up with the text.
 */
export function PaperMargins({
  resourceId,
  title,
  article,
  wrapper,
  canWrite,
  isAuthenticated,
  loginRedirect,
  deepTopic = 0,
  deepQuote,
  showRail = false,
  onCountChange,
}: {
  resourceId: number
  title: string
  article: HTMLElement | null
  wrapper: HTMLElement | null
  canWrite: boolean
  isAuthenticated: boolean
  loginRedirect: string
  deepTopic?: number
  deepQuote?: string
  showRail?: boolean
  onCountChange?: (count: number) => void
}) {
  const navigate = useNavigate()
  const marginsQ = useWorkMargins(resourceId, true)
  const listed = marginsQ.data?.topics
  const deepQ = useMarginTopic(
    deepTopic,
    deepTopic > 0 && !!listed && !listed.some((topic) => topic.id === deepTopic),
  )
  const marginTopics = useMemo(() => {
    const list = listed ?? []
    const extra = deepQ.data
    if (extra && extra.paper_id === resourceId && !list.some((topic) => topic.id === extra.id)) {
      return [...list, extra]
    }
    return list
  }, [listed, deepQ.data, resourceId])
  const grouped = useMemo(() => topicsByPassage(marginTopics), [marginTopics])
  const marginCount = marginsQ.data?.total ?? 0
  const bodyReady = article !== null
  const workLang = article?.lang || detectLang(`${title} ${article?.textContent?.slice(0, 200) ?? ''}`)

  const [located, setLocated] = useState<string[]>([])
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [sheetKey, setSheetKey] = useState<string | null>(null)
  const [noteQuote, setNoteQuote] = useState('')
  const [composer, setComposer] = useState<{ open: boolean; passage: Passage | null; pick: boolean }>({
    open: false,
    passage: null,
    pick: false,
  })
  const [choices, setChoices] = useState<ParagraphChoice[]>([])
  const [draftPassage, setDraftPassage] = useState<Passage | null>(null)

  useEffect(() => {
    onCountChange?.(marginCount)
  }, [marginCount, onCountChange])

  const openComposer = useCallback(
    (passage: Passage | null, options?: { pick?: boolean }) => {
      if (!isAuthenticated) {
        void navigate({ to: '/login', search: { redirect: loginRedirect } })
        return
      }
      setSheetKey(null)
      setChoices(article ? paragraphChoices(article) : [])
      setComposer({ open: true, passage, pick: !!options?.pick })
    },
    [article, isAuthenticated, loginRedirect, navigate],
  )

  const onLocated = useCallback((keys: string[]) => {
    setLocated((prev) =>
      prev.length === keys.length && keys.every((key, index) => prev[index] === key) ? prev : keys,
    )
  }, [])
  const clearFocus = useCallback(() => setFocusKey(null), [])
  const scrollToMargins = useCallback((topicId?: number) => {
    const row = topicId
      ? document.querySelector<HTMLElement>(`[data-margin-whole="${topicId}"]`)
      : null
    ;(row ?? document.getElementById('margins'))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const [deepHandled, setDeepHandled] = useState(0)
  useEffect(() => {
    if (!deepTopic || deepHandled === deepTopic || !listed || !bodyReady) return
    const topic = marginTopics.find((item) => item.id === deepTopic)
    if (!topic) return
    const key = topic.passage?.quote ? (topicsByPassage([topic]).anchored[0]?.key ?? null) : null
    if (key && located.includes(key)) {
      setFocusKey(key)
      setDeepHandled(deepTopic)
      return
    }
    const timer = window.setTimeout(() => {
      scrollToMargins(topic.id)
      setDeepHandled(deepTopic)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [deepTopic, deepHandled, listed, marginTopics, bodyReady, located, scrollToMargins])

  if (!article) return null

  const rail = showRail && bodyReady && isAuthenticated

  return (
    <>
      <MarginLayer
        wrapper={wrapper}
        article={article}
        groups={grouped.anchored}
        activeKey={activeKey}
        onActivate={setActiveKey}
        onOpenGroup={setSheetKey}
        onCompose={openComposer}
        onSaveNoteQuote={(quote) => {
          setNoteQuote(quote)
          window.setTimeout(() => document.getElementById('private-notes')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
        }}
        draftPassage={draftPassage}
        canWrite={canWrite && bodyReady}
        showRail={rail}
        workLang={workLang}
        focusKey={focusKey}
        onFocused={clearFocus}
        onLocated={onLocated}
        deepQuote={deepQuote}
      />
      <MarginsSection
        groups={grouped.anchored}
        whole={grouped.whole}
        hidden={grouped.hidden}
        located={located}
        railShowsAnchored={rail}
        canWrite={canWrite && bodyReady}
        isAuthenticated={isAuthenticated}
        loading={marginsQ.isLoading}
        workLang={workLang}
        loginRedirect={loginRedirect}
        onCompose={openComposer}
        onShowPassage={setFocusKey}
        focusTopicId={deepTopic || null}
      />
      <MarginComposer
        open={composer.open}
        onOpenChange={(open) => setComposer((prev) => ({ ...prev, open }))}
        resourceId={resourceId}
        workTitle={title}
        workLang={workLang}
        initialPassage={composer.passage}
        startPicking={composer.pick}
        choices={choices}
        onPassageChange={setDraftPassage}
        onPublished={(topic: MarginTopic) => {
          const key = topic.passage?.quote
            ? (topicsByPassage([topic]).anchored[0]?.key ?? null)
            : null
          if (key) {
            setActiveKey(key)
            window.setTimeout(() => setFocusKey(key), 350)
          } else {
            window.setTimeout(() => scrollToMargins(topic.id), 350)
          }
        }}
      />
      <PrivateNotes resourceId={resourceId} isAuthenticated={isAuthenticated} loginRedirect={loginRedirect} incomingQuote={noteQuote} />
      <MarginThreadsSheet
        group={grouped.anchored.find((group) => group.key === sheetKey) ?? null}
        open={sheetKey !== null}
        onOpenChange={(open) => {
          if (!open) setSheetKey(null)
        }}
        canWrite={canWrite}
        workLang={workLang}
        onCompose={(passage) => openComposer(passage)}
      />
    </>
  )
}
