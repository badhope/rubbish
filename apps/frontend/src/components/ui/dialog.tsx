import * as React from "react"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  mobileFullscreen = false,
  mobilePadding = '1rem',
  style,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  /** 手机端铺满整个可视视口（不再使用底部卡片/圆角），适合长内容、预览和重任务。 */
  mobileFullscreen?: boolean
  /** 手机全屏模式下的内边距，默认 1rem；自带 p-0 布局的弹窗可传 0。 */
  mobilePadding?: string | number
}) {
  const [visibleViewport, setVisibleViewport] = React.useState<{
    height: number
    offsetTop: number
    layoutHeight: number
  } | null>(null)
  const [isMobileSheet, setIsMobileSheet] = React.useState(false)

  React.useEffect(() => {
    // 部分内嵌 WebView / 测试环境没有 matchMedia，降级按窗口宽度判断，避免整个弹窗崩掉。
    if (typeof window.matchMedia !== 'function') {
      const syncWidth = () => setIsMobileSheet(window.innerWidth < 640)
      syncWidth()
      window.addEventListener('resize', syncWidth)
      return () => window.removeEventListener('resize', syncWidth)
    }
    const mq = window.matchMedia('(max-width: 639px)')
    const sync = () => setIsMobileSheet(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // 手机键盘弹出时，100dvh 仍然按整个布局视口算，弹窗底部会被键盘吃掉。
  // 用 visualViewport 把弹窗压回键盘上方的可见区域；桌面端不改变原有尺寸。
  React.useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const sync = () => {
      setVisibleViewport((current) => {
        const layoutHeight = Math.max(current?.layoutHeight ?? window.innerHeight, vv.height)
        return { height: vv.height, offsetTop: vv.offsetTop, layoutHeight }
      })
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
    }
  }, [])

  const keyboardOpen = Boolean(
    visibleViewport && visibleViewport.layoutHeight - visibleViewport.height > 120,
  )
  const fullscreenMobile = mobileFullscreen && isMobileSheet
  const fullscreenCssVars = fullscreenMobile
    ? ({
        '--dialog-mobile-top': keyboardOpen && visibleViewport ? `${visibleViewport.offsetTop}px` : '0px',
        '--dialog-mobile-height':
          keyboardOpen && visibleViewport
            ? `${Math.max(260, visibleViewport.height)}px`
            : '100dvh',
        '--dialog-mobile-padding':
          typeof mobilePadding === 'number' ? `${mobilePadding}px` : mobilePadding,
      } as React.CSSProperties)
    : undefined
  const viewportStyle = fullscreenMobile
    ? fullscreenCssVars
    : isMobileSheet
      ? {
          top: 'auto' as const,
          left: 12,
          right: 12,
          bottom:
            keyboardOpen && visibleViewport
              ? Math.max(12, (window.innerHeight - visibleViewport.height - visibleViewport.offsetTop) + 12)
              : 'calc(12px + env(safe-area-inset-bottom))',
          transform: 'none' as const,
          translate: 'none' as const,
          maxHeight: keyboardOpen && visibleViewport ? Math.max(260, visibleViewport.height - 24) : '82dvh',
        }
      : keyboardOpen && visibleViewport
        ? {
            top: visibleViewport.offsetTop + visibleViewport.height / 2,
            maxHeight: Math.max(260, visibleViewport.height - 24),
          }
        : undefined

  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "app-dialog-card fixed top-[50dvh] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] grid-cols-1 break-words translate-x-[-50%] translate-y-[-50%] gap-4 overflow-x-hidden overflow-y-auto rounded-lg border bg-background p-6 shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg",
          fullscreenMobile && "app-dialog-mobile-fullscreen",
          className
        )}
        style={{ ...viewportStyle, ...style }}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 pr-8 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("break-words text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
