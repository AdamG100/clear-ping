/**
 * A week of listings as seven small bars, one for each day, and the total
 * beside them: how many of the check's addresses a list had on each day. A
 * custom drawing, as the charts are: at this size the shape is the information.
 */

const BAR = 5
const GAP = 2
const HEIGHT = 20

export function BlacklistWeek({ days, name }: { days: number[]; name: string }) {
  const total = days.reduce((sum, count) => sum + count, 0)
  const peak = Math.max(1, ...days)
  const width = days.length * BAR + (days.length - 1) * GAP
  return (
    <span className="inline-flex items-center gap-2" title={`${name}: ${total === 0 ? 'not listed' : `${total} in all`} over the last ${days.length} days`}>
      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={`${name}, last ${days.length} days: ${days.join(', ')}`}>
        {days.map((count, index) => {
          const height = count === 0 ? 2 : Math.max(4, Math.round((count / peak) * HEIGHT))
          return (
            <rect
              key={index}
              x={index * (BAR + GAP)}
              y={HEIGHT - height}
              width={BAR}
              height={height}
              rx={1.5}
              fill={count === 0 ? 'var(--border)' : 'var(--danger)'}
            />
          )
        })}
      </svg>
      <span className="text-xs tabular-nums text-muted-foreground">{total}</span>
    </span>
  )
}
