import { useRef } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { Masthead } from '@/components/layout/masthead'
import { Sphere } from '@/sec6/sphere/sphere'
import { useLang } from '@/lib/i18n'
import { Blocks } from '@/sec6/copy/blocks'
import { copyOf, titled, type Block } from '@/sec6/copy/read'
import { SECTIONS, sectionName, type SectionKey } from '@/sec6/sections'
import { SectionTile } from '@/sec6/shell/section-list'

interface GuidelinesSearch { section?: SectionKey; from?: string }

const KEYS = new Set<string>(SECTIONS.map((section) => section.key))

export const Route = createFileRoute('/guidelines')({
  validateSearch: (search: Record<string, unknown>): GuidelinesSearch => ({
    ...(typeof search.section === 'string' && KEYS.has(search.section) ? { section: search.section as SectionKey } : {}),
    // Only a path on this site; "//elsewhere" and full addresses are dropped.
    ...(typeof search.from === 'string' && /^\/(?![/\\])/.test(search.from) ? { from: search.from } : {}),
  }),
  component: GuidelinesPage,
})

/** Splits "Content Guidelines" into what comes before the first section and one block list per section. */
function bySection(blocks: readonly Block[]) {
  const groups: { name: string; zh: string | null; blocks: Block[] }[] = []
  for (const block of blocks) {
    if (block.kind === 'h3') groups.push({ name: block.text, zh: null, blocks: [] })
    else {
      const group = groups[groups.length - 1]
      if (!group) continue
      // The Chinese document puts the section's Chinese name on the line after the English one.
      if (group.blocks.length === 0 && group.zh === null && block.kind === 'p' && block.text.length <= 8) group.zh = block.text
      else group.blocks.push(block)
    }
  }
  return groups
}

function GuidelinesPage() {
  const en = useLang() === 'en'
  const { section: wanted, from } = Route.useSearch()
  const doc = copyOf('guidelines', en)
  const lines = doc.intro.slice(0, en ? 1 : 3).filter((block): block is { kind: 'p'; text: string } => block.kind === 'p')
  const intro = doc.intro.slice(en ? 1 : 3)
  const parts = doc.parts.map((part, index) => {
    const { title, under, blocks } = titled(part, en)
    const number = /^(\d\d)\s*\/?\s*/.exec(part.heading)?.[1] ?? null
    const strip = (text: string) => text.replace(/^\d\d\s*\/?\s*/, '')
    return { id: number ? `rule-${number}` : 'commitment', number, title: strip(title), under: under && strip(under), blocks, index }
  })
  const details = useRef<HTMLDetailsElement>(null)

  const contents = (
    <ol>
      {parts.map((part) => (
        <li key={part.id}>
          <a href={`#${part.id}`} onClick={() => details.current?.removeAttribute('open')}>
            <span aria-hidden="true">{part.number ?? '＊'}</span>{part.title}
          </a>
        </li>
      ))}
    </ol>
  )

  return (
    <div className="guidelines" data-i18n-skip>
      <Masthead className="page-board" placeRow={false} title={doc.title}
        back={from ? <a href={from} className="masthead-back"><ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />{en ? 'Back to your work' : '回到你的稿子'}</a> : undefined}
        cover={<Sphere focus={null} eager />}>
        <div className="board-lines">
          {lines.filter((block) => block.text !== 'Platform guidelines').map((block) => <p key={block.text} lang={/^[A-Z*]/.test(block.text) ? 'en' : undefined}>{block.text.replace(/\*/g, '')}</p>)}
        </div>
      </Masthead>

      <div className="guidelines-grid">
        <aside>
          <nav className="contents-side" aria-label={en ? 'Contents' : '目录'}><p>{en ? 'Contents' : '目录'}</p>{contents}</nav>
          <details ref={details} className="contents-fold">
            <summary>{en ? 'Contents' : '目录'}<ChevronDown className="h-4 w-4" aria-hidden="true" /></summary>
            <nav aria-label={en ? 'Contents' : '目录'}>{contents}</nav>
          </details>
        </aside>

        <div className="guidelines-text">
          <div className="rule-intro"><Blocks blocks={intro} /></div>

          <div className="find-rules">
            <h2>{en ? 'Where are you publishing?' : '你要发到哪一栏？'}</h2>
            <ul>
              {SECTIONS.map((section) => (
                <li key={section.key} data-hue={section.key}>
                  <Link to="/guidelines" search={{ section: section.key, ...(from ? { from } : {}) }} hash={`rules-${section.key}`} replace
                    activeOptions={{ exact: true }} aria-current={wanted === section.key ? 'true' : undefined}>
                    <SectionTile section={section.key} />{sectionName(section, en)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {parts.map((part) => (
            <section key={part.id} id={part.id} className="rule" aria-labelledby={`${part.id}-title`}>
              <h2 id={`${part.id}-title`}>
                {part.number && <span className="rule-number" aria-hidden="true">{part.number}</span>}
                <span>{part.title}{part.under && <small lang="en">{part.under}</small>}</span>
              </h2>
              {part.number === '02' ? (
                <ol className="rule-sections">
                  {bySection(part.blocks).map((group, at) => {
                    const section = SECTIONS[at]
                    const here = wanted === section.key
                    return (
                      <li key={section.key} id={`rules-${section.key}`} data-hue={section.key} data-here={here ? '' : undefined}>
                        <h3><SectionTile section={section.key} /><span>{group.zh ?? group.name}{group.zh && <small lang="en">{group.name}</small>}</span></h3>
                        <Blocks blocks={group.blocks} />
                        <p className="rule-go">
                          <Link to={section.to}>{en ? `Open ${section.en}` : `去${section.zh}`}</Link>
                          {from ? <a href={from}>{en ? 'Back to your work' : '回到你的稿子'}</a> : section.key !== 'ailab' && <Link to="/write">{en ? 'Start writing' : '开始写'}</Link>}
                        </p>
                      </li>
                    )
                  })}
                </ol>
              ) : <Blocks blocks={part.blocks} />}
            </section>
          ))}

          <nav className="rule-more" aria-label={en ? 'Help, terms and account' : '帮助、条款与账号'}>
            <h2>{en ? 'Help, terms and account' : '帮助、条款与账号'}</h2>
            <ul>
              <li><Link to="/guide" search={{ tab: 'start' }}>{en ? 'Help' : '使用帮助'}</Link></li>
              <li><Link to="/guide" search={{ tab: 'policies' }}>{en ? 'Boundaries and enforcement' : '边界与处理'}</Link></li>
              <li><Link to="/privacy">{en ? 'Privacy policy' : '隐私政策'}</Link></li>
              <li><Link to="/privacy" hash="agreement">{en ? 'User agreement' : '用户协议'}</Link></li>
              <li><Link to="/appeals">{en ? 'Appeals' : '申诉与申请'}</Link></li>
              <li><Link to="/me">{en ? 'Your account' : '我的账号'}</Link></li>
            </ul>
            <p>{en ? 'These guidelines do not change the site’s existing terms of use.' : '平台指南不改变站点现有的使用条款。'}</p>
          </nav>
        </div>
      </div>
    </div>
  )
}
