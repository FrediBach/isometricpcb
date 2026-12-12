import * as React from "react"
import { cn } from "cn"
import { Slider as SliderPrimitive } from "radix-ui"

/** A trace with a printed scale and a round pad to set the value. */
function Slider({
  className,
  ticks = 10,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-valuetext": ariaValueText,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & { ticks?: number }) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn(
        "group/slider relative flex h-6 w-full touch-none items-center select-none data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      {/* Radix keeps the pad inside the track. Inset the ticks by its radius. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-[6px] top-1/2 mt-[7px] flex h-[5px] justify-between"
      >
        {Array.from({ length: ticks + 1 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "w-px bg-input",
              i === 0 || i === ticks || i * 2 === ticks ? "h-[5px]" : "h-[3px]"
            )}
          />
        ))}
      </span>
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative h-0.5 grow rounded-full bg-input/65"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute h-full rounded-full bg-primary"
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-valuetext={ariaValueText}
        className="relative block size-3 shrink-0 rounded-full border-[3px] border-primary bg-card ring-ring/25 transition-[background-color,box-shadow] outline-none after:absolute after:-inset-3 group-hover/slider:ring-4 focus-visible:bg-contact focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-contact"
      />
    </SliderPrimitive.Root>
  )
}

export { Slider }
