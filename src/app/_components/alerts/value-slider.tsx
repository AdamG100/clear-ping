'use client'

import { NumberField } from '@/components/arc/number-field/number-field'
import { Slider } from '@/components/arc/slider/slider'
import { positionOf, trackOf, valueAt, type SliderScale } from '@/lib/alerts/slider-scales'

/** The width every number field in the condition builder has, so they line up from one row to the next. */
const FIELD_WIDTH = 'w-48'

/**
 * A value to type and, when it has a scale, to drag: the number field takes any
 * value, the slider beside it takes the common ones and rests at its end for
 * anything past it. Both carry the same name. Every pair is laid out here, the
 * slider centred on the box and the same gap everywhere, so they cannot drift.
 * A pair that does not fit side by side stacks, the slider under the box.
 */
export function ValueSlider({
  label,
  hint,
  value,
  onValueChange,
  scale,
  suffix,
  min = 0,
  max = 100000,
  decimals = 1,
}: {
  label: string
  /** One short line under the pair. */
  hint?: string
  value: number
  onValueChange: (value: number) => void
  /** Left out for a field with no slider. */
  scale?: SliderScale
  suffix?: string
  /** What the number field accepts, which may be well past the slider. */
  min?: number
  max?: number
  decimals?: number
}) {
  const track = scale ? trackOf(scale) : null
  const position = scale ? positionOf(scale, value) : 0
  const text = (at: number) => `${scale && at !== position ? valueAt(scale, at) : value}${suffix ?? ''}`

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className={`${FIELD_WIDTH} shrink-0`}>
          <NumberField label={label} suffix={suffix} min={min} max={max} step={1} formatOptions={{ maximumFractionDigits: decimals }} value={value} onValueChange={onValueChange} />
        </div>
        {scale && track && (
          <div className="flex h-11 min-w-44 flex-1 items-center">
            <Slider
              label={label}
              hideLabel
              showValue={false}
              value={position}
              min={track.min}
              max={track.max}
              step={track.step}
              format={text}
              onValueChange={next => {
                if (next !== position) onValueChange(valueAt(scale, next))
              }}
            />
          </div>
        )}
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
