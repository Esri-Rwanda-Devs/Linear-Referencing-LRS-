import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { NetworkRoad, Section } from '../lib/pavement'
import { BASEMAPS, DEFAULT_BASEMAP, tileUrl } from '../config/basemaps'

interface Props {
  network: NetworkRoad[]
  sections: Section[]
  colourOf: (s: Section) => string
  tipOf: (s: Section) => string
  selectedId: number | null
  /** When set, sections of other roads are faded so the chosen road stands out. */
  focusRoute: string | null
  onSelect: (s: Section | null) => void
  showNames: boolean
  /** Content of the popup that opens on the selected section. */
  renderPopup?: (s: Section) => ReactNode
  /** Section under the pointer elsewhere (for example on the IRI chart): drawn emphasised. */
  hoverId?: number | null
  onHover?: (id: number | null) => void
}

interface View { k: number; tx: number; ty: number }

// Web Mercator, so lines line up with XYZ basemap tiles. The whole world is W units wide.
const W = 1_000_000
const MAX_K = 300

function project(lon: number, lat: number): readonly [number, number] {
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180
  return [((lon + 180) / 360) * W, ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * W] as const
}

/**
 * Everything is drawn relative to an origin near the data. Zoomed in far, absolute world coordinates
 * (up to a million, times the zoom) overflow what the SVG renderer can place exactly, and short
 * sections simply vanish. Relative coordinates stay small at any zoom.
 */
type Origin = readonly [number, number]
const NO_ORIGIN: Origin = [0, 0] // one shared object, so memos keyed on the origin stay stable
const rel = (lon: number, lat: number, o: Origin): readonly [number, number] => {
  const [x, y] = project(lon, lat)
  return [x - o[0], y - o[1]] as const
}

const pathD = (paths: number[][][], o: Origin) =>
  paths.map((p) => 'M' + p.map(([x, y]) => rel(x, y, o).map((v) => v.toFixed(3)).join(' ')).join('L')).join('')

function boundsOf(paths: number[][][][], o: Origin): readonly [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const ps of paths) for (const p of ps) for (const [lon, lat] of p) {
    const [x, y] = rel(lon, lat, o)
    if (x < x0) x0 = x; if (x > x1) x1 = x
    if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  return x0 === Infinity ? [0, 0, W, W] : [x0, y0, x1, y1]
}

/** Smallest stretch of road (in map units, about 40 m each) the map will zoom into: about 480 m. */
const MIN_SPAN = 12

/** Width of the section popup in pixels. */
const POP_W = 292

export function SectionMap({ network, sections, colourOf, tipOf, selectedId, focusRoute, onSelect, showNames, renderPopup, hoverId = null, onHover }: Props) {
  const [basemapId, setBasemapId] = useState<string>(() => {
    try { return localStorage.getItem('basemap') ?? DEFAULT_BASEMAP } catch { return DEFAULT_BASEMAP }
  })
  const basemap = BASEMAPS.find((b) => b.id === basemapId) ?? BASEMAPS[0]
  const chooseBasemap = (id: string) => {
    setBasemapId(id)
    try { localStorage.setItem('basemap', id) } catch { /* not remembered */ }
  }

  const wrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 560 })
  const [view, setView] = useState<View>({ k: 1, tx: 0, ty: 0 })
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null)
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null)

  // Fixed once data first arrives, so the view never jumps when the data is filtered.
  const originRef = useRef<Origin | null>(null)
  if (originRef.current == null) {
    const first = sections.find((x) => x.paths[0]?.[0])?.paths[0][0] ?? network.find((n) => n.paths[0]?.[0])?.paths[0][0]
    if (first) {
      const [x, y] = project(first[0], first[1])
      originRef.current = [Math.round(x), Math.round(y)]
    }
  }
  const origin: Origin = originRef.current ?? NO_ORIGIN

  const bounds = useMemo(() => boundsOf(sections.length ? sections.map((s) => s.paths) : network.map((n) => n.paths), origin), [sections, network, origin])

  const base = useMemo(() => {
    const longest = new Map<string, { len: number; px: number; py: number }>()
    for (const r of network) {
      if (!r.routeId) continue
      for (const p of r.paths) {
        if (p.length < 2) continue
        const pp = p.map(([x, y]) => rel(x, y, origin))
        let len = 0
        for (let i = 1; i < pp.length; i++) len += Math.hypot(pp[i][0] - pp[i - 1][0], pp[i][1] - pp[i - 1][1])
        const prev = longest.get(r.routeId)
        if (!prev || len > prev.len) {
          const mid = pp[Math.floor(pp.length / 2)]
          longest.set(r.routeId, { len, px: mid[0], py: mid[1] })
        }
      }
    }
    return {
      lines: network.map((r) => ({ id: r.id, d: pathD(r.paths, origin) })),
      labels: [...longest.entries()].sort((a, b) => b[1].len - a[1].len).map(([routeId, v]) => ({ routeId, ...v })),
    }
  }, [network, origin])

  const drawn = useMemo(() => sections.map((s) => ({ s, d: pathD(s.paths, origin) })).filter((x) => x.d), [sections, origin])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const fitTo = (b: readonly [number, number, number, number]) => {
    const [x0, y0, x1, y1] = b
    const bw = Math.max(x1 - x0, 1e-6), bh = Math.max(y1 - y0, 1e-6)
    const k = Math.min(MAX_K, Math.min(size.w / bw, size.h / bh) * 0.92)
    setView({ k, tx: (size.w - bw * k) / 2 - x0 * k, ty: (size.h - bh * k) / 2 - y0 * k })
  }
  const fit = () => fitTo(bounds)

  // Refit when new data arrives or the container is first measured.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fit, [bounds, size.w, size.h])

  // Choosing a road (or a section) glides the map to it.
  const focusBounds = useMemo(() => {
    const sel = sections.find((s) => s.id === selectedId)
    if (sel && sel.paths.length) return boundsOf([sel.paths], origin)
    if (focusRoute) {
      const list = sections.filter((s) => s.routeId === focusRoute).map((s) => s.paths)
      if (list.length) return boundsOf(list, origin)
    }
    return null
  }, [sections, selectedId, focusRoute, origin])
  const lastFocus = useRef<string>('')
  useEffect(() => {
    const key = `${focusRoute ?? ''}|${selectedId ?? ''}`
    if (key === lastFocus.current) return
    lastFocus.current = key
    if (focusBounds) {
      const [x0, y0, x1, y1] = focusBounds
      // Pad a small selection so it keeps some context around it.
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
      const hw = Math.max((x1 - x0) * 0.7, MIN_SPAN / 2), hh = Math.max((y1 - y0) * 0.7, MIN_SPAN / 2)
      fitTo([cx - hw, cy - hh, cx + hw, cy + hh])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusBounds, focusRoute, selectedId])

  const zoomAt = (factor: number, cx: number, cy: number) =>
    setView((v) => {
      const k = Math.min(Math.max(v.k * factor, v.k * 0.2), MAX_K)
      const f = k / v.k
      return { k, tx: cx - (cx - v.tx) * f, ty: cy - (cy - v.ty) * f }
    })

  const onWheel = (e: React.WheelEvent) => {
    const r = wrapRef.current!.getBoundingClientRect()
    zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top)
  }
  const onPointerDown = (e: React.PointerEvent) => {
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, moved: 0 }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    d.x = e.clientX; d.y = e.clientY; d.moved += Math.abs(dx) + Math.abs(dy)
    setView((v) => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }))
  }
  const onPointerUp = () => {
    if (drag.current && drag.current.moved < 4) onSelect(null)
    drag.current = null
  }
  const hover = (e: React.MouseEvent, text: string | null) => {
    if (!text) return setTip(null)
    const r = wrapRef.current!.getBoundingClientRect()
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, text })
  }

  const ordered = useMemo(
    () => [...drawn].sort((a, b) => Number(a.s.id === selectedId) - Number(b.s.id === selectedId) || Number(a.s.id === hoverId) - Number(b.s.id === hoverId)),
    [drawn, selectedId, hoverId],
  )

  const visibleLabels = useMemo(() => {
    const taken = new Set<string>()
    const out: JSX.Element[] = []
    for (const l of base.labels) {
      const sx = l.px * view.k + view.tx, sy = l.py * view.k + view.ty
      if (sx < 0 || sy < 0 || sx > size.w || sy > size.h) continue
      const cell = `${Math.floor(sx / 64)}:${Math.floor(sy / 16)}`
      if (taken.has(cell)) continue
      taken.add(cell)
      out.push(<text key={l.routeId} x={sx} y={sy - 4} textAnchor="middle" className="map-label">{l.routeId}</text>)
    }
    return out
  }, [base.labels, view, size.w, size.h])

  const tiles = useMemo(() => {
    if (!basemap.url) return []
    const z = Math.max(0, Math.min(basemap.maxZoom, Math.round(Math.log2((W * view.k) / 256))))
    const n = 2 ** z
    const left = -view.tx / view.k + origin[0], right = (size.w - view.tx) / view.k + origin[0]
    const top = -view.ty / view.k + origin[1], bottom = (size.h - view.ty) / view.k + origin[1]
    const clamp = (v: number) => Math.max(0, Math.min(n - 1, v))
    const x0 = clamp(Math.floor((left / W) * n)), x1 = clamp(Math.floor((right / W) * n))
    const y0 = clamp(Math.floor((top / W) * n)), y1 = clamp(Math.floor((bottom / W) * n))
    const out: { key: string; href: string; x: number; y: number; size: number }[] = []
    for (let x = x0; x <= x1 && out.length < 80; x++)
      for (let y = y0; y <= y1 && out.length < 80; y++)
        out.push({ key: `${basemap.id}/${z}/${x}/${y}`, href: tileUrl(basemap, z, x, y), x: (x / n) * W - origin[0], y: (y / n) * W - origin[1], size: W / n })
    return out
  }, [basemap, view, size.w, size.h, origin])

  // The popup sits beside the middle of the selected section and follows it as the map moves. Its real
  // height is measured, and it is always kept wholly inside the map so nothing is cut off.
  const popRef = useRef<HTMLDivElement>(null)
  const [popH, setPopH] = useState(260)
  const anchor = useMemo(() => {
    const sel = sections.find((s) => s.id === selectedId)
    if (!sel || !renderPopup) return null
    const path = [...sel.paths].sort((a, b) => b.length - a.length)[0]
    if (!path || path.length === 0) return null
    const [lon, lat] = path[Math.floor(path.length / 2)]
    const [px, py] = rel(lon, lat, origin)
    return { sel, x: px * view.k + view.tx, y: py * view.k + view.ty }
  }, [sections, selectedId, renderPopup, view, origin])

  useLayoutEffect(() => {
    const h = popRef.current?.offsetHeight
    if (h && h !== popH) setPopH(h)
  })

  const popup = anchor && (() => {
    const GAP = 22, EDGE = 8
    const w = Math.min(POP_W, size.w - EDGE * 2)
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)))
    const fitsRight = anchor.x + GAP + w <= size.w - EDGE
    const fitsLeft = anchor.x - GAP - w >= EDGE
    const side = fitsRight ? 'right' : fitsLeft ? 'left' : 'over'
    const left = side === 'right' ? anchor.x + GAP : side === 'left' ? anchor.x - GAP - w : clamp(anchor.x - w / 2, EDGE, size.w - w - EDGE)
    // On a narrow map there is no room beside the section: go below it, or above when that fits better.
    const wanted = side !== 'over' ? anchor.y - popH / 2 : anchor.y + GAP + popH <= size.h ? anchor.y + GAP : anchor.y - GAP - popH
    const top = clamp(wanted, EDGE, size.h - popH - EDGE)
    return { ...anchor, side, left, top, width: w, arrow: clamp(anchor.y - top, 18, popH - 18) }
  })()

  return (
    <div className={`map-wrap${basemap.id === 'satellite' ? ' on-imagery' : ''}`} ref={wrapRef}>
      <svg onWheel={onWheel} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} role="img" aria-label="Paved road network coloured by condition">
        <g transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
          {tiles.map((t) => (
            <image key={t.key} href={t.href} x={t.x} y={t.y} width={t.size * 1.004} height={t.size * 1.004} preserveAspectRatio="none" className="map-tile" pointerEvents="none" />
          ))}
          {base.lines.map((r) => (
            <g key={`n${r.id}`}>
              <path d={r.d} className="map-base-casing" vectorEffect="non-scaling-stroke" />
              <path d={r.d} className="map-base" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
          {ordered.map(({ s, d }) => {
            const faded = (focusRoute != null && s.routeId !== focusRoute) || (selectedId != null && s.id !== selectedId && focusRoute == null)
            const sel = s.id === selectedId
            const hov = s.id === hoverId
            return (
              <g key={s.id}>
                {(hov || sel) && <path d={d} className="map-link" stroke="#fff" strokeWidth={13} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
                <path
                  d={d}
                  className={`map-link${faded && !hov ? ' dim' : ''}${sel || hov ? ' sel' : ''}`}
                  stroke={colourOf(s)}
                  strokeWidth={sel ? 8 : hov ? 9 : 4.5}
                  vectorEffect="non-scaling-stroke"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); onSelect(s) }}
                  onMouseEnter={() => onHover?.(s.id)}
                  onMouseMove={(e) => hover(e, tipOf(s))}
                  onMouseLeave={() => { setTip(null); onHover?.(null) }}
                />
              </g>
            )
          })}
        </g>
        {showNames && <g className="map-labels">{visibleLabels}</g>}
      </svg>

      <div className="basemap-switch">
        <label>
          <span className="sr-only">Basemap</span>
          <select aria-label="Basemap" value={basemap.id} onChange={(e) => chooseBasemap(e.target.value)}>
            {BASEMAPS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </label>
      </div>
      {basemap.attribution && <div className="map-attribution">{basemap.attribution}</div>}

      <div className="map-zoom">
        <button aria-label="Zoom in" onClick={() => zoomAt(1.5, size.w / 2, size.h / 2)}>+</button>
        <button aria-label="Zoom out" onClick={() => zoomAt(1 / 1.5, size.w / 2, size.h / 2)}>−</button>
        <button aria-label="Home: zoom to the full network" title="Home" onClick={() => { fit(); setTip(null) }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M2 7.5 8 2.5l6 5M3.5 6.5V13h3.2V9.5h2.6V13h3.2V6.5" />
          </svg>
        </button>
      </div>
      {popup && renderPopup && popup.x > -40 && popup.x < size.w + 40 && popup.y > -40 && popup.y < size.h + 40 && (
        <div ref={popRef} className={`map-popup ${popup.side}`}
          style={{ left: popup.left, top: popup.top, width: popup.width, maxHeight: size.h - 16, ['--arrow' as string]: `${popup.arrow}px` }}
          onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
          <div className="map-popup-body">{renderPopup(popup.sel)}</div>
        </div>
      )}
      {tip && <div className="map-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
    </div>
  )
}
