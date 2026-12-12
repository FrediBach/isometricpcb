import type { ReactNode } from "react"
import { cn } from "cn"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"

export type SegmentedItem<T extends string> = {
  value: T
  label: ReactNode
  /** Accessible name when the label is only an icon or abbreviation. */
  title?: string
}

/** A bank of switches with one position always selected. */
function Segmented<T extends string>({
  value,
  onValueChange,
  items,
  className,
  "aria-label": ariaLabel,
}: {
  value: T
  onValueChange: (v: T) => void
  items: SegmentedItem<T>[]
  className?: string
  "aria-label": string
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onValueChange(v as T)}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex h-9 items-stretch gap-0.5 rounded-lg border bg-muted p-0.5",
        className
      )}
    >
      {items.map((item) => (
        <ToggleGroupPrimitive.Item
          key={item.value}
          value={item.value}
          aria-label={item.title}
          title={item.title}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-sm px-2 text-[12px] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:bg-card/60 hover:text-foreground focus-visible:z-10 focus-visible:ring-3 focus-visible:ring-ring/60 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground dark:data-[state=on]:bg-live [&_svg]:size-3.5 [&_svg]:shrink-0"
        >
          {item.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  )
}

export { Segmented }
