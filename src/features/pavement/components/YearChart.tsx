import { useEffect, useRef, useState } from 'react'

export interface YearSeries {
  key: string
  label: string
  colour: string
  dashed?: boolean
  /** Drawn thicker: the one chosen on the page. */
  strong?: boolean
  /** One value for today, then one per year. */
  values: (number | null)[]
}

const H = 250
const M = { l: 52, r: 12, t: 10, b: 26 }

/** A rounded axis maximum (1, 2 or 5 times a power of ten). */
function niceMax(v: number) {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  return ([1, 2, 2.5, 5, 10].find((k) => k * p >= v) ?? 10) * p
}

/** Lines over the analysis period on one axis, with a crosshair that reads every line at the pointed year. */
export function YearChart({ series, title, format, max }: { series: YearSeries[]; title: string; format: (v: number) => string; max?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(700)
  const [at, setAt] = useState<number | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const n = Math.max(1, ...series.map((s) => s.values.length - 1))
  const top = max ?? niceMax(Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0))))
  const x = (i: number) => M.l + (i / n) * Math.max(0, w - M.l - M.r)
  const y = (v: number) => M.t + (1 - v / top) * (H - M.t - M.b)
  const path = (s: YearSeries) => s.values.map((v, i) => (v == null ? '' : `${i === 0 || s.values[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)).join('')
  const every = Math.ceil(n / Math.max(1, Math.floor((w - M.l - M.r) / 52)))
  const ordered = [...series].sort((a, b) => Number(!!a.strong) - Number(!!b.strong))

  return (
    <div className="yc" ref={ref}>
      <svg width={w} height={H} role="img" aria-label={`${title} by year`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setAt(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left - M.l) / Math.max(1, w - M.l - M.r)) * n))))
        }}
        onPointerLeave={() => setAt(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={M.l} x2={w - M.r} y1={y(top * f)} y2={y(top * f)} className="yc-grid" />
            <text x={M.l - 8} y={y(top * f) + 4} textAnchor="end" className="yc-tick">{format(top * f)}</text>
          </g>
        ))}
        {Array.from({ length: n + 1 }, (_, i) => i).filter((i) => i % every === 0).map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor={i === n ? 'end' : i === 0 ? 'start' : 'middle'} className="yc-tick">{i === 0 ? 'Today' : `Y${i}`}</text>
        ))}
        {at != null && <line x1={x(at)} x2={x(at)} y1={M.t} y2={H - M.b} className="yc-cross" />}
        {ordered.map((s) => (
          <path key={s.key} d={path(s)} fill="none" style={{ stroke: s.colour }} strokeWidth={s.strong ? 3.5 : 2} strokeDasharray={s.dashed ? '6 5' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {at != null && ordered.map((s) => s.values[at] != null && <circle key={s.key} cx={x(at)} cy={y(s.values[at]!)} r="4" style={{ fill: s.colour }} className="yc-dot" />)}
      </svg>
      {at != null && (
        <div className="yc-tip" style={x(at) > w / 2 ? { right: w - x(at) + 12 } : { left: x(at) + 12 }}>
          <strong>{at === 0 ? 'Today' : `Year ${at}`}</strong>
          {series.map((s) => <span key={s.key}><i style={{ background: s.colour }} />{s.label}<b>{s.values[at] == null ? '—' : format(s.values[at]!)}</b></span>)}
        </div>
      )}
      <div className="legend yc-legend">
        {series.map((s) => <span key={s.key} className={s.strong ? 'strong' : ''}><i style={s.dashed ? { background: `repeating-linear-gradient(90deg, ${s.colour} 0 5px, transparent 5px 8px)` } : { background: s.colour }} />{s.label}</span>)}
      </div>
    </div>
  )
}
