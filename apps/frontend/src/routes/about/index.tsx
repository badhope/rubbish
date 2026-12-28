import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { Masthead } from '@/components/layout/masthead'
import { Emblem } from '@/sec6/emblem'
import { useLang } from '@/lib/i18n'
import { Blocks } from '@/sec6/copy/blocks'
import { copyOf, titled, type Block } from '@/sec6/copy/read'
import { SECTIONS, sectionName } from '@/sec6/sections'
import { SectionTile } from '@/sec6/shell/section-list'

export const Route = createFileRoute('/about/')({
  component: AboutPage,
})

/** The part that lists the six sections, one entry per section, in the order of the menu. */
function dimensions(blocks: readonly Block[]): { name: string; blocks: Block[] }[] {
  const out: { name: string; blocks: Block[] }[] = []
  for (const block of blocks) {
    if (block.kind === 'h3') out.push({ name: block.text, blocks: [] })
    else if (block.kind === 'p') {
      const bold = /^\*\*([^*]+)\*\*\s*([\s\S]*)$/.exec(block.text)
      if (bold) out.push({ name: bold[1], blocks: [{ kind: 'p', text: bold[2] }] })
      else out[out.length - 1]?.blocks.push(block)
    }
  }
  return out
}

function AboutPage() {
  const en = useLang() === 'en'
  const doc = copyOf('about', en)
  // Both documents open with the same short lines under the title; they belong to the board.
  const lines = en ? 1 : 3
  const board = doc.intro.slice(0, lines).filter((block): block is { kind: 'p'; text: string } => block.kind === 'p')
  const parts = doc.parts.map((part) => titled(part, en))
  const vision = parts[parts.length - 1]
  // The closing lines follow the last sentence of the vision.
  const cut = vision.blocks.findIndex((block) => block.kind === 'p' && /Every discovery begins with a question\./.test(block.text))
  const closing = vision.blocks.slice(cut)

  return (
    <div className="about-sec6" data-i18n-skip>
      <Masthead
        className="page-board"
        placeRow={false}
        title={doc.title}
        cover={<Emblem />}
      >
        <div className="board-lines">
          {board.filter((block) => block.text !== 'About us').map((block) => (
            <p key={block.text} lang={/^[A-Z*]/.test(block.text) ? 'en' : undefined}>{block.text.replace(/\*/g, '')}</p>
          ))}
        </div>
      </Masthead>

      <div className="essay-lead"><Blocks blocks={doc.intro.slice(lines)} /></div>

      {parts.map((part, index) => {
        const last = index === parts.length - 1
        const isDimensions = /Six Dimensions/.test(part.under ?? part.title)
        return (
          <section key={part.title} className="essay-part" aria-labelledby={`about-${index}`}>
            <h2 id={`about-${index}`}>{part.title}{part.under && <small lang="en">{part.under}</small>}</h2>
            {isDimensions ? (
              <ol className="dimensions">
                {dimensions(part.blocks).map((item, at) => {
                  const section = SECTIONS[at]
                  return (
                    <li key={item.name} data-hue={section.key}>
                      <Link to={section.to}>
                        <SectionTile section={section.key} />
                        <span className="dimension-words">
                          <strong>{item.name}</strong>
                          <Blocks blocks={item.blocks} />
                          <span className="dimension-go">{en ? `Go to ${section.en}` : `去${sectionName(section, false)}`}<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ol>
            ) : (
              <div className="essay-text"><Blocks blocks={last ? part.blocks.slice(0, cut) : part.blocks} /></div>
            )}
          </section>
        )
      })}

      <section className="essay-close" aria-label={en ? 'Closing lines' : '结尾'}>
        <Blocks blocks={closing} />
      </section>

      <section className="essay-facts" aria-labelledby="about-facts">
        <h2 id="about-facts">{en ? 'Contact and practical facts' : '联系与说明'}</h2>
        <dl>
          <div><dt>{en ? 'Write to us' : '写信给我们'}</dt><dd><a href="mailto:info@rubbishasci.cn">info@rubbishasci.cn</a><span>{en ? 'Copyright, privacy, reports and appeals' : '版权、隐私、举报与申诉'}</span></dd></div>
          <div><dt>{en ? 'What a place here means' : '站内位置说明什么'}</dt><dd>{en ? 'Numbers locate a work. Picks, rankings and levels are not academic assessment, and nothing here replaces formal publication.' : '编号只用来定位。精选、热度和档位都不是学术评价，也不能代替正式发表材料。'}</dd></div>
          <div><dt>{en ? 'Rules' : '规则'}</dt><dd><Link to="/guidelines">{en ? 'Platform guidelines' : '平台指南'}</Link><Link to="/guide" search={{ tab: 'policies' }}>{en ? 'Boundaries and enforcement' : '边界与处理'}</Link></dd></div>
          <div><dt>{en ? 'Hosting' : '访问与托管'}</dt><dd>{en ? 'A server and a domain in Hong Kong' : '香港服务器与香港域名'}</dd></div>
          <div><dt>{en ? 'Where Rubbish came from' : 'Rubbish 的来历'}</dt><dd><Link to="/about/rubbish">{en ? 'The earlier About page (in Chinese)' : '原来的“关于 Rubbish”'}</Link></dd></div>
        </dl>
      </section>
    </div>
  )
}
