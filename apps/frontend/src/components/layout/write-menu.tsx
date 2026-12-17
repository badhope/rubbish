import { Link } from '@tanstack/react-router'
import { PenLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** 全站唯一创作入口：不再先让用户选“论坛/问题/作品”，统一进入 /write。 */
export function WriteMenu({ className }: { className?: string }) {
  const lang = useLang()
  return (
    <Button variant="ghost" size="sm" className={cn('gap-1.5', className)} asChild>
      <Link to="/write">
        <PenLine className="h-3.5 w-3.5" />
        {lang === 'en' ? 'Write' : '创作'}
      </Link>
    </Button>
  )
}
