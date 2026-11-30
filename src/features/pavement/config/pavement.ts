// Everything the Pavement Management screens take from the service, and the defaults for the rules they apply.
// PCI limits are the official ranges. IRI limits, unit costs and deterioration are SAMPLE values ("RTDA to set").
// The Policy and costs screen edits them all.

export const LAYERS = {
  /** Pavement_Management event layer in Road_Asset_LRS (feature class id 10). */
  pavement: 10,
  /** Road_Network feature class: the base road lines. Its RouteId is what the map labels show. */
  network: 1,
  /** Traffic layers (as in Traffic Management): the line layer among them is Traffic Information. */
  traffic: [15, 16],
}

/**
 * One scale of five classes. PCI uses all five; IRI and the distresses use only Good, Fair and Poor.
 * A higher number is a worse condition.
 */
export type Cat = 0 | 1 | 2 | 3 | 4
export const CAT = { excellent: 0, good: 1, fair: 2, poor: 3, veryPoor: 4 } as const
export const CAT_NAMES = ['Excellent', 'Good', 'Fair', 'Poor', 'Very Poor'] as const
/** Short names for narrow column headings. */
export const CAT_SHORT = ['Exc.', 'Good', 'Fair', 'Poor', 'V.poor'] as const
export const CAT_COLOURS = ['#0f6b4a', '#6bb34a', '#e9b13f', '#cf3a1e', '#701038'] as const
/** Text colour that stays readable on each class colour. */
export const CAT_TEXT = ['#fff', '#10240c', '#14262b', '#fff', '#fff'] as const
export const NO_DATA_COLOUR = '#7b868c'
export const PCI_CATS: Cat[] = [0, 1, 2, 3, 4]
export const BASIC_CATS: Cat[] = [1, 2, 3]
/** Poor, or worse. */
export const isPoor = (c: Cat | null) => c != null && c >= CAT.poor
/** Fair, or worse: the section needs works. */
export const needsWork = (c: Cat | null) => c != null && c >= CAT.fair

export type Surface = 'paved' | 'unpaved'
/** The lowest PCI of each class. Anything under the Poor limit is Very Poor. */
export interface PciLimits { excellent: number; good: number; fair: number; poor: number }

export type Measure = 'routine' | 'reseal' | 'overlay' | 'rehab'
/** The colour each kind of works is drawn in. */
export const WORK_COLOURS: Record<Exclude<Measure, 'routine'>, string> = { reseal: '#2a78d6', overlay: '#d97706', rehab: '#9c1c4a' }
export const MEASURES: { key: Measure; name: string }[] = [
  { key: 'routine', name: 'Routine maintenance' },
  { key: 'reseal', name: 'Reseal (surface dressing)' },
  { key: 'overlay', name: 'Asphalt overlay' },
  { key: 'rehab', name: 'Rehabilitation' },
]

export interface Policy {
  /** PCI class limits, which differ between paved and unpaved roads. */
  pci: Record<Surface, PciLimits>
  /** IRI (m/km) at or below this is Good / Fair; above is Poor. */
  iriGood: number
  iriFair: number
  /** Unit cost, RWF million per km. */
  rate: Record<Exclude<Measure, 'routine'>, number>
  /** PCI reached after the works. */
  after: Record<Exclude<Measure, 'routine'>, number>
  /** PCI lost per year, by surfacing family. */
  loss: { asphalt: number; dressing: number }
}

export const DEFAULT_POLICY: Policy = {
  // The PCI ranges given for paved and unpaved roads. A value on a shared edge belongs to the better class.
  pci: {
    paved: { excellent: 90, good: 80, fair: 40, poor: 20 },
    unpaved: { excellent: 75, good: 50, fair: 25, poor: 15 },
  },
  iriGood: 3.5,
  iriFair: 5.5,
  rate: { reseal: 45, overlay: 120, rehab: 380 },
  after: { reseal: 82, overlay: 85, rehab: 90 },
  loss: { asphalt: 2, dressing: 3 },
}

/** Distress fields, grouped as on the Assessment screen. */
export const DISTRESS_GROUPS: { title: string; items: { key: DistressKey; label: string }[] }[] = [
  { title: 'Surfacing', items: [
    { key: 'ravelling', label: 'Ravelling (aggregate loss)' },
    { key: 'bleeding', label: 'Bleeding / flushing' },
    { key: 'shoving', label: 'Shoving (surfacing deformation)' },
  ] },
  { title: 'Structural', items: [
    { key: 'cracking', label: 'Cracking' },
    { key: 'rutting', label: 'Rutting' },
    { key: 'depression', label: 'Depression / settlement' },
    { key: 'potholes', label: 'Potholes' },
  ] },
  { title: 'Functional', items: [
    { key: 'edgebreak', label: 'Edge break' },
    { key: 'shoulder', label: 'Shoulder' },
  ] },
]

export type DistressKey =
  | 'cracking' | 'ravelling' | 'potholes' | 'edgebreak' | 'bleeding' | 'depression' | 'shoving' | 'shoulder' | 'rutting'
