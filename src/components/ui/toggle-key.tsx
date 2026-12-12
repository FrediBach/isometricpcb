import type { ReactNode } from "react"
import { cn } from "cn"
import { Toggle as TogglePrimitive } from "radix-ui"

/** An empty pad fills in when the key is on. */
function ToggleKey({
  pressed,
  onPressedChange,
  children,
  className,
  title,
}: {
  pressed: boolean
  onPressedChange: (v: boolean) => void
  children: ReactNode
  className?: string
  title?: string
}) {
  return (
    <TogglePrimitive.Root
      pressed={pressed}
      title={title}
      onPressedChange={onPressedChange}
      className={cn(
        "group/key flex min-h-8 w-full items-center gap-2 rounded-md border bg-card px-2.5 py-1 text-left text-[13px] text-muted-foreground transition-colors outline-none select-none hover:border-input hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=on]:border-live/60 data-[state=on]:bg-live/10 data-[state=on]:text-foreground",
        className
      )}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full ring-1 ring-muted-foreground/70 transition-colors group-data-[state=on]/key:bg-live group-data-[state=on]/key:ring-live"
      />
      <span className="min-w-0 leading-tight break-words">{children}</span>
    </TogglePrimitive.Root>
  )
}

export { ToggleKey }
