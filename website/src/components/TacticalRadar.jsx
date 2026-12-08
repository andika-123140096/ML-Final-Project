import { ATTRIBUTE_AXES } from '../utils/format'

export default function TacticalRadar({ primary, compared }) {
  const cx = 125
  const cy = 115
  const maxR = 78

  const pointAt = (index, val) => {
    const angle = (Math.PI * 2 * index) / ATTRIBUTE_AXES.length - Math.PI / 2
    const r = (Math.max(0, Math.min(99, val || 0)) / 99) * maxR
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)]
  }

  const polygonPoints = (stats) =>
    ATTRIBUTE_AXES.map((a, idx) => pointAt(idx, stats?.[a.key] ?? 50).join(',')).join(' ')

  return (
    <svg viewBox="0 0 250 230" width="246" height="226" role="img" aria-label="Radar gaya bermain">
      {[33, 66, 99].map((ring) => (
        <polygon
          key={ring}
          points={ATTRIBUTE_AXES.map((_, i) => pointAt(i, ring).join(',')).join(' ')}
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1"
        />
      ))}
      {ATTRIBUTE_AXES.map((axis, idx) => {
        const [x, y] = pointAt(idx, 99)
        const [lx, ly] = pointAt(idx, 117)
        return (
          <g key={axis.key}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
            <text
              x={lx}
              y={ly}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#cbd5e1"
              fontSize="11"
              fontWeight="600"
            >
              {axis.shortLabel}
            </text>
          </g>
        )
      })}
      {compared && (
        <polygon
          points={polygonPoints(compared.stats)}
          fill="rgba(245, 158, 11, 0.2)"
          stroke="#f59e0b"
          strokeWidth="2"
        />
      )}
      <polygon
        points={polygonPoints(primary?.stats)}
        fill="rgba(56, 189, 248, 0.24)"
        stroke="#38bdf8"
        strokeWidth="2.2"
      />
    </svg>
  )
}
