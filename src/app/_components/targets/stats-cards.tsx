"use client"

import React, { useState, useEffect } from "react"
import type { TargetStatistics } from "@/types/probe"
import type { Outcomes, ProbeVocabulary } from "@/lib/probes/labels"
import { cn } from "@/lib/utils"
import { getLatencyColor, getPacketLossLabel, getPacketLossVar, NO_DATA_COLOR, NO_REPLY_COLOR, PACKET_LOSS_BANDS } from "@/lib/charts/packet-loss-colors"
import { AnimatePresence, motion } from "motion/react"
import { Check, Clock, FileX, Gauge, Zap } from "lucide-react"
import { AnimatedCounter } from "@/components/arc/animated-counter/animated-counter"
import { Tooltip } from "@/components/arc/tooltip/tooltip"
import { LossFigure } from "../charts/loss-figure"

/** How long ago something was, to the coarsest unit that says anything. */
function describeAge(diffMs: number): string {
  const diffSeconds = Math.floor(diffMs / 1000)
  const diffMinutes = Math.floor(diffSeconds / 60)
  const diffHours = Math.floor(diffMinutes / 60)
  const diffDays = Math.floor(diffHours / 24)

  // Also covers a timestamp in the future (shouldn't happen, but be safe).
  if (diffSeconds < 60) return "now"
  if (diffMinutes < 60) return `${diffMinutes}m ago`
  if (diffHours < 24) return `${diffHours}h ago`
  return `${diffDays}d ago`
}

function RelativeTime({ timestamp }: { timestamp: Date }) {
  // The clock is the state and the label is worked out from it, so there is
  // one on the first render and whenever the timestamp changes.
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 10000)
    return () => clearInterval(interval)
  }, [])

  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Clock size={14} strokeWidth={1.75} aria-hidden="true" />
      {/* A time, in the face every other time on the page is set in. */}
      <span className="font-mono">{describeAge(now - timestamp.getTime())}</span>
    </span>
  )
}

type Variant = "default" | "success" | "warning" | "danger"

const VARIANT_TEXT: Record<Variant, string> = {
  default: "text-foreground",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
}

interface Figure {
  label: string
  value: string
  /** The value as digits that turn to the next one, like the headline: shown in place of `value` when given. */
  spin?: React.ReactNode
  variant?: Variant
  /** For a figure of loss: the share lost, which colours it as loss is coloured everywhere. */
  loss?: number | null
}

/**
 * The figures along the bottom of a card, each under its label. Three are as
 * wide as what they say, since a count of readings is twice as long as a
 * percentage, and go onto a second line rather than be cut off.
 */
function Figures({ figures }: { figures: Figure[] }) {
  return (
    <dl className={figures.length === 3 ? "flex flex-wrap justify-between gap-3" : cn("grid grid-cols-2 gap-3", figures.length === 4 && "@2xs/card:grid-cols-4")}>
      {figures.map(figure => (
        <div key={figure.label} className="flex min-w-0 flex-col gap-1">
          <dt className="text-xs text-muted-foreground">{figure.label}</dt>
          {/* A missing reading is muted, never styled as though it were good. */}
          <dd className={cn("truncate font-mono text-sm tabular-nums", figure.value === "—" ? "text-faint" : VARIANT_TEXT[figure.variant ?? "default"])}>
            {figure.value !== "—" && typeof figure.loss === "number" ? <LossFigure loss={figure.loss}>{figure.spin ?? figure.value}</LossFigure> : figure.spin ?? figure.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

interface Spread {
  min: number | null
  low: number | null
  middle: number | null
  high: number | null
  max: number | null
  now: number | null
}

/**
 * Where a period's readings lay, from the lowest to the highest: the band is
 * where eight in ten of them were, the tick their median and the dot the
 * newest. On a square-root scale, so the spikes a path has now and then do
 * not squash the usual readings into the first sliver of the bar, while the
 * figures underneath stay exact.
 */
/** One line of a tooltip: what it is, and the figure. */
function TipRow({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex justify-between gap-4 whitespace-nowrap text-xs">
      <span>{label}</span>
      <span className="font-mono tabular-nums">{value}</span>
    </span>
  )
}

function SpreadBar({ spread, color, describe, what }: {
  spread: Spread
  color: string
  describe: (value: number) => string
  /** What the readings are, for the tooltip: "RTT", "jitter". */
  what: string
}) {
  const { min, max } = spread
  if (min === null || max === null) {
    return (
      <div className="space-y-1.5" aria-hidden="true">
        <div className="flex h-4 items-center"><div className="h-1.5 w-full rounded-full bg-muted" /></div>
        <div className="h-3.5" />
      </div>
    )
  }
  const at = (value: number | null) =>
    value === null || max <= min ? 0 : Math.sqrt(Math.min(1, Math.max(0, (value - min) / (max - min)))) * 100
  const range = spread.low !== null && spread.high !== null ? usual(spread.low, spread.high) : null

  const tip = (
    <span className="block space-y-1 text-left">
      <span className="block font-medium">Spread of {what}</span>
      <TipRow label="Lowest" value={describe(min)} />
      {range && <TipRow label="Usually" value={range} />}
      {spread.middle !== null && <TipRow label="Median" value={describe(spread.middle)} />}
      <TipRow label="Highest" value={describe(max)} />
      {spread.now !== null && <TipRow label="Latest" value={describe(spread.now)} />}
      {range && <span className="block pt-1 text-xs opacity-70">Typical range: where 8 in 10 readings fell</span>}
    </span>
  )

  return (
    <div className="space-y-1.5">
      <Tooltip content={tip}>
        <div
          tabIndex={0}
          aria-label={[
            `${what} from ${describe(min)} to ${describe(max)}`,
            range && `usually ${range}`,
            spread.middle !== null && `median ${describe(spread.middle)}`,
            spread.now !== null && `latest ${describe(spread.now)}`,
          ].filter(Boolean).join(", ")}
          className="relative h-4 cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-(--focus-color)"
        >
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-muted" />
          {spread.low !== null && spread.high !== null && (
            <div
              className="absolute top-1/2 h-1.5 min-w-1.5 -translate-y-1/2 rounded-full bg-foreground/20"
              style={{ left: `${at(spread.low)}%`, width: `${at(spread.high) - at(spread.low)}%` }}
            />
          )}
          {spread.now !== null && (
            <div
              className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
              style={{ left: `${at(spread.now)}%`, backgroundColor: color }}
            />
          )}
        </div>
      </Tooltip>
      {/* The ends of the bar, and the latest reading beside its marker. */}
      <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground" aria-hidden="true">
        <span className="font-mono">{describe(min)}</span>
        {spread.now !== null && (
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
            <span>latest</span>
            <span className="font-mono text-foreground">{describe(spread.now)}</span>
          </span>
        )}
        <span className="font-mono">{describe(max)}</span>
      </div>
    </div>
  )
}

/**
 * Every probe in the period by how much it lost, in the colours of the
 * chart's loss lane. Shown only when something failed or was lost; when every
 * reading came back clean, a short line with a tick says so without a full
 * green bar that looks like 100% of a problem.
 */
function LossBar({ bands, unit, outcomes, cleanLabel }: { bands: number[]; unit: string; outcomes?: Outcomes; cleanLabel?: string }) {
  const total = bands.reduce((sum, count) => sum + count, 0)
  const badCount = bands.slice(1).reduce((sum, count) => sum + count, 0)

  if (total > 0 && badCount === 0 && cleanLabel) {
    return (
      <div className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground">
        <span
          className="flex size-4 shrink-0 items-center justify-center rounded-full"
          style={{ backgroundColor: "color-mix(in oklab, var(--success) 16%, transparent)", color: "var(--success)" }}
          aria-hidden="true"
        >
          <Check size={11} strokeWidth={2.5} />
        </span>
        <span>{cleanLabel}</span>
      </div>
    )
  }

  const bySeverity = PACKET_LOSS_BANDS.map((band, index) => ({ ...band, count: bands[index] ?? 0 }))
  // Where a reading came or did not, two ends are all there is: no loss worth
  // acting on, and everything else.
  const shown = (outcomes
    ? [
        { ...bySeverity[0], label: outcomes.good, range: '', description: '', count: bySeverity[0].count },
        { ...bySeverity[bySeverity.length - 1], label: outcomes.bad, range: '', description: '', count: bySeverity.slice(1).reduce((sum, band) => sum + band.count, 0) },
      ]
    : bySeverity
  ).filter(band => band.count > 0)
  const share = (count: number) => {
    const value = (count / total) * 100
    return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}%`
  }
  const probes = (count: number) => `${count.toLocaleString()} reading${count === 1 ? "" : "s"}`
  const heading = (band: (typeof shown)[number]) => (outcomes ? band.label : `${band.label} loss: ${band.range} of ${unit}`)

  return (
    <div className="space-y-1.5">
      <div className="flex h-2 gap-px overflow-hidden rounded-full bg-muted">
        {total > 0 && shown.map(band => (
          <Tooltip
            key={band.label}
            content={
              <span className="block space-y-1 text-left">
                <span className="block font-medium">{heading(band)}</span>
                <TipRow label={outcomes ? "Readings" : "Probes"} value={probes(band.count)} />
                <TipRow label="Of all readings" value={share(band.count)} />
                {band.description && <span className="block pt-1 text-xs opacity-70">{band.description}</span>}
              </span>
            }
          >
            <div
              tabIndex={0}
              aria-label={`${outcomes ? band.label : `${band.label}, ${band.range} of ${unit} lost`}: ${probes(band.count)}, ${share(band.count)} of all`}
              className="h-full min-w-1.5 cursor-default outline-none hover:brightness-125 focus-visible:brightness-125"
              style={{ flexGrow: band.count, flexBasis: 0, backgroundColor: band.cssVar }}
            />
          </Tooltip>
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
        {shown.map(band => (
          <li key={band.label} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ backgroundColor: band.cssVar }} />
            {band.label}
            {band.range && <span className="text-faint">{band.range}</span>}
            <span className="font-mono tabular-nums text-foreground">{band.count.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

interface StatCardProps {
  title: string
  icon: React.ReactNode
  /** The reading the card is for: null when the period has none. */
  main: { value: number | null; suffix: string; decimals: number }
  mainLabel: string
  /** How the period's readings were spread: a bar drawn under the headline. */
  visual: React.ReactNode
  figures?: Figure[]
  trendValue?: string
  /** How the reading stands, in the colour it is drawn in on the chart: the icon and verdict. */
  accentColor?: string
  className?: string
}

function StatCard({ title, icon, main, mainLabel, visual, figures, trendValue, accentColor = "var(--accent)", className }: StatCardProps) {
  return (
    // A container, so the figures along the bottom can be laid out from the
    // card's own width: it is narrowest on a mid-sized screen, three abreast,
    // and wide again on a phone, where it has a row to itself.
    <section
      className={cn("group @container/card relative flex flex-col overflow-hidden rounded-3xl border border-border bg-card p-4 transition-colors duration-300 hover:border-border-strong @2xl/main:p-5", className)}
      aria-label={title}
    >
      {/* Header. The verdict drops under the title where the card is too
          narrow for both, instead of squeezing the title onto three lines. */}
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
            {icon}
          </div>
          <h3 className="text-sm font-medium text-foreground">{title}</h3>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          {trendValue && (
            <motion.span
              key={trendValue}
              className="flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium"
              // Mixed rather than given an alpha suffix: the colour is as
              // often a `var(--…)` as a hex code.
              style={{ backgroundColor: `color-mix(in oklab, ${accentColor} 14%, transparent)`, color: accentColor }}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
            >
              {trendValue}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="relative mt-3">
        {/* A period with no readings says so with a dash, never a zero. */}
        <div className="font-mono text-3xl font-medium tabular-nums text-foreground">
          {main.value === null ? (
            <span className="text-faint">—</span>
          ) : (
            <AnimatedCounter value={main.value} suffix={main.suffix.replace(/^ /, "\u00a0")} decimals={main.decimals} />
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{mainLabel}</p>
      </div>

      {/* Pushed to the bottom, so the bars of the three cards line up
          whichever of them has the longer line above. */}
      <div className="relative mt-auto space-y-3 pt-3.5">
        {visual}
        {figures && figures.length > 0 && (
          <div className="border-t border-border pt-3">
            <Figures figures={figures} />
          </div>
        )}
      </div>
    </section>
  )
}

/**
 * How the three cards are arranged, sized from the main pane (see
 * pane-layout.ts). Shared with their placeholder, which has to hold the same
 * shape or the page jumps when the figures arrive.
 */
export const STAT_GRID = "grid gap-4 @2xl/main:grid-cols-2 @2xl/main:gap-6 @5xl/main:grid-cols-3"
/** Two cards, where there is no jitter to show. */
export const STAT_GRID_PAIR = "grid gap-4 @2xl/main:grid-cols-2 @2xl/main:gap-6"
/** The first of the three, which spans both columns while there are only two. */
export const STAT_GRID_LEAD = "@2xl/main:col-span-2 @5xl/main:col-span-1"

export interface CurrentReadings {
  latency: number | null
  packetLoss: number | null
  jitter: number | null
  isOnline: boolean
}

/** "—" for an absent reading, so it is never mistaken for a real zero. */
const ms = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${v.toFixed(1)} ms`
const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${v.toFixed(2)}%`
/** Where most readings were: "3.0–4.1 ms". */
const usual = (low: number | null | undefined, high: number | null | undefined) =>
  low === null || low === undefined || high === null || high === undefined ? "—" : `${low.toFixed(1)}–${high.toFixed(1)} ms`

// The same figures as digits that turn, so moving to another probe, another
// period or the next reading rolls each number to its new value. Nothing for
// an absent reading, which stays the muted dash.
const present = (v: number | null | undefined): v is number => v !== null && v !== undefined

/**
 * Arc's counter sizes itself as a headline from its own variables, which a
 * class cannot reach past its module: set here to the figure's small mono text.
 */
const SMALL_COUNTER = {
  '--text-3xl': 'var(--text-sm)',
  '--font-display': 'var(--font-mono)',
  '--tracking-display': 'normal',
  color: 'inherit',
} as React.CSSProperties

function Spin({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-baseline" style={SMALL_COUNTER}>{children}</span>
}

// The counter sets its suffix apart in a box of its own, which drops a leading
// space: a no-break space keeps "4.3 ms" from reading "4.3ms".
const spinMs = (v: number | null | undefined) => (present(v) ? <Spin><AnimatedCounter value={v} decimals={1} suffix={"\u00a0ms"} /></Spin> : undefined)
const spinPct = (v: number | null | undefined) => (present(v) ? <Spin><AnimatedCounter value={v} decimals={2} suffix="%" /></Spin> : undefined)
const spinCount = (v: number, unit: string) => <Spin><AnimatedCounter value={v} suffix={unit.replace(/^ /, "\u00a0")} /></Spin>
const spinUsual = (low: number | null | undefined, high: number | null | undefined) =>
  present(low) && present(high) ? (
    <Spin>
      <AnimatedCounter value={low} decimals={1} />–<AnimatedCounter value={high} decimals={1} suffix={"\u00a0ms"} />
    </Spin>
  ) : undefined

export default function StatsCards({
  statistics,
  current,
  lastUpdated,
  vocabulary,
  paused = false,
  unmeasured = false,
  period,
}: Readonly<{
  statistics: TargetStatistics | null
  current: CurrentReadings
  lastUpdated?: Date
  /**
   * The target is not being probed. The figures still describe the period on
   * screen, but the cards go grey and stop pulsing, and none of them passes
   * judgement on a state nobody has measured since.
   */
  paused?: boolean
  /** Names for the readings, which differ between ping and DNS targets. */
  vocabulary: ProbeVocabulary
  /**
   * A closed-port check that has never had an answer: its server cannot be
   * measured this way. Grey, as paused is, and saying so, rather than
   * calling a server down that no reading says is.
   */
  unmeasured?: boolean
  /** The period the figures are over, as it ends a sentence: "over the last 2 days". */
  period?: string
}>) {
  // Either way nothing on the cards is a verdict on the server.
  const quiet = paused || unmeasured
  const quietLabel = paused ? 'Paused' : "Can't measure"
  // "Has data" is a question about sample count, not about values. Checking
  // `avgLatency === 0 && packetLoss === 0` treated a fast, lossless target as
  // having no data and left it reading "Calculating…" forever.
  const hasData = !!statistics && statistics.sampleCount > 0

  const avgLatency = statistics?.avgLatency ?? null
  const medianLatency = statistics?.medianLatency ?? null
  const packetLoss = statistics?.packetLoss ?? null
  const maxPacketLoss = statistics?.maxPacketLoss ?? null
  const jitter = statistics?.jitter ?? null
  const medianJitter = statistics?.medianJitter ?? null

  const isCurrentlyOffline = hasData && !current.isOnline

  // With no readings the cards say "No data". They said "Calculating…", but
  // nothing is being calculated: by the time they are drawn the period has
  // been loaded and found empty.
  const latencyTrendValue = !hasData ? "No data" : (isCurrentlyOffline ? "Offline" :
    // A cron job is not timed unless it says when a run starts.
    avgLatency === null ? (vocabulary.method === "Cron" || vocabulary.method === "Domain" ? "Not timed" : "No replies") :
    avgLatency <= 50 ? "Excellent" :
    avgLatency <= 100 ? "Good" :
    avgLatency <= 200 ? "Fair" :
    avgLatency <= 400 ? "Poor" :
    avgLatency <= 800 ? "Very Poor" : "Critical")

  // Read from the shared bands rather than restating the thresholds. Keeping a
  // second copy here is how the card came to call a single stray packet
  // "Minor Loss" while the rest of the app had moved on.
  const lossTrendValue = !hasData || packetLoss === null
    ? "No data"
    : getPacketLossLabel(packetLoss)

  const jitterScore = medianJitter ?? jitter
  const jitterTrendValue = !hasData ? "No data" : (
    jitterScore === null ? "No data" :
    jitterScore <= 50 ? "Excellent" :
    jitterScore <= 100 ? "Good" :
    jitterScore <= 200 ? "Fair" : "Poor")

  // All from the theme's signal colours, so the three cards agree with each
  // other and with the chart underneath in either theme.
  const latencyAccentColor = !hasData || quiet ? NO_DATA_COLOR
    : isCurrentlyOffline ? NO_REPLY_COLOR
    : getLatencyColor(avgLatency ?? 0)
  const packetLossAccentColor = !hasData || quiet || packetLoss === null ? NO_DATA_COLOR : getPacketLossVar(packetLoss)
  const jitterAccentColor = !hasData || quiet || jitterScore === null ? NO_DATA_COLOR : getLatencyColor(jitterScore)

  // How many probes lost anything: the number the average is made of, said
  // outright so a small figure is not taken for a small problem, or the
  // other way about.
  const probes = statistics?.sampleCount ?? 0
  const affected = (statistics?.lossyProbes ?? 0) + (statistics?.failedProbes ?? 0)
  const cleanLossLabel = vocabulary.outcomes
    ? vocabulary.outcomes.allGood(probes)
    : probes === 1 ? "The one reading came back in full" : `All ${probes.toLocaleString()} readings came back in full`
  const lossLabel = !hasData || affected === 0
    ? vocabulary.lossLabel
    : vocabulary.outcomes
      ? vocabulary.outcomes.someBad(affected, probes)
      : `${affected.toLocaleString()} of ${probes.toLocaleString()} readings lost ${vocabulary.unit}`
  const periodLine = period && hasData
    ? `${probes.toLocaleString()} reading${probes === 1 ? "" : "s"} ${period}`
    : period

  return (
    <div className="space-y-2.5">
      {(periodLine || lastUpdated) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
          {periodLine ? <span>{periodLine}</span> : <span />}
          {lastUpdated && <RelativeTime timestamp={lastUpdated} />}
        </div>
      )}
      {/* One card to a row on a phone, three abreast where each still has room
          for its figures. Between the two, the latency card takes a row to itself
          and the other two share the next: three in two columns leaves a hole. */}
      <div className={cn(vocabulary.noJitter ? STAT_GRID_PAIR : STAT_GRID, quiet && "grayscale")}>
        {/* The headline is a true median: one slow reply must not move it. */}
        <StatCard
          className={vocabulary.noJitter ? undefined : STAT_GRID_LEAD}
          title={vocabulary.latencyTitle}
          icon={<Gauge size={18} strokeWidth={1.75} />}
          main={{ value: hasData ? medianLatency : null, suffix: " ms", decimals: 1 }}
          mainLabel={vocabulary.latencyLabel}
          accentColor={latencyAccentColor}
          trendValue={quiet ? quietLabel : latencyTrendValue}
          visual={
            <SpreadBar
              color={latencyAccentColor}
              describe={value => ms(value)}
              what={vocabulary.latencyTitle.replace(/^Median /, "")}
              spread={{
                min: statistics?.minLatency ?? null,
                low: statistics?.latencyP10 ?? null,
                middle: medianLatency,
                high: statistics?.latencyP90 ?? null,
                max: statistics?.maxLatency ?? null,
                now: hasData ? current.latency : null,
              }}
            />
          }
          figures={[
            { label: "Average", value: ms(avgLatency), spin: spinMs(avgLatency) },
            { label: "Usually", value: usual(statistics?.latencyP10, statistics?.latencyP90), spin: spinUsual(statistics?.latencyP10, statistics?.latencyP90) },
          ]}
        />

        {/* Min and max are the real extremes over the window. */}
        <StatCard
          title={vocabulary.lossTitle}
          icon={<FileX size={18} strokeWidth={1.75} />}
          main={{ value: hasData ? packetLoss : null, suffix: "%", decimals: 2 }}
          mainLabel={lossLabel}
          accentColor={packetLossAccentColor}
          trendValue={quiet ? quietLabel : lossTrendValue}
          visual={<LossBar bands={statistics?.lossBands ?? []} unit={vocabulary.unit} outcomes={vocabulary.outcomes} cleanLabel={hasData && affected === 0 ? cleanLossLabel : undefined} />}
          figures={hasData && (affected > 0 || (current.packetLoss ?? 0) > 0) ? [
            { label: "Worst reading", value: pct(maxPacketLoss), spin: spinPct(maxPacketLoss), loss: maxPacketLoss },
            {
              label: vocabulary.outcomes?.badFigure ?? "No reply at all",
              value: `${(statistics?.failedProbes ?? 0).toLocaleString()} ${(statistics?.failedProbes ?? 0) === 1 ? "reading" : "readings"}`,
              spin: spinCount(statistics?.failedProbes ?? 0, (statistics?.failedProbes ?? 0) === 1 ? " reading" : " readings"),
              loss: (statistics?.failedProbes ?? 0) > 0 ? 100 : 0,
            },
            { label: "Latest", value: pct(current.packetLoss), spin: spinPct(current.packetLoss), loss: current.packetLoss },
          ] : undefined}
        />

        {!vocabulary.noJitter && <StatCard
          title="Jitter"
          icon={<Zap size={18} strokeWidth={1.75} />}
          main={{ value: hasData ? jitterScore : null, suffix: " ms", decimals: 1 }}
          mainLabel={`Median ${vocabulary.jitterLabel.charAt(0).toLowerCase()}${vocabulary.jitterLabel.slice(1)}`}
          accentColor={jitterAccentColor}
          trendValue={quiet ? quietLabel : jitterTrendValue}
          visual={
            <SpreadBar
              color={jitterAccentColor}
              describe={value => ms(value)}
              what="jitter"
              spread={{
                min: statistics?.minJitter ?? null,
                low: statistics?.jitterP10 ?? null,
                middle: statistics?.medianJitter ?? null,
                high: statistics?.jitterP90 ?? null,
                max: statistics?.maxJitter ?? null,
                now: hasData ? current.jitter : null,
              }}
            />
          }
          figures={[
            { label: "Average", value: ms(jitter), spin: spinMs(jitter) },
            { label: "Usually", value: usual(statistics?.jitterP10, statistics?.jitterP90), spin: spinUsual(statistics?.jitterP10, statistics?.jitterP90) },
          ]}
        />}
      </div>
    </div>
  )
}
