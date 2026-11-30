export const fmt = (n: number | null | undefined, d = 0) =>
  n == null || Number.isNaN(n) ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d })

/** A distance along the road in kilometres, written as chainage: 7.6 becomes 7+600. */
export function chainage(v: number | null): string {
  if (v == null) return '—'
  const k = Math.floor(v + 1e-9)
  return `${k}+${String(Math.round((v - k) * 1000)).padStart(3, '0')}`
}

export const range = (a: number | null, b: number | null) => `${chainage(a)} to ${chainage(b)}`

/**
 * Each value as a percentage of the total, to one decimal, rounded so that the parts always add up to
 * exactly 100: the tenths left over after rounding down go to the largest remainders.
 */
export function shares(values: number[]): number[] {
  const total = values.reduce((t, v) => t + v, 0)
  if (total <= 0) return values.map(() => 0)
  const exact = values.map((v) => (v / total) * 1000)
  const tenths = exact.map(Math.floor)
  const left = 1000 - tenths.reduce((t, v) => t + v, 0)
  exact.map((v, i) => [v - tenths[i], i]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, i]) => { tenths[i]++ })
  return tenths.map((v) => v / 10)
}

/** Money is held in RWF million. */
export const rwfM = (v: number) => `RWF ${fmt(v, 1)} M`

export function downloadCsv(name: string, head: string[], rows: (string | number | null | undefined)[][]) {
  const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}
