'use client'

import { NumberField } from '@/components/arc/number-field/number-field'
import { Slider } from '@/components/arc/slider/slider'
import { positionOf, trackOf, valueAt, type SliderScale } from '@/lib/alerts/slider-scales'

/**
 * A value to drag and to type: the number field takes any value, the slider
 * beside it takes the common ones and pins at its end for anything past it.
 * Both carry the same name, so a screen reader hears one control twice over.
 */
export function ValueSlider({
  label,
  value,
  onValueChange,
  scale,
  suffix,
  min = 0,
  max = 100000,
  fieldWidth = 'w-40',
  decimals = 1,
}: {
  label: string
  value: number
  onValueChange: (value: number) => void
  scale: SliderScale
  suffix?: string
  /** What the number field accepts, which may be well past the slider. */
  min?: number
  max?: number
  fieldWidth?: string
  decimals?: number
}) {
  const track = trackOf(scale)
  const position = positionOf(scale, value)
  const text = (at: number) => `${at === position ? value : valueAt(scale, at)}${suffix ?? ''}`

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      <div className={`${fieldWidth} shrink-0`}>
        <NumberField label={label} suffix={suffix} min={min} max={max} step={1} formatOptions={{ maximumFractionDigits: decimals }} value={value} onValueChange={onValueChange} />
      </div>
      <div className="min-w-44 flex-1">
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
    </div>
  )
}
