import {
  BASIC_CATS, CAT, CAT_COLOURS, CAT_NAMES, isPoor, LAYERS, NO_DATA_COLOUR, PCI_CATS,
  type Cat, type DistressKey, type Measure, type Policy, type Surface,
} from '../config/pavement'
import { queryAll, queryStats, type EsriFeature } from './arcgis'
import { range } from './format'

export interface Section {
  id: number
  routeId: string
  routeName: string
  roadCode: string
  linkName: string
  roadCategory: string
  from: number | null
  to: number | null
  lengthKm: number
  pavementCategory: string | null
  pavementType: string | null
  surfaceType: string | null
  iri: number | null
  iriRange: string | null
  pci: number | null
  pciRange: string | null
  surveyYear: string | null
  distress: Record<DistressKey, string | null>
  paths: number[][][]
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

const DISTRESS_KEYS: DistressKey[] = [
  'cracking', 'ravelling', 'potholes', 'edgebreak', 'bleeding', 'depression', 'shoving', 'shoulder', 'rutting',
]

/**
 * Generalisation tolerance in degrees (about 20 cm). It only drops points on straight stretches, so bends keep
 * their surveyed shape and sections lie on the network line even at the closest zoom. A coarser value (2 m)
 * cut corners differently on each layer, which showed as two separate lines.
 */
const GEOMETRY_DETAIL = 0.000002
const CURRENT = '(todate IS NULL OR todate > CURRENT_TIMESTAMP)'

function toSection(f: EsriFeature): Section {
  const a = f.attributes
  const from = num(a.frommeasure)
  const to = num(a.tomeasure)
  const stated = num(a.lenght_km) // the field is spelled this way in the service
  const routeId = str(a.routeid) ?? str(a.road_code) ?? '—'
  return {
    id: a.objectid as number,
    routeId,
    routeName: str(a.routename) ?? routeId,
    roadCode: str(a.road_code) ?? routeId,
    linkName: str(a.link_name) ?? '',
    roadCategory: str(a.road_category) ?? 'Unclassified',
    from,
    to,
    // The true length is the stretch between the two measures; the stated length field is only a fallback.
    lengthKm: from != null && to != null ? Math.abs(to - from) : (stated ?? 0),
    pavementCategory: str(a.pavement_category),
    pavementType: str(a.pavement_type),
    surfaceType: str(a.surface_type),
    iri: num(a.roughness),
    iriRange: str(a.roughness_range),
    pci: num(a.pci_value),
    pciRange: str(a.pci_range),
    surveyYear: str(a.survey_year),
    distress: Object.fromEntries(DISTRESS_KEYS.map((k) => [k, str(a[k])])) as Section['distress'],
    paths: f.geometry?.paths ?? [],
  }
}

/** Survey years on record (newest first), with the number of sections and the average PCI of each. */
export interface YearStat { year: string; sections: number; avgPci: number | null }

export async function loadYearStats(): Promise<YearStat[]> {
  const run = (where: string) =>
    queryStats(LAYERS.pavement, {
      where,
      groupBy: ['survey_year'],
      stats: [
        { type: 'count', field: 'objectid', as: 'n' },
        { type: 'avg', field: 'pci_value', as: 'avg_pci' },
      ],
    })
  let rows: Record<string, unknown>[]
  try { rows = await run(CURRENT) } catch { rows = await run('1=1') }
  return rows
    .map((r) => ({ year: str(r.survey_year) ?? '', sections: num(r.n) ?? 0, avgPci: num(r.avg_pci) }))
    .filter((r) => r.year)
    .sort((a, b) => b.year.localeCompare(a.year))
}

export async function loadSections(year: string | null): Promise<Section[]> {
  const yearClause = year ? `survey_year = '${year.replace(/'/g, "''")}'` : '1=1'
  let rows: EsriFeature[]
  try {
    rows = await queryAll(LAYERS.pavement, { where: `${yearClause} AND ${CURRENT}`, simplify: GEOMETRY_DETAIL })
  } catch {
    rows = await queryAll(LAYERS.pavement, { where: yearClause, simplify: GEOMETRY_DETAIL })
  }
  return fixUnits(rows.map(toSection))
}

const median = (xs: number[]) => {
  const a = xs.filter((x) => x > 0).sort((x, y) => x - y)
  return a.length ? a[Math.floor(a.length / 2)] : 0
}

/**
 * Sections are normally a few hundred metres to a few kilometres long. If the typical stretch between
 * the measures is above 20, the measures are in metres, so convert them (and the length) to kilometres.
 */
function fixUnits(secs: Section[]): Section[] {
  const measureMetres = median(secs.map((s) => (s.from != null && s.to != null ? Math.abs(s.to - s.from) : 0))) > 20
  if (!measureMetres) return secs
  return secs.map((s) => ({
    ...s,
    lengthKm: s.from != null && s.to != null ? s.lengthKm / 1000 : s.lengthKm,
    from: s.from != null ? s.from / 1000 : s.from,
    to: s.to != null ? s.to / 1000 : s.to,
  }))
}

export interface NetworkRoad { id: number; routeId: string; paths: number[][][] }

function attr(a: Record<string, unknown>, name: string): unknown {
  const key = Object.keys(a).find((k) => k.toLowerCase() === name)
  return key ? a[key] : undefined
}

/** Base road lines from the Road_Network feature class, used for labels and context. */
export async function loadRoadNetwork(): Promise<NetworkRoad[]> {
  const rows = await queryAll(LAYERS.network, { simplify: GEOMETRY_DETAIL })
  return rows
    .map((f, i) => ({
      id: (attr(f.attributes, 'objectid') as number | undefined) ?? i,
      routeId: str(attr(f.attributes, 'routeid')) ?? '',
      paths: f.geometry?.paths ?? [],
    }))
    .filter((r) => r.paths.length > 0)
}

/* ---------- Condition rules ---------- */

export const surfaceOf = (s: Section): Surface => (isUnpaved(s) ? 'unpaved' : 'paved')

export function pciCat(v: number, p: Policy, surface: Surface): Cat {
  const l = p.pci[surface]
  return v >= l.excellent ? CAT.excellent : v >= l.good ? CAT.good : v >= l.fair ? CAT.fair : v >= l.poor ? CAT.poor : CAT.veryPoor
}
export const sectionPciCat = (s: Section, p: Policy): Cat | null => (s.pci == null ? null : pciCat(s.pci, p, surfaceOf(s)))
export const iriCat = (v: number, p: Policy): Cat => (v <= p.iriGood ? CAT.good : v <= p.iriFair ? CAT.fair : CAT.poor)

/** The classes an indicator can take, best first. */
export const catsFor = (ind: Indicator): Cat[] => (ind === 'pci' ? PCI_CATS : BASIC_CATS)

/** Worst condition first: by class, then by the lower PCI (the two surfaces have different limits). */
export const worstFirst = (p: Policy) => (a: Section, b: Section) =>
  (sectionPciCat(b, p) ?? -1) - (sectionPciCat(a, p) ?? -1) || (a.pci ?? 101) - (b.pci ?? 101)

/**
 * Distress columns are text. Read the word or number used for the degree and put it on the same
 * Good / Fair / Poor scale: none or low is Good, medium is Fair, high or severe is Poor.
 */
export function distressCat(text: string | null): Cat | null {
  if (!text) return null
  const t = text.toLowerCase().trim()
  if (/^(none|nil|no|n\/a|absent|0|-|not present)\b/.test(t)) return CAT.good
  if (/(failed|failure|very poor|poor|bad|very high|severe|extreme|major|heavy|high|large|wide)/.test(t)) return CAT.poor
  if (/(medium|moderate|mod\b|fair)/.test(t)) return CAT.fair
  if (/(low|slight|minor|light|small|narrow|good|very good|excellent)/.test(t)) return CAT.good
  const n = parseFloat(t)
  if (Number.isFinite(n)) return n <= 1 ? CAT.good : n <= 2 ? CAT.fair : CAT.poor
  return null
}

export type Indicator = 'pci' | 'iri' | DistressKey

export const INDICATORS: { key: Indicator; label: string; short: string }[] = [
  { key: 'pci', label: 'PCI', short: 'PCI' },
  { key: 'iri', label: 'IRI (m/km)', short: 'IRI' },
  { key: 'cracking', label: 'Cracking', short: 'Cracking' },
  { key: 'rutting', label: 'Rutting', short: 'Rutting' },
  { key: 'potholes', label: 'Potholes', short: 'Potholes' },
]

/** Every pavement metric on the layer, as used on the Condition summary. */
export const ALL_INDICATORS: { key: Indicator; label: string; short: string }[] = [
  { key: 'pci', label: 'PCI', short: 'PCI' },
  { key: 'iri', label: 'IRI (m/km)', short: 'IRI' },
  { key: 'cracking', label: 'Cracking', short: 'Cracking' },
  { key: 'ravelling', label: 'Ravelling', short: 'Ravelling' },
  { key: 'potholes', label: 'Potholes', short: 'Potholes' },
  { key: 'edgebreak', label: 'Edge break', short: 'Edge break' },
  { key: 'bleeding', label: 'Bleeding', short: 'Bleeding' },
  { key: 'depression', label: 'Depression', short: 'Depression' },
  { key: 'shoving', label: 'Shoving', short: 'Shoving' },
  { key: 'shoulder', label: 'Shoulder', short: 'Shoulder' },
  { key: 'rutting', label: 'Rutting', short: 'Rutting' },
]

export function catOf(s: Section, ind: Indicator, p: Policy): Cat | null {
  if (ind === 'pci') return sectionPciCat(s, p)
  if (ind === 'iri') return s.iri == null ? null : iriCat(s.iri, p)
  return distressCat(s.distress[ind])
}

export const colourOfCat = (c: Cat | null) => (c == null ? NO_DATA_COLOUR : CAT_COLOURS[c])
export const nameOfCat = (c: Cat | null) => (c == null ? 'No data' : CAT_NAMES[c])

/** The PCI range of each class on one surface, best first. */
export function pciRanges(p: Policy, surface: Surface): string[] {
  const l = p.pci[surface]
  return [`${l.excellent}–100`, `${l.good}–${l.excellent}`, `${l.fair}–${l.good}`, `${l.poor}–${l.fair}`, `0–${l.poor}`]
}

/** Legend entries for the classes of an indicator. PCI ranges follow the surfaces of the sections shown. */
export function legendFor(ind: Indicator, p: Policy, secs: Section[]): { cat: Cat; label: string }[] {
  if (ind === 'pci') {
    const surfaces = new Set(secs.map(surfaceOf))
    const only: Surface = surfaces.has('unpaved') ? 'unpaved' : 'paved'
    return PCI_CATS.map((c) => ({
      cat: c,
      label: surfaces.size > 1
        ? `${CAT_NAMES[c]} (paved ${pciRanges(p, 'paved')[c]}, unpaved ${pciRanges(p, 'unpaved')[c]})`
        : `${CAT_NAMES[c]} (${pciRanges(p, only)[c]})`,
    }))
  }
  const rules = ind === 'iri' ? [`${p.iriGood} or less`, `up to ${p.iriFair}`, `above ${p.iriFair}`] : ['none or low', 'medium', 'high or failed']
  return BASIC_CATS.map((c, i) => ({ cat: c, label: `${CAT_NAMES[c]} (${rules[i]})` }))
}

/** Length-weighted average of a numeric field over the sections that have it. */
export function wavg(secs: Section[], pick: (s: Section) => number | null): number | null {
  let a = 0, l = 0
  for (const s of secs) {
    const v = pick(s)
    if (v == null || s.lengthKm <= 0) continue
    a += v * s.lengthKm
    l += s.lengthKm
  }
  return l > 0 ? a / l : null
}

export const totalKm = (secs: Section[]) => secs.reduce((t, s) => t + s.lengthKm, 0)

/* ---------- Needs ---------- */

/** Unpaved when the pavement or surface fields say gravel, earth, dirt or similar. */
export function isUnpaved(s: Section): boolean {
  const text = `${s.pavementCategory ?? ''} ${s.pavementType ?? ''} ${s.surfaceType ?? ''}`.toLowerCase()
  return /(unpaved|gravel|earth|dirt|laterite|natural|unsealed|track)/.test(text)
}

export type SurfaceFamily = 'asphalt' | 'dressing'

/** Surface dressing and other thin seals are resealed; everything else is overlaid. Unknown surfacing is assumed asphalt. */
export function surfaceFamily(s: Section): { family: SurfaceFamily; assumed: boolean } {
  const text = `${s.surfaceType ?? ''} ${s.pavementType ?? ''}`.toLowerCase()
  if (!text.trim()) return { family: 'asphalt', assumed: true }
  if (/(dressing|seal|chip|spray|dbst|sbst|surface treat|gravel|earth)/.test(text)) return { family: 'dressing', assumed: false }
  return { family: 'asphalt', assumed: false }
}

export function measureFor(s: Section, p: Policy): Measure | null {
  if (s.pci == null) return null
  const c = pciCat(s.pci, p, surfaceOf(s))
  if (c <= CAT.good) return 'routine'
  if (c >= CAT.poor) return 'rehab'
  return surfaceFamily(s).family === 'dressing' ? 'reseal' : 'overlay'
}

export interface Need {
  section: Section
  measure: Exclude<Measure, 'routine'>
  cost: number // RWF million
  lengthKm: number
  /** PCI points gained over the section length. */
  benefit: number
  /** Years until PCI falls to the Poor limit at the current rate of loss. */
  life: number
  surface: string
}

export function remainingLife(s: Section, p: Policy): number | null {
  if (s.pci == null) return null
  const loss = p.loss[surfaceFamily(s).family]
  return loss > 0 ? Math.max(0, (s.pci - p.pci[surfaceOf(s)].fair) / loss) : null
}

/** Every assessed section that is Fair or worse, with its measure and cost, worst first. */
export function needsFor(secs: Section[], p: Policy): Need[] {
  const out: Need[] = []
  for (const s of secs) {
    const m = measureFor(s, p)
    if (!m || m === 'routine' || s.pci == null) continue
    const { assumed } = surfaceFamily(s)
    out.push({
      section: s,
      measure: m,
      cost: s.lengthKm * p.rate[m],
      lengthKm: s.lengthKm,
      benefit: s.lengthKm * Math.max(0, p.after[m] - s.pci),
      life: remainingLife(s, p) ?? 0,
      surface: `${s.surfaceType ?? s.pavementType ?? 'Asphalt'}${assumed ? ' [assumed]' : ''}`,
    })
  }
  const worst = worstFirst(p)
  return out.sort((a, b) => worst(a.section, b.section) || byRoadAndMeasure(a.section, b.section))
}

export const MEASURE_LABEL: Record<Measure, string> = {
  routine: 'Routine maintenance',
  reseal: 'Reseal (surface dressing)',
  overlay: 'Asphalt overlay',
  rehab: 'Rehabilitation',
}

export const sectionLabel = (s: Section) => `${s.routeId} · ${range(s.from, s.to)}`

/** Road order (natural, so R-2 comes before R-10), then from measure. */
export function byRoadAndMeasure(a: Section, b: Section) {
  return a.routeId.localeCompare(b.routeId, undefined, { numeric: true }) || (a.from ?? Infinity) - (b.from ?? Infinity)
}

export interface RoadSummary {
  routeId: string
  routeName: string
  category: string
  lengthKm: number
  sections: Section[]
}

export function byRoad(secs: Section[]): RoadSummary[] {
  const m = new Map<string, RoadSummary>()
  for (const s of secs) {
    const r = m.get(s.routeId) ?? { routeId: s.routeId, routeName: s.routeName, category: s.roadCategory, lengthKm: 0, sections: [] }
    r.lengthKm += s.lengthKm
    r.sections.push(s)
    m.set(s.routeId, r)
  }
  const roads = [...m.values()]
  for (const r of roads) r.sections.sort(byRoadAndMeasure)
  return roads.sort((a, b) => a.routeId.localeCompare(b.routeId, undefined, { numeric: true }))
}

/* ---------- Budget plan ---------- */

export interface PlanItem extends Need { ratio: number; poor: boolean; funded: boolean }

export interface Plan {
  items: PlanItem[]
  spent: number
  km: number
  pciNow: number | null
  pciAfter: number | null
  poorLeftKm: number
}

/** Chooses projects by benefit per RWF within the budget; optionally funds Poor sections first. */
export function plan(secs: Section[], needs: Need[], budget: number, poorFirst: boolean, p: Policy): Plan {
  const items: PlanItem[] = needs.map((n) => ({ ...n, ratio: n.cost > 0 ? n.benefit / n.cost : 0, poor: isPoor(sectionPciCat(n.section, p)), funded: false }))
  const order = [...items].sort((x, y) => (poorFirst && x.poor !== y.poor ? (x.poor ? -1 : 1) : y.ratio - x.ratio))
  let left = budget
  for (const it of order) {
    if (it.cost <= left + 1e-9) { it.funded = true; left -= it.cost }
  }
  const assessed = secs.filter((s) => s.pci != null && s.lengthKm > 0)
  const len = totalKm(assessed)
  const now = assessed.reduce((t, s) => t + s.pci! * s.lengthKm, 0)
  const gain = items.filter((i) => i.funded).reduce((t, i) => t + i.benefit, 0)
  return {
    items: order,
    spent: budget - left,
    km: items.filter((i) => i.funded).reduce((t, i) => t + i.lengthKm, 0),
    pciNow: len ? now / len : null,
    pciAfter: len ? (now + gain) / len : null,
    poorLeftKm: items.filter((i) => i.poor && !i.funded).reduce((t, i) => t + i.lengthKm, 0),
  }
}

/** Length of the road in each of the five classes, plus the length with no record. */
export function distribution(secs: Section[], ind: Indicator, policy: Policy) {
  const km = [0, 0, 0, 0, 0]
  let none = 0
  for (const s of secs) {
    const c = catOf(s, ind, policy)
    if (c == null) none += s.lengthKm
    else km[c] += s.lengthKm
  }
  return { km, none, total: km.reduce((t, v) => t + v, 0) + none }
}

/** The class covering the most length; a tie goes to the worse class. */
const dominant = (km: number[]): Cat | null => {
  const most = Math.max(...km)
  return most > 0 ? (km.lastIndexOf(most) as Cat) : null
}

/**
 * The PCI class of a group of sections. On one surface it is the class of the length-weighted average.
 * When paved and unpaved are mixed, no single table fits the average, so it is the class covering the most length.
 */
export function pciClassOf(secs: Section[], p: Policy): { cat: Cat | null; mixed: boolean } {
  const rated = secs.filter((s) => s.pci != null && s.lengthKm > 0)
  const mixed = new Set(rated.map(surfaceOf)).size > 1
  if (rated.length === 0) return { cat: null, mixed }
  if (mixed) return { cat: dominant(distribution(rated, 'pci', p).km), mixed }
  return { cat: pciCat(wavg(rated, (s) => s.pci)!, p, surfaceOf(rated[0])), mixed }
}

/**
 * The class shown beside an average PCI on the cards. An average that mixes paved and unpaved sections is
 * read on the paved ranges; only a selection that is wholly unpaved uses the unpaved ones.
 */
export function averagePciClass(secs: Section[], p: Policy): { cat: Cat | null; mixed: boolean } {
  const rated = secs.filter((s) => s.pci != null && s.lengthKm > 0)
  const surfaces = new Set(rated.map(surfaceOf))
  const mixed = surfaces.size > 1
  const average = wavg(rated, (s) => s.pci)
  if (average == null) return { cat: null, mixed }
  return { cat: pciCat(average, p, !mixed && surfaces.has('unpaved') ? 'unpaved' : 'paved'), mixed }
}

/**
 * The class of a whole road. PCI follows pciClassOf; IRI uses the road's length-weighted average;
 * the distresses use the class that covers the most length.
 */
export function roadClass(r: RoadSummary, ind: Indicator, policy: Policy): Cat | null {
  if (ind === 'pci') return pciClassOf(r.sections, policy).cat
  if (ind === 'iri') { const a = wavg(r.sections, (s) => s.iri); return a == null ? null : iriCat(a, policy) }
  return dominant(distribution(r.sections, ind, policy).km)
}
