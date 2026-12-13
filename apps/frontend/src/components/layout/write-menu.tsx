import { Link } from '@tanstack/react-router'
import { ChevronDown, CircleHelp, MessagesSquare, PenLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useLang } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/**
 * One write entry, two destinations. The old header had a single "写一篇"
 * button that silently assumed longform; short posts lived one route away.
 */
export function WriteMenu({ className }: { className?: string }) {
  const lang = useLang()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn('gap-1.5', className)}>
          <PenLine className="h-3.5 w-3.5" />
          {lang === 'en' ? 'Submit' : '投稿'}
          <ChevronDown className="h-3 w-3 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          写点什么
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/submissions/new" className="flex items-start gap-2.5 py-2">
            <PenLine className="mt-0.5 h-4 w-4 text-primary" />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">写作品</span>
              <span className="text-xs leading-5 text-muted-foreground">
                长文、随笔、小说。写完进入互评。
              </span>
            </span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link
            to="/forum"
            search={{ compose: 1, kind: 'question' }}
            className="flex items-start gap-2.5 py-2"
          >
            <CircleHelp className="mt-0.5 h-4 w-4 text-primary" />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">问一个问题</span>
              <span className="text-xs leading-5 text-muted-foreground">
                一句话就行；问题可以等别人回答。
              </span>
            </span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/forum" search={{ compose: 1 }} className="flex items-start gap-2.5 py-2">
            <MessagesSquare className="mt-0.5 h-4 w-4 text-primary" />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">发主题帖</span>
              <span className="text-xs leading-5 text-muted-foreground">
                半句话、一个观察，或找人组队。
              </span>
            </span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
