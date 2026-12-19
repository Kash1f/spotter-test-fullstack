import type { RiskLevelName } from '../types/api'

/** 'UNKNOWN' = no forecast. It is drawn dashed and hollow so it is never mistaken for Low. */
export type RiskIconKind = RiskLevelName | 'UNKNOWN'

const INK = '#20242a'

/**
 * Risk is told apart by SHAPE as well as colour (circle, square, triangle, diamond, octagon),
 * so it still reads for colour-blind users and in greyscale.
 */
export function RiskIcon({ kind, size = 12 }: { kind: RiskIconKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-7 -7 14 14" aria-hidden="true" focusable="false" style={{ flex: 'none' }}>
      {shape(kind)}
    </svg>
  )
}

function shape(kind: RiskIconKind) {
  switch (kind) {
    case 'LOW':
      return <circle r="5" fill="#4f8a6e" stroke={INK} strokeWidth="1.2" />
    case 'MODERATE':
      return <rect x="-4.5" y="-4.5" width="9" height="9" fill="#e3b341" stroke={INK} strokeWidth="1.2" />
    case 'HIGH':
      return <path d="M0 -5.8L6 4.8H-6Z" fill="#d9731f" stroke={INK} strokeWidth="1.2" strokeLinejoin="round" />
    case 'SEVERE':
      return <path d="M0 -6.2L6.2 0L0 6.2L-6.2 0Z" fill="#b3262e" stroke={INK} strokeWidth="1.2" />
    case 'NO_TRAVEL':
      return (
        <>
          <path d="M-2.5 -6H2.5L6 -2.5V2.5L2.5 6H-2.5L-6 2.5V-2.5Z" fill={INK} />
          <path d="M-2.4 -2.4L2.4 2.4M2.4 -2.4L-2.4 2.4" stroke="#fff" strokeWidth="1.6" />
        </>
      )
    case 'UNKNOWN':
      return <circle r="4.6" fill="#fff" stroke="#6a707a" strokeWidth="1.4" strokeDasharray="2 1.6" />
  }
}
