export const POSITION_GROUPS = {
  ALL: null,
  FWD: new Set(['ST', 'CF', 'LW', 'RW', 'LF', 'RF']),
  MID: new Set(['CAM', 'CM', 'CDM', 'LM', 'RM']),
  DEF: new Set(['CB', 'LB', 'RB', 'LWB', 'RWB']),
}

export const POSITION_FILTER_OPTIONS = [
  ['ALL', 'Semua Posisi'],
  ['FWD', 'Penyerang'],
  ['MID', 'Gelandang'],
  ['DEF', 'Bek'],
]

export const ATTRIBUTE_AXES = [
  { key: 'pace', label: 'Pace', shortLabel: 'PAC' },
  { key: 'shooting', label: 'Shooting', shortLabel: 'SHO' },
  { key: 'passing', label: 'Passing', shortLabel: 'PAS' },
  { key: 'dribbling', label: 'Dribbling', shortLabel: 'DRI' },
  { key: 'defending', label: 'Defending', shortLabel: 'DEF' },
  { key: 'physic', label: 'Physical', shortLabel: 'PHY' },
]

export function formatEur(value) {
  if (value == null || Number.isNaN(value)) return '€0'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${sign}€${Math.round(abs / 1_000)}K`
  return `${sign}€${Math.round(abs)}`
}

export function getInitials(name) {
  const parts = String(name || '?').trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function getValuationVerdict(player) {
  if (!player) return { cls: 'fair', label: '' }
  if (player.upside_pct >= 8) {
    return {
      cls: 'undervalued',
      label: `Undervalued +${player.upside_pct.toFixed(1)}%`,
    }
  }
  if (player.upside_pct <= -8) {
    return {
      cls: 'overvalued',
      label: `Overvalued ${player.upside_pct.toFixed(1)}%`,
    }
  }
  return {
    cls: 'fair',
    label: `Sesuai harga pasar (${player.upside_pct >= 0 ? '+' : ''}${player.upside_pct?.toFixed(1)}%)`,
  }
}
