import type { ReactNode } from 'react'

const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

/** Small line icons for the KPI cards. */
export const Icons: Record<string, ReactNode> = {
  network: <svg {...base}><circle cx="5" cy="6" r="2" /><circle cx="19" cy="6" r="2" /><circle cx="12" cy="19" r="2" /><path d="M7 6h10M6 8l5 9M18 8l-5 9" /></svg>,
  paved: <svg {...base}><path d="M8 3 4 21M16 3l4 18M12 4v3M12 11v3M12 18v3" /></svg>,
  unpaved: <svg {...base}><path d="M8 3 4 21M16 3l4 18" /><path d="M12 5v0M12 10v0M12 15v0M12 20v0" strokeWidth="3" /></svg>,
  layers: <svg {...base}><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></svg>,
  car: <svg {...base}><path d="M5 17H4v-5l2.2-5h11.6L20 12v5h-1M4 12h16M9 17h6" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /></svg>,
  money: <svg {...base}><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></svg>,
  gauge: <svg {...base}><path d="M4 16a8 8 0 1 1 16 0" /><path d="m12 16 4-5" /><circle cx="12" cy="16" r="1" /></svg>,
  excellent: <svg {...base}><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6-4.5-4.2 6.1-.8z" /></svg>,
  veryPoor: <svg {...base}><path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z" /><path d="m9 9 6 6m0-6-6 6" /></svg>,
  good: <svg {...base}><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></svg>,
  fair: <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></svg>,
  rough: <svg {...base}><path d="M2 12c2-5 3-5 5 0s3 5 5 0 3-5 5 0 3 5 5 0" /></svg>,
  action: <svg {...base}><path d="M14.5 6.5a4 4 0 0 0-5 5L3.5 17.5a1.8 1.8 0 0 0 2.5 2.5l6-6a4 4 0 0 0 5-5l-2.5 2.5-2-.5-.5-2z" /></svg>,
  download: <svg {...base} width={15} height={15}><path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 20h16" /></svg>,
  clear: <svg {...base} width={15} height={15}><path d="M3 5h13l-5 6v7l-3-1.5V11z" /><path d="m16 14 5 5m0-5-5 5" /></svg>,
  pin: <svg {...base} width={15} height={15}><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>,
  open: <svg {...base} width={26} height={26} strokeWidth={1.7}><circle cx="12" cy="12" r="10" /><path d="M16.8 7.2 7.6 11.1l3.5 1.3 1.3 3.5 4.4-8.7z" fill="currentColor" stroke="none" /></svg>,
  poor: <svg {...base}><path d="M12 3 2.5 20h19L12 3z" /><path d="M12 10v4M12 17v.01" /></svg>,
}
