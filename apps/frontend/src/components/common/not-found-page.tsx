import { Link, useLocation } from '@tanstack/react-router'
import { BookOpen, Home, MessagesSquare } from 'lucide-react'
import { CoreSample } from '@/components/common/core-sample'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/i18n'
import { placeLabel, placeOf } from '@/lib/places'

/**
 * 全站 404：在壳层内渲染（保留导航），说清楚发生了什么，再给出这一层最近的去处。
 * 地址的第一段还认得出版块时（/forum/9999、/catalog/abc），先指回那个版块。
 */
export function NotFoundPage() {
  const pathname = useLocation({ select: (s) => s.pathname })
  const lang = useLang()
  const place = placeOf(pathname)
  const near = place && place.key !== 'home' && place.key !== 'site' ? place : undefined
  const en = lang === 'en'
  return (
    <>
      <PageHeader
        title={en ? 'Nothing at this address' : '这个地址下面是空的'}
        description={
          en
            ? 'The link may be mistyped or out of date, or the page has been folded away.'
            : '链接可能拼错了、过期了，或者这一页已经收起。'
        }
      />
      <div className="state-panel state-strata">
        <CoreSample kind="missing" />
        <div className="min-w-0">
          <p className="state-title text-base font-medium">
            {en ? 'Error 404' : '404 · 没有这一页'}
            <code className="ml-2 break-all text-xs font-normal text-muted-foreground">{pathname}</code>
          </p>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {near
              ? en
                ? `The address still points into ${placeLabel(near, lang)}. Start there, or search for what you remember.`
                : `这个地址还在「${placeLabel(near, lang)}」这一层里。可以从那里找起，或者用检索输入你记得的词。`
              : en
                ? 'Go home, browse the works, or search for a word you remember.'
                : '回首页，去作品里翻一翻，或者用检索输入你记得的词。'}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {near && (
              <Button asChild>
                <Link to={near.to}>{en ? `Open ${placeLabel(near, lang)}` : `去${placeLabel(near, lang)}`}</Link>
              </Button>
            )}
            <Button asChild variant={near ? 'outline' : 'default'}>
              <Link to="/">
                <Home className="h-4 w-4" />
                {en ? 'Home' : '回首页'}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/catalog">
                <BookOpen className="h-4 w-4" />
                {en ? 'Works' : '去作品'}
              </Link>
            </Button>
            {near?.key !== 'community' && (
              <Button asChild variant="ghost">
                <Link to="/forum">
                  <MessagesSquare className="h-4 w-4" />
                  {en ? 'Community' : '去社区'}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
