'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import type { DataPoint } from '@/types/probe'
import { PACKET_LOSS_BANDS, LOSS_NOISE_FLOOR, lossBandIndex } from '@/lib/charts/packet-loss-colors'
import { timeTicks } from '@/lib/charts/time-ticks'
import {
  LATENCY_STEPS,
  columnCount,
  columnsForReadings,
  readingSpacing,
  foldIntoColumns,
  latencyBounds,
  latencyStep,
  worstFirst,
  type HeatCell,
} from '@/lib/charts/probe-heatmap'
import { formatInZone } from '@/lib/time-zone'
import { cn } from '@/lib/utils'
import styles from './probe-heatmap.module.css'

export interface HeatmapProbe {
  id: string
  name: string
  /** Probe name when a group shows multiple sources for a monitor. */
  source?: string
  points: DataPoint[]
  /** Median response time over the period, for ordering. */
  median: number | null
  /** Mean loss over the period, 0 to 100, for ordering. */
  loss: number
  /** Whether the probe is working now, for the dot beside its name. Left out for no dot. */
  online?: boolean
}

const ms = (value: number) => `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`
const lossText = (value: number) => `${value === 0 ? 0 : value < 10 ? value.toFixed(1) : Math.round(value)}%`
const clockTime = (time: number) => formatInZone(time, 'en-US', { hour: '2-digit', minute: '2-digit' })
const cellTime = (time: number) =>
  formatInZone(time, 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

interface Active {
  row: number
  col: number
}

/**
 * One row per probe and one square per stretch of time: how fast each probe
 * got its replies, as the strength of the blue, and where packets were lost,
 * as a ring in the colour of the loss band. Worst probes first. Built in the
 * manner of Arc's activity heatmap (its tints, tooltip and reveal), but over
 * probes and time rather than days and weekdays.
 */
export function ProbeHeatmap({
  probes,
  start,
  end,
  lossLabel,
  itemWord = 'probe',
  onSelectProbe,
  mask = text => text,
}: {
  probes: HeatmapProbe[]
  start: number
  end: number
  /** What loss is called here: "Packet loss", "Failed". */
  lossLabel: string
  /** What each row represents in the accessible label: "probe" or "monitor". */
  itemWord?: string
  /** A row's name or a square was clicked. */
  onSelectProbe: (id: string) => void
  /** Hides what a name gives away, where the viewer has asked for that. */
  mask?: (text: string) => string
}) {
  const uid = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(720)
  const [reveal, setReveal] = useState<'hidden' | 'revealing'>('hidden')
  const [active, setActive] = useState<Active | null>(null)
  // Where the bubble sits is kept while it is closed, so it opens where it is needed instead of gliding in from a corner.
  const [tip, setTip] = useState<{ x: number; y: number; shift: string; glide: boolean; row: number; col: number }>({ x: 0, y: 0, shift: "-50%", glide: false, row: 0, col: 0 })
  const [open, setOpen] = useState(false)
  const openRef = useRef(false)
  const hide = useCallback(() => {
    openRef.current = false
    setOpen(false)
    setActive(null)
  }, [])

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width))
    observer.observe(root)
    setWidth(root.clientWidth)
    return () => observer.disconnect()
  }, [])

  // The wave starts once, a frame after the first paint.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setReveal('revealing'))
    return () => cancelAnimationFrame(frame)
  }, [])

  const spacing = useMemo(() => {
    const each = probes
      .flatMap(probe => {
        const own = readingSpacing(probe.points.map(point => point.timestamp.getTime()))
        return own === null ? [] : [own]
      })
      .sort((x, y) => x - y)
    return each.length === 0 ? null : each[Math.floor(each.length / 2)]
  }, [probes])
  const columns = columnsForReadings(columnCount(width - 140), end - start, spacing)

  const rows = useMemo(() => {
    const folded = worstFirst(
      probes.map(probe => ({
        probe,
        summary: { loss: probe.loss, median: probe.median },
        cells: foldIntoColumns(
          probe.points.map(point => ({
            time: point.timestamp.getTime(),
            latency: point.latency,
            loss: point.packetLoss,
            samples: point.sampleCount,
            min: point.minLatency ?? null,
            max: point.maxLatency ?? null,
          })),
          start,
          end,
          columns
        ),
      }))
    )
    return folded
  }, [probes, start, end, columns])

  const bounds = useMemo(() => latencyBounds(rows.flatMap(row => row.cells)), [rows])
  const columnMs = (end - start) / columns
  const ticks = useMemo(() => timeTicks(start, end, Math.max(200, width - 140)), [start, end, width])

  const describe = useCallback(
    (row: number, col: number) => {
      const entry = rows[row]
      const cell: HeatCell | undefined = entry?.cells[col]
      if (!entry || !cell) return null
      const from = start + col * columnMs
      const name = mask([entry.probe.name, entry.probe.source].filter(Boolean).join(' · '))
      const time = `${cellTime(from)} to ${clockTime(from + columnMs)}`
      const response =
        cell.samples === 0 ? 'No readings' : cell.latency === null ? 'No reply' : `${ms(cell.latency)} average`
      const range = cell.min !== null && cell.max !== null && cell.max > cell.min ? `${ms(cell.min)} to ${ms(cell.max)}` : null
      const usual = entry.probe.median !== null ? ms(entry.probe.median) : null
      const band = cell.loss !== null && cell.loss > LOSS_NOISE_FLOOR ? PACKET_LOSS_BANDS[lossBandIndex(cell.loss)] : null
      const loss = cell.loss === null || cell.samples === 0 ? null : `${lossText(cell.loss)}${band ? ` · ${band.label}` : ''}`
      const level = cell.latency !== null && bounds ? latencyStep(cell.latency, bounds) : null
      const readings = `${cell.samples} ${cell.samples === 1 ? 'reading' : 'readings'}`
      return { name, online: entry.probe.online, time, response, range, usual, level, loss, band, readings }
    },
    [rows, start, columnMs, mask, bounds]
  )

  const place = useCallback((cell: Element | null) => {
    const root = rootRef.current
    if (!root || !cell) return hide()
    const box = cell.getBoundingClientRect()
    const rootBox = root.getBoundingClientRect()
    const x = box.left - rootBox.left + box.width / 2
    // Near an edge the bubble hangs to one side; one fixed shift each way, so it does not hop as the pointer moves.
    const shift = x < 150 ? '-14%' : x > rootBox.width - 150 ? '-86%' : '-50%'
    setTip({ x, y: box.top - rootBox.top, shift, glide: openRef.current, row: Number((cell as HTMLElement).dataset.r), col: Number((cell as HTMLElement).dataset.c) })
    openRef.current = true
    setOpen(true)
  }, [hide])

  const pointerOver = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const cell = target.closest<HTMLElement>('[data-r]')
    // The gaps between squares keep the bubble where it is; only leaving the grid, a name or an empty square closes it.
    if (!cell) {
      if (target.closest('button')) hide()
      return
    }
    if (cell.hasAttribute('data-empty')) return hide()
    setActive({ row: Number(cell.dataset.r), col: Number(cell.dataset.c) })
    place(cell)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    const here = active ?? { row: 0, col: 0 }
    const move: Record<string, Active> = {
      ArrowRight: { row: here.row, col: Math.min(columns - 1, here.col + 1) },
      ArrowLeft: { row: here.row, col: Math.max(0, here.col - 1) },
      ArrowDown: { row: Math.min(rows.length - 1, here.row + 1), col: here.col },
      ArrowUp: { row: Math.max(0, here.row - 1), col: here.col },
      Home: { row: here.row, col: 0 },
      End: { row: here.row, col: columns - 1 },
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (active && rows[active.row]) {
        event.preventDefault()
        onSelectProbe(rows[active.row].probe.id)
      }
      return
    }
    if (event.key === 'Escape') {
      hide()
      return
    }
    const next = move[event.key]
    if (!next) return
    event.preventDefault()
    setActive(next)
    place(canvasRef.current?.querySelector(`[data-r="${next.row}"][data-c="${next.col}"]`) ?? null)
  }

  const shown = describe(tip.row, tip.col)
  const dotClass = (online: boolean) => (online ? 'bg-success' : 'bg-destructive')

  return (
    <div ref={rootRef} className={styles.root}>
      <div className={styles.scroller}>
        <div
          ref={canvasRef}
          className={styles.canvas}
          data-reveal={reveal}
          role="group"
          aria-label={`Response time and ${lossLabel.toLowerCase()} of each ${itemWord} over time. Arrow keys move between squares, Enter shows that ${itemWord}.`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={event => {
            if (event.target === event.currentTarget) {
              hide()
            }
          }}
          onPointerOver={pointerOver}
          onPointerLeave={() => {
            hide()
          }}
          style={{ '--cols': columns } as CSSProperties}
        >
          {rows.map(({ probe, cells }, r) => (
            <div key={probe.id} className={styles.row}>
              <button type="button" className={styles.label} title={mask([probe.name, probe.source].filter(Boolean).join(' · '))} onClick={() => onSelectProbe(probe.id)}>
                {probe.online !== undefined && <span className={cn(styles.dot, dotClass(probe.online))} aria-hidden />}
                <span className="grid min-w-0">
                  <span className={styles.name}>{mask(probe.name)}</span>
                  {probe.source && <span className="truncate text-[11px] text-muted-foreground">{mask(probe.source)}</span>}
                </span>
              </button>
              <div className={styles.cells}>
                {cells.map((cell, c) => {
                  const empty = cell.samples === 0
                  const level = cell.latency !== null && bounds ? latencyStep(cell.latency, bounds) : 0
                  const ringed = cell.loss !== null && cell.loss > LOSS_NOISE_FLOOR
                  return (
                    <span
                      key={c}
                      id={`${uid}-${r}-${c}`}
                      className={styles.cell}
                      data-r={r}
                      data-c={c}
                      data-level={level}
                      data-empty={empty ? '' : undefined}
                      data-ring={ringed ? '' : undefined}
                      data-active={active?.row === r && active.col === c ? '' : undefined}
                      onClick={empty ? undefined : () => onSelectProbe(probe.id)}
                      style={
                        {
                          '--delay': `${Math.min(160, (r + c) * 5)}ms`,
                          ...(ringed ? { '--ring': PACKET_LOSS_BANDS[lossBandIndex(cell.loss!)].cssVar } : {}),
                        } as CSSProperties
                      }
                    />
                  )
                })}
              </div>
            </div>
          ))}
          <div className={styles.row} aria-hidden>
            <span />
            <div className={styles.axis}>
              {ticks.filter(tick => (tick.time - start) / (end - start) < 0.94).map(tick => (
                <span key={tick.time} className={styles.tick} style={{ left: `${((tick.time - start) / (end - start)) * 100}%` }}>
                  {tick.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className={styles.legend}>
        <span className={styles.scale}>
          <span>Faster</span>
          <span className={styles.swatches} aria-hidden>
            {Array.from({ length: LATENCY_STEPS }, (_, level) => (
              <span key={level} className={styles.swatch} data-level={level} />
            ))}
          </span>
          <span>Slower</span>
          {bounds && (
            <span className={styles.mono}>
              {ms(bounds.min)} to {ms(bounds.max)}
            </span>
          )}
        </span>
        <span className={styles.scale}>
          <span>{lossLabel}:</span>
        </span>
        {PACKET_LOSS_BANDS.slice(1).map(band => (
          <span key={band.label} className={styles.ringKey} style={{ '--ring': band.cssVar } as CSSProperties}>
            <span className={styles.ringSwatch} aria-hidden />
            <span>
              {band.label} <span className={styles.mono}>{band.range}</span>
            </span>
          </span>
        ))}
        <span className={styles.ringKey}>
          <span className={`${styles.swatch} ${styles.emptySwatch}`} aria-hidden />
          <span>No readings</span>
        </span>
      </div>

      <div
        className={styles.tip}
        data-open={open && shown ? '' : undefined}
        data-glide={tip.glide ? '' : undefined}
        style={{ transform: `translate(${tip.x}px, ${tip.y}px)`, '--shift': tip.shift } as CSSProperties}
        aria-hidden
      >
        {shown && (
          <span className={styles.bubble}>
            <span className={styles.tipHead}>
              {shown.online !== undefined && <span className={cn(styles.dot, dotClass(shown.online))} />}
              <span className={styles.tipPrimary}>{shown.name}</span>
            </span>
            <span className={styles.tipSecondary}>{shown.time}</span>
            <span className={styles.tipRows}>
              <span className={styles.tipKey}>
                <span className={styles.tipSwatch} data-level={shown.level ?? undefined} data-none={shown.level === null ? '' : undefined} />
                Response
              </span>
              <span className={styles.tipValue}>{shown.response}</span>
              {shown.range && (
                <>
                  <span className={styles.tipKey}>
                    <span className={styles.tipGap} />
                    Range
                  </span>
                  <span className={styles.tipValue}>{shown.range}</span>
                </>
              )}
              {shown.usual && (
                <>
                  <span className={styles.tipKey}>
                    <span className={styles.tipGap} />
                    Usually
                  </span>
                  <span className={styles.tipValue}>{shown.usual}</span>
                </>
              )}
              {shown.loss && (
                <>
                  <span className={styles.tipKey}>
                    <span
                      className={styles.tipRing}
                      data-clear={shown.band ? undefined : ''}
                      style={shown.band ? ({ '--ring': shown.band.cssVar } as CSSProperties) : undefined}
                    />
                    {lossLabel}
                  </span>
                  <span className={styles.tipValue}>{shown.loss}</span>
                </>
              )}
            </span>
            <span className={styles.tipSecondary}>{shown.readings}</span>
          </span>
        )}
      </div>
      <p className={styles.srOnly} role="status" aria-live="polite">
        {open && shown ? [shown.name, shown.time, `Response ${shown.response}`, shown.range && `Range ${shown.range}`, shown.loss && `${lossLabel} ${shown.loss}`].filter(Boolean).join('. ') : ''}
      </p>
    </div>
  )
}
