import { useNavigate } from 'react-router-dom'
import { formatEur } from '../utils/format'
import { PlayerAvatar } from './PlayerAvatar'

const METRIC_ROWS = [
  ['R² (Skala Euro)', 'r2_eur', (v) => v.toFixed(4)],
  ['R² (Skala Log1p)', 'r2_log', (v) => v.toFixed(4)],
  ['MAE (Rata-rata Error)', 'mae_eur', formatEur],
  ['RMSE (Skala Euro)', 'rmse_eur', formatEur],
  ['RMSLE', 'rmsle', (v) => v.toFixed(4)],
]

export default function ModelAccuracyPanel({ metrics, similarPlayers }) {
  const navigate = useNavigate()

  return (
    <section className="white-panel">
      <h2 className="section-heading" style={{ fontSize: 22 }}>
        Akurasi Prediksi Model
      </h2>
      <p className="section-desc">
        Diujikan pada data terpisah tanpa memakai data gaji atau klausul rilis agar murni menilai kemampuan di lapangan.
      </p>

      <div className="kpi-strip">
        <div className="kpi-tile">
          <div className="kpi-val tabular">0.9613</div>
          <div className="kpi-lbl">R² Skala Euro</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-val tabular">-77%</div>
          <div className="kpi-lbl">Error MAE vs Ridge</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-val tabular">0.9986</div>
          <div className="kpi-lbl">R² Skala Log1p</div>
        </div>
      </div>

      {metrics && (
        <table className="delta-table" style={{ marginTop: 16 }}>
          <thead>
            <tr>
              <th>Metrik Evaluasi</th>
              <th style={{ textAlign: 'right' }}>Ridge Baseline</th>
              <th style={{ textAlign: 'right', color: 'var(--accent-emerald)' }}>LightGBM</th>
            </tr>
          </thead>
          <tbody>
            {METRIC_ROWS.map(([label, key, fmt]) => (
              <tr key={key}>
                <td>{label}</td>
                <td style={{ textAlign: 'right' }} className="tabular">
                  {fmt(metrics.ridge_baseline[key])}
                </td>
                <td
                  style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-emerald)' }}
                  className="tabular"
                >
                  {fmt(metrics.lightgbm_successor[key])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {similarPlayers && (
        <div style={{ marginTop: 22 }}>
          <h3 className="section-heading" style={{ fontSize: 18, marginBottom: 8 }}>
            Pemain Nyata Paling Mirip dengan Simulasi
          </h3>
          <div className="sim-list-panel">
            {similarPlayers.slice(0, 4).map((sim) => (
              <div
                key={sim.sofifa_id}
                className="sim-row-item"
                style={{ gridTemplateColumns: '1fr auto' }}
                onClick={() => navigate(`/player/${sim.sofifa_id}`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') navigate(`/player/${sim.sofifa_id}`)
                }}
              >
                <div className="sim-card-top">
                  <PlayerAvatar player={sim} size="sm" />
                  <div>
                    <div style={{ fontWeight: 700 }}>{sim.short_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                      {sim.primary_position} · Usia {sim.age} · Rating {sim.overall} · {sim.club_name}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }} className="tabular">
                  <div style={{ fontWeight: 700, color: 'var(--accent-sky)' }}>{sim.style_similarity}%</div>
                  <div style={{ fontSize: 12 }}>{formatEur(sim.value_eur)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
