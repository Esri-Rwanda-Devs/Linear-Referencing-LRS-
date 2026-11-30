// Traffic from the Traffic Information line layer of Road_Asset_LRS (the one the Traffic Management app reads),
// matched to pavement sections by route and measure.
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { LAYERS } from '../config/pavement'
import { getLayerInfo, queryAll, type EsriFeature } from './arcgis'
import type { Section } from './pavement'

export interface TrafficRecord {
  routeId: string
  from: number
  to: number
  aadt: number
  /** Survey year as stored, and the calendar year read from it. */
  surveyYear: string
  year: number
  /** Trucks as a share of the counted vehicles, in percent. */
  heavyPct: number | null
}

export interface SectionTraffic {
  aadt: number
  surveyYear: string
  heavyPct: number | null
  /** Yearly growth fitted to the road's survey years, in percent; null with fewer than two years. */
  growth: number | null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null)

const CLASSES = ['motorcycle', 'cars', 'jeep', 'minibus', 'coasters', 'lgv', 'bus', 'axle2', 'axle3', 'semitrailer', 'trucktrailer', 'others']
const TRUCKS = ['axle2', 'axle3', 'semitrailer', 'trucktrailer']

function toRecord(f: EsriFeature): TrafficRecord | null {
  const a = f.attributes
  const routeId = str(a.routeid)
  const from = num(a.frommeasure)
  const to = num(a.tomeasure)
  const aadt = num(a.aadt)
  if (!routeId || from == null || to == null || aadt == null || aadt <= 0) return null
  const surveyYear = str(a.survey_year) ?? '—'
  const total = CLASSES.reduce((t, c) => t + (num(a[c]) ?? 0), 0)
  const trucks = TRUCKS.reduce((t, c) => t + (num(a[c]) ?? 0), 0)
  return {
    routeId,
    from: Math.min(from, to),
    to: Math.max(from, to),
    aadt,
    surveyYear,
    year: Number(surveyYear.match(/\d{4}/g)?.pop() ?? 0),
    heavyPct: total > 0 ? (trucks / total) * 100 : null,
  }
}

export async function loadTraffic(): Promise<TrafficRecord[]> {
  const infos = await Promise.all(LAYERS.traffic.map(getLayerInfo))
  const line = infos.find((i) => i.geometryType === 'esriGeometryPolyline')
  if (!line) throw new Error(`No line layer found among the traffic layers ${LAYERS.traffic.join(', ')}.`)
  let rows: EsriFeature[]
  try {
    rows = await queryAll(line.id, { where: '(todate IS NULL OR todate > CURRENT_TIMESTAMP)', geometry: false })
  } catch {
    rows = await queryAll(line.id, { geometry: false })
  }
  const records = rows.map(toRecord).filter((r): r is TrafficRecord => r != null)
  // As for the pavement layer: typical stretches above 20 mean the measures are in metres.
  const spans = records.map((r) => r.to - r.from).filter((v) => v > 0).sort((a, b) => a - b)
  const metres = (spans[Math.floor(spans.length / 2)] ?? 0) > 20
  return metres ? records.map((r) => ({ ...r, from: r.from / 1000, to: r.to / 1000 })) : records
}

/** Compound yearly growth through the points (a straight line through the logarithms). */
function growthOf(points: { year: number; value: number }[]): number | null {
  const p = points.filter((x) => x.year > 0 && x.value > 0)
  if (new Set(p.map((x) => x.year)).size < 2) return null
  const mx = p.reduce((t, x) => t + x.year, 0) / p.length
  const my = p.reduce((t, x) => t + Math.log(x.value), 0) / p.length
  const sxx = p.reduce((t, x) => t + (x.year - mx) ** 2, 0)
  const sxy = p.reduce((t, x) => t + (x.year - mx) * (Math.log(x.value) - my), 0)
  return (Math.exp(sxy / sxx) - 1) * 100
}

/** Traffic of each section: the newest survey year that covers it, weighted by the length each record overlaps. */
export function matchTraffic(sections: Section[], records: TrafficRecord[]): Map<number, SectionTraffic> {
  const byRoute = new Map<string, TrafficRecord[]>()
  for (const r of records) {
    const list = byRoute.get(r.routeId) ?? []
    list.push(r)
    byRoute.set(r.routeId, list)
  }
  const growth = new Map<string, number | null>()
  for (const [route, list] of byRoute) {
    const years = new Map<number, { v: number; l: number }>()
    for (const r of list) {
      const y = years.get(r.year) ?? { v: 0, l: 0 }
      const len = Math.max(r.to - r.from, 1e-6)
      y.v += r.aadt * len
      y.l += len
      years.set(r.year, y)
    }
    growth.set(route, growthOf([...years].map(([year, y]) => ({ year, value: y.v / y.l }))))
  }

  const out = new Map<number, SectionTraffic>()
  for (const s of sections) {
    if (s.from == null || s.to == null) continue
    const lo = Math.min(s.from, s.to), hi = Math.max(s.from, s.to)
    const hits = (byRoute.get(s.routeId) ?? [])
      .map((r) => ({ r, overlap: Math.min(hi, r.to) - Math.max(lo, r.from) }))
      .filter((h) => h.overlap > 1e-6)
    if (hits.length === 0) continue
    const newest = Math.max(...hits.map((h) => h.r.year))
    const use = hits.filter((h) => h.r.year === newest)
    const len = use.reduce((t, h) => t + h.overlap, 0)
    const heavy = use.filter((h) => h.r.heavyPct != null)
    const heavyLen = heavy.reduce((t, h) => t + h.overlap, 0)
    out.set(s.id, {
      aadt: use.reduce((t, h) => t + h.r.aadt * h.overlap, 0) / len,
      surveyYear: use[0].r.surveyYear,
      heavyPct: heavyLen ? heavy.reduce((t, h) => t + h.r.heavyPct! * h.overlap, 0) / heavyLen : null,
      growth: growth.get(s.routeId) ?? null,
    })
  }
  return out
}

export function useTraffic(sections: Section[]) {
  const q = useQuery({ queryKey: ['traffic'], queryFn: loadTraffic, staleTime: Infinity })
  const bySection = useMemo(() => matchTraffic(sections, q.data ?? []), [sections, q.data])
  return { bySection, records: q.data?.length ?? 0, loading: q.isLoading, error: q.error as Error | null }
}

export type Traffic = ReturnType<typeof useTraffic>
