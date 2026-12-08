import { useNavigate } from 'react-router-dom'
import { ATTRIBUTE_AXES } from '../utils/format'

export default function AttributeComparison({ primaryPlayer, comparedPlayer }) {
  const navigate = useNavigate()

  if (!primaryPlayer || !comparedPlayer) return null

  return (
    <aside className="white-panel">
      <h3 className="section-heading" style={{ fontSize: 20 }}>
        Perbandingan Atribut
      </h3>
      <p className="section-desc">
        {primaryPlayer.short_name} dibandingkan dengan {comparedPlayer.short_name}
      </p>

      <table className="delta-table">
        <thead>
          <tr>
            <th>Atribut</th>
            <th style={{ textAlign: 'right' }}>{primaryPlayer.short_name}</th>
            <th style={{ textAlign: 'right' }}>{comparedPlayer.short_name}</th>
            <th style={{ textAlign: 'right' }}>Selisih</th>
          </tr>
        </thead>
        <tbody>
          {ATTRIBUTE_AXES.map(({ label, key }) => {
            const v1 = primaryPlayer.stats?.[key] ?? 0
            const v2 = comparedPlayer.stats?.[key] ?? 0
            const diff = v2 - v1

            return (
              <tr key={key}>
                <td>{label}</td>
                <td style={{ textAlign: 'right' }} className="tabular">
                  {v1}
                </td>
                <td style={{ textAlign: 'right' }} className="tabular">
                  {v2}
                </td>
                <td
                  style={{
                    textAlign: 'right',
                    fontWeight: 700,
                    color:
                      diff > 0
                        ? 'var(--accent-emerald)'
                        : diff < 0
                          ? 'var(--accent-crimson)'
                          : 'var(--ink-muted)',
                  }}
                  className="tabular"
                >
                  {diff > 0 ? `+${diff}` : diff}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <button
        className="btn-switch"
        onClick={() => navigate(`/player/${comparedPlayer.sofifa_id}`)}
      >
        Buka Halaman {comparedPlayer.short_name}
      </button>
    </aside>
  )
}
