import * as React from "react"

import { cn } from "@/lib/utils"

// 手机上的宽表：容器本来就能横向滚动，但**没有任何提示**。390px 屏上
// 用户只看到「标题 / 类型」两列，右边的状态、时间、操作像是被裁掉了，
// 于是以为页面坏了。这里在真的溢出时补一句滑动提示（不溢出就不显示），
// 让「可以滑」这件事被看见。
function Table({ className, ...props }: React.ComponentProps<"table">) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [overflowing, setOverflowing] = React.useState(false)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setOverflowing(el.scrollWidth - el.clientWidth > 2)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    window.addEventListener("resize", check)
    return () => {
      ro.disconnect()
      window.removeEventListener("resize", check)
    }
  }, [])

  function scrollWithKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
    const el = ref.current
    if (!el || !overflowing || event.target !== event.currentTarget) return
    const step = Math.max(80, Math.round(el.clientWidth * 0.8))
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let left: number | null = null
    if (event.key === 'ArrowRight') left = step
    else if (event.key === 'ArrowLeft') left = -step
    else if (event.key === 'Home') left = -el.scrollWidth
    else if (event.key === 'End') left = el.scrollWidth
    if (left === null) return
    event.preventDefault()
    el.scrollBy({ left, behavior: smooth ? 'smooth' : 'auto' })
  }

  return (
    <div data-slot="table-container" className="relative w-full">
      {/* 提示放在表格上方：放下面时，长表格要滑到最底才看得到，
          等于没有。 */}
      {overflowing ? (
        <p className="mb-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground lg:hidden">
          <span aria-hidden>⇠</span> 左右滑动查看全部列 <span aria-hidden>⇢</span>
        </p>
      ) : null}
      <div
        ref={ref}
        tabIndex={overflowing ? 0 : undefined}
        role={overflowing ? 'region' : undefined}
        aria-label={overflowing ? '表格，可左右滚动查看全部列' : undefined}
        onKeyDown={scrollWithKeyboard}
        className="w-full overflow-x-auto rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <table
          data-slot="table"
          className={cn("w-full caption-bottom text-sm", className)}
          {...props}
        />
      </div>
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
