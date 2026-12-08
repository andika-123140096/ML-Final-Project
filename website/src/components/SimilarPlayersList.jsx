import { formatEur } from '../utils/format'
import { PlayerAvatar } from './PlayerAvatar'

export default function SimilarPlayersList({
  primaryPlayer,
  similarPlayers,
  comparedPlayer,
  onSelectCompare,
}) {
  return (
    <div className="sim-list-panel">
      {similarPlayers.map((sim) => {
        const isSelected = comparedPlayer?.sofifa_id === sim.sofifa_id
        const savings = primaryPlayer.value_eur - sim.value_eur

        return (
          <div
            key={sim.sofifa_id}
            className={`sim-row-item ${isSelected ? 'selected' : ''}`}
            onClick={() => onSelectCompare(sim)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onSelectCompare(sim)
            }}
          >
            <div className="sim-card-top">
              <PlayerAvatar player={sim} size="md" />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{sim.short_name}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }} className="tabular">
                  {sim.primary_position}, Rating {sim.overall}, {sim.age} tahun
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{sim.club_name}</div>
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--accent-sky)' }} className="tabular">
                {sim.style_similarity?.toFixed(1)}% mirip
              </div>
              <div className="sim-bar-track">
                <div className="sim-bar-fill" style={{ width: `${sim.style_similarity || 0}%` }} />
              </div>
            </div>

            <div className="sim-row-hide-sm tabular" style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Pasar</div>
              <div style={{ fontWeight: 600 }}>{formatEur(sim.value_eur)}</div>
            </div>

            <div className="sim-row-hide-sm tabular" style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Prediksi AI</div>
              <div style={{ fontWeight: 700, color: 'var(--accent-emerald)' }}>
                {formatEur(sim.predicted_lgbm_eur)}
              </div>
              {savings > 0 && (
                <span className="savings-badge">{formatEur(savings)} lebih murah</span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
