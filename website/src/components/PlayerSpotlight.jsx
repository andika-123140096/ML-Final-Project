import { Link } from 'react-router-dom'
import { formatEur, getValuationVerdict } from '../utils/format'
import { SpotlightPortrait } from './PlayerAvatar'
import TacticalRadar from './TacticalRadar'

export default function PlayerSpotlight({ player, comparedPlayer }) {
  if (!player) return null

  const verdict = getValuationVerdict(player)
  const maxBarVal = Math.max(
    player.value_eur,
    player.predicted_lgbm_eur,
    player.predicted_ridge_eur,
    1
  )

  return (
    <>
      <div className="detail-back-bar">
        <Link to="/" className="btn-back">
          Kembali ke Daftar Pemain
        </Link>
        <span style={{ fontSize: 12, color: 'var(--ink-on-dark-muted)' }}>
          Halaman Detail Pemain
        </span>
      </div>

      <div className="spotlight-grid">
        <div>
          <div className="spotlight-identity">
            <SpotlightPortrait player={player} />
            <div style={{ minWidth: 0 }}>
              <div className="rating-strip">
                <span className="ovr-number tabular">{player.overall}</span>
                <span className="pos-pill">{player.primary_position}</span>
                <span style={{ fontSize: 12, color: '#94a3b8' }} className="tabular">
                  Potensial {player.potential}
                </span>
              </div>
              <h2 className="spotlight-name">{player.short_name}</h2>
              <div className="spotlight-club">
                {player.club_name}, {player.league_name}
              </div>
            </div>
          </div>

          <div className="bio-columns">
            <div>
              <div className="bio-label">Usia</div>
              <div className="bio-value tabular">{player.age} tahun</div>
            </div>
            <div>
              <div className="bio-label">Tinggi</div>
              <div className="bio-value tabular">{player.height_cm} cm</div>
            </div>
            <div>
              <div className="bio-label">Kaki</div>
              <div className="bio-value">{player.preferred_foot}</div>
            </div>
            <div>
              <div className="bio-label">Negara</div>
              <div className="bio-value">{player.nationality_name}</div>
            </div>
          </div>
        </div>

        <div className="valuation-stage">
          <div className="val-caption">Nilai pasar wajar menurut AI (LightGBM)</div>
          <div className="val-main-row">
            <div className="val-hero-price tabular">{formatEur(player.predicted_lgbm_eur)}</div>
            <span className={`verdict-tag tabular ${verdict.cls}`}>{verdict.label}</span>
          </div>

          <div className="val-bars">
            {[
              { label: 'Prediksi LightGBM', val: player.predicted_lgbm_eur, color: '#34d399' },
              { label: 'Harga Pasar Aktual', val: player.value_eur, color: '#38bdf8' },
              { label: 'Ridge Baseline', val: player.predicted_ridge_eur, color: '#94a3b8' },
            ].map((row) => (
              <div key={row.label} className="val-bar-row">
                <span style={{ color: '#cbd5e1' }}>{row.label}</span>
                <div className="val-bar-track">
                  <div
                    className="val-bar-fill"
                    style={{
                      width: `${Math.max(4, (row.val / maxBarVal) * 100)}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </div>
                <strong className="tabular" style={{ textAlign: 'right' }}>
                  {formatEur(row.val)}
                </strong>
              </div>
            ))}
          </div>
        </div>

        <div className="spotlight-radar">
          <div className="radar-legend-row">
            <span>
              <span className="swatch" style={{ background: '#38bdf8' }} />
              {player.short_name}
            </span>
            {comparedPlayer && (
              <span>
                <span className="swatch" style={{ background: '#f59e0b' }} />
                {comparedPlayer.short_name}
              </span>
            )}
          </div>
          <TacticalRadar primary={player} compared={comparedPlayer} />
        </div>
      </div>
    </>
  )
}
