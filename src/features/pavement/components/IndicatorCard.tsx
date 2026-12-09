import type { ReactNode } from 'react'
import { CAT_COLOURS, CAT_NAMES, NO_DATA_COLOUR, type Cat } from '../config/pavement'
import { fmt, shares } from '../lib/format'
import type { Indicator } from '../lib/pavement'

export interface IndicatorShare {
  /** Class keys in display order (PCI uses five; IRI/distress use three). */
  cats: Cat[]
  /** Length (km) per class index 0–4. */
  km: number[]
  /** Length with no record for this indicator. */
  none: number
}

interface Props {
  title: string
  /** Headline figure shown opposite the title (e.g. "Avg PCI 62 · Fair"). */
  headline: string
  headlineTitle?: string
  share: IndicatorShare
  selected?: boolean
  onSelect: () => void
  /** Optional action button (e.g. open on Condition summary). */
  action?: ReactNode
  indicatorKey?: Indicator
}

/** One metric summary: title, average, colour bar, and class breakdown. */
export function IndicatorCard({
  title,
  headline,
  headlineTitle,
  share,
  selected,
  onSelect,
  action,
}: Props) {
  const part = shares([...share.km, share.none])
  return (
    <div className={`indicator-card${selected ? ' on' : ''}`}>
      <button
        type="button"
        className="indicator-card-body"
        aria-pressed={selected}
        onClick={onSelect}
        title="Colour the map by this"
      >
        <span className="indicator-card-top">
          <span className="indicator-card-title">{title}</span>
          {headline ? (
            <strong className="indicator-card-avg" title={headlineTitle}>
              {headline}
            </strong>
          ) : null}
        </span>
        <span
          className="indicator-card-bar"
          role="img"
          aria-label={`${title}: ${share.cats.map((c) => `${CAT_NAMES[c]} ${fmt(share.km[c], 1)} km`).join(', ')}`}
        >
          {share.cats.map(
            (c) =>
              share.km[c] > 0 && (
                <i key={c} style={{ flexGrow: share.km[c], background: CAT_COLOURS[c] }} />
              ),
          )}
          {share.none > 0 && (
            <i style={{ flexGrow: share.none, background: NO_DATA_COLOUR }} />
          )}
        </span>
        <span className="indicator-card-key">
          {share.cats.map((c) => (
            <span key={c}>
              <b style={{ background: CAT_COLOURS[c] }} />
              {CAT_NAMES[c]} {fmt(part[c], 1)}% · {fmt(share.km[c], 1)} km
            </span>
          ))}
          {share.none > 0 && (
            <span>
              <b style={{ background: NO_DATA_COLOUR }} />
              No record {fmt(part[share.km.length], 1)}% · {fmt(share.none, 1)} km
            </span>
          )}
        </span>
      </button>
      {action}
    </div>
  )
}
