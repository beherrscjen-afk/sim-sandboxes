import type { CommodityId } from 'darkzone-market'

export function CommodityIcon({ id, className = 'icon-md' }: { id: CommodityId; className?: string }) {
  const cls = `commodity-svg ${className}`
  switch (id) {
    case 'field_medkit':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect x="3" y="5" width="18" height="15" rx="2" stroke="currentColor" strokeWidth="1.75" />
          <path d="M9 5V3.5A1.5 1.5 0 0 1 10.5 2h3A1.5 1.5 0 0 1 15 3.5V5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M12 9v7M8.5 12.5h7" stroke="#F87171" strokeWidth="2.2" strokeLinecap="square" />
        </svg>
      )
    case 'weapon_parts':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path d="M4 9h11l3-3h2v4l-2 2H9l-3 5H4V9Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <circle cx="13" cy="12" r="1.5" fill="currentColor" />
          <path d="M7 17h6" stroke="#F0A52B" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      )
    case 'circuit_board':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="1.5" stroke="currentColor" strokeWidth="1.7" />
          <rect x="8.5" y="8.5" width="7" height="7" stroke="#2DD4BF" strokeWidth="1.7" />
          <path d="M12 4v4.5M12 15.5V20M4 12h4.5M15.5 12H20" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )
    case 'ap_ammo_box':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <rect x="3" y="6" width="18" height="14" rx="1.5" stroke="currentColor" strokeWidth="1.7" />
          <path d="M3 10h18" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 17v-3.5l1-1.5 1 1.5V17M12 17v-3.5l1-1.5 1 1.5V17M16 17v-3.5l1-1.5 1 1.5V17" stroke="#F0A52B" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      )
    case 'ballistic_vest':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path d="M7 3h3l2 2 2-2h3l2 5-2 2v10H7V10L5 8l2-5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <rect x="9.5" y="9.5" width="5" height="6" rx="0.5" stroke="#60A5FA" strokeWidth="1.5" />
        </svg>
      )
    case 'thermal_optic':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path d="M3 10h18v5H3z" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="15" cy="12.5" r="4" fill="#161A18" stroke="#2DD4BF" strokeWidth="1.8" />
          <circle cx="15" cy="12.5" r="1.4" fill="#F0A52B" />
          <path d="M7 10V7h4v3M8 15v3h6v-3" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )
    case 'secret_dossier':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
          <path d="M4 5h6l2 2h8v12H4V5Z" stroke="#F0A52B" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M8 12h8M8 15.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="16.5" cy="15" r="1.8" fill="#F87171" />
        </svg>
      )
  }
}
