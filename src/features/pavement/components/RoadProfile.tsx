import { useEffect, useMemo, useRef, useState } from 'react'
import { CAT, CAT_COLOURS, type Policy } from '../config/pavement'
import { chainage, fmt } from '../lib/format'
import { iriCat, type Section } from '../lib/pavement'

interface Props {
  routeId: string
  sections: Section[]
  policy: Policy
  selectedId: number | null
  onSelect: (s: Section) => void
  /** Section under the pointer on the map. */
  hoverId?: number | null
  onHover?: (id: number | null) => void
}

const M = { l: 52, r: 14, t: 12, b: 40 }
const H = 250

/** A "nice" step for an axis that should show about `n` ticks over `span`. */
function niceStep(span: number, n: number) {
  const raw = span / n
  const pow = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / pow
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * pow
}

/**
 * IRI along one road: chainage (km along the road) on the x axis, roughness on the y axis.
 * Each section is a flat step from its start to its end, over bands for Good, Fair and Poor.
 */
export function RoadProfile({ routeId, sections, policy, selectedId, onSelect, hoverId = null, onHover }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(700)
  const [hoverX, setHoverX] = useState<number | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.max(320, el.clientWidth)))
    ro.observe(el)
    setW(Math.max(320, el.clientWidth))
    return () => ro.disconnect()
  }, [])

  const pts = useMemo(
    () => sections.filter((s) => s.iri != null && s.from != null && s.to != null)
      .map((s) => ({ s, a: Math.min(s.from!, s.to!), b: Math.max(s.from!, s.to!), v: s.iri! }))
      .sort((p, q) => p.a - q.a),
    [sections],
  )

  const geo = useMemo(() => {
    if (pts.length === 0) return null
    const x0 = pts[0].a, x1 = Math.max(...pts.map((p) => p.b))
    const yMax = Math.max(policy.iriFair * 1.25, ...pts.map((p) => p.v)) * 1.05
    const xs = Math.max(x1 - x0, 1e-6)
    const sx = (x: number) => M.l + ((x - x0) / xs) * (w - M.l - M.r)
    const sy = (y: number) => H - M.b - (y / yMax) * (H - M.t - M.b)
    // Step line; a gap in the chainage breaks the line instead of joining across it.
    let d = ''
    let prevEnd: number | null = null
    for (const p of pts) {
      const joined = prevEnd != null && p.a - prevEnd < xs * 0.002
      d += joined ? `L${sx(p.a)} ${sy(p.v)}` : `M${sx(p.a)} ${sy(p.v)}`
      d += `L${sx(p.b)} ${sy(p.v)}`
      prevEnd = p.b
    }
    const yStep = niceStep(yMax, 5), xStep = niceStep(xs, Math.max(3, Math.floor((w - M.l - M.r) / 90)))
    const yTicks: number[] = []
    for (let v = 0; v <= yMax; v += yStep) yTicks.push(v)
    const xTicks: number[] = []
    for (let v = Math.ceil(x0 / xStep) * xStep; v <= x1 + 1e-9; v += xStep) xTicks.push(v)
    return { x0, x1, yMax, sx, sy, d, yTicks, xTicks, xs }
  }, [pts, policy, w])

  if (!geo) return <div className="placeholder" style={{ margin: 14 }}>No IRI measurements on {routeId}.</div>

  const own = hoverX == null ? null : pts.find((p) => hoverX >= geo.sx(p.a) && hoverX <= geo.sx(p.b)) ?? null
  // The pointer on this chart wins; otherwise show the section the pointer is over on the map.
  const hovered = own ?? (hoverX == null && hoverId != null ? pts.find((p) => p.s.id === hoverId) ?? null : null)
  const bandY = (v: number) => geo.sy(Math.min(v, geo.yMax))
  const left = M.l, right = w - M.r

  return (
    <div className="profile" ref={wrapRef}>
      <div className="profile-head">
        <strong>IRI along {routeId}</strong>
        <span className="muted-note" style={{ margin: 0 }}>Roughness (m/km) by chainage. Select a step to open that section.</span>
      </div>
      <svg width={w} height={H} role="img" aria-label={`IRI along road ${routeId} by chainage`}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - r.left
          setHoverX(x)
          const hit = pts.find((p) => x >= geo.sx(p.a) && x <= geo.sx(p.b))
          onHover?.(hit ? hit.s.id : null)
        }}
        onMouseLeave={() => { setHoverX(null); onHover?.(null) }}>
        {/* Good, Fair and Poor bands */}
        <rect x={left} y={bandY(policy.iriGood)} width={right - left} height={geo.sy(0) - bandY(policy.iriGood)} fill={CAT_COLOURS[CAT.good]} opacity="0.14" />
        <rect x={left} y={bandY(policy.iriFair)} width={right - left} height={bandY(policy.iriGood) - bandY(policy.iriFair)} fill={CAT_COLOURS[CAT.fair]} opacity="0.16" />
        <rect x={left} y={M.t} width={right - left} height={bandY(policy.iriFair) - M.t} fill={CAT_COLOURS[CAT.poor]} opacity="0.12" />

        {geo.yTicks.map((v) => (
          <g key={v}>
            <line x1={left} x2={right} y1={geo.sy(v)} y2={geo.sy(v)} className="pf-grid" />
            <text x={left - 8} y={geo.sy(v) + 4} textAnchor="end" className="pf-tick">{fmt(v, v % 1 ? 1 : 0)}</text>
          </g>
        ))}
        {geo.xTicks.map((v) => (
          <g key={v}>
            <line x1={geo.sx(v)} x2={geo.sx(v)} y1={H - M.b} y2={H - M.b + 5} className="pf-axis" />
            <text x={geo.sx(v)} y={H - M.b + 18} textAnchor="middle" className="pf-tick">{fmt(v, v % 1 ? 1 : 0)}</text>
          </g>
        ))}
        <line x1={left} x2={right} y1={H - M.b} y2={H - M.b} className="pf-axis" />
        <line x1={left} x2={left} y1={M.t} y2={H - M.b} className="pf-axis" />
        <text x={(left + right) / 2} y={H - 6} textAnchor="middle" className="pf-title">Chainage along {routeId} (km)</text>
        <text transform={`translate(13 ${(M.t + H - M.b) / 2}) rotate(-90)`} textAnchor="middle" className="pf-title">IRI (m/km)</text>

        {/* selected section */}
        {pts.filter((p) => p.s.id === selectedId).map((p) => (
          <rect key="sel" x={geo.sx(p.a)} y={M.t} width={Math.max(2, geo.sx(p.b) - geo.sx(p.a))} height={H - M.t - M.b} className="pf-sel" />
        ))}

        {hovered && <rect x={geo.sx(hovered.a)} y={M.t} width={Math.max(2, geo.sx(hovered.b) - geo.sx(hovered.a))} height={H - M.t - M.b} className="pf-hover" pointerEvents="none" />}

        <path d={geo.d} className="pf-line" />

        {pts.map((p) => (
          <rect key={p.s.id} x={geo.sx(p.a)} y={M.t} width={Math.max(3, geo.sx(p.b) - geo.sx(p.a))} height={H - M.t - M.b} fill="transparent" style={{ cursor: 'pointer' }} onClick={() => onSelect(p.s)} />
        ))}
        {hovered && (
          <>
            <circle cx={(geo.sx(hovered.a) + geo.sx(hovered.b)) / 2} cy={geo.sy(hovered.v)} r="5" fill={CAT_COLOURS[iriCat(hovered.v, policy)]} stroke="#fff" strokeWidth="2" pointerEvents="none" />
          </>
        )}
      </svg>
      {hovered && (
        <div className="pf-tip" style={{ left: Math.min(Math.max((geo.sx(hovered.a) + geo.sx(hovered.b)) / 2, 90), w - 90), top: 40 }}>
          <strong>{chainage(hovered.a)} to {chainage(hovered.b)}</strong>
          <span>IRI {fmt(hovered.v, 1)} m/km · {fmt(hovered.s.lengthKm, 2)} km</span>
        </div>
      )}
      <div className="legend" style={{ border: 0, padding: '2px 4px 0' }}>
        <span><i style={{ background: CAT_COLOURS[CAT.good] }} />Good (up to {policy.iriGood})</span>
        <span><i style={{ background: CAT_COLOURS[CAT.fair] }} />Fair (up to {policy.iriFair})</span>
        <span><i style={{ background: CAT_COLOURS[CAT.poor] }} />Poor (above {policy.iriFair})</span>
      </div>
    </div>
  )
}
