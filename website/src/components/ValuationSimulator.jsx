import { formatEur } from '../utils/format'

const POSITIONS = ['ST', 'LW', 'RW', 'CAM', 'CM', 'CDM', 'LB', 'RB', 'CB']

const SLIDER_FIELDS = [
  ['age', 'Usia', 16, 40],
  ['overall', 'Overall', 55, 94],
  ['potential', 'Potential', 60, 95],
  ['pace', 'Pace', 35, 97],
  ['shooting', 'Shooting', 30, 95],
  ['passing', 'Passing', 35, 95],
  ['dribbling', 'Dribbling', 35, 96],
  ['defending', 'Defending', 25, 93],
  ['physic', 'Physical', 40, 93],
]

export default function ValuationSimulator({ form, onChange, onPredict, loading, result }) {
  return (
    <section className="white-panel">
      <h2 className="section-heading" style={{ fontSize: 22 }}>
        Simulasi Prediksi Harga LightGBM
      </h2>
      <p className="section-desc">
        Uji sensitivitas harga pasar wajar dengan mengubah rating, usia, posisi, dan 6 atribut teknis pemain.
      </p>

      <div className="slider-grid">
        <div className="field">
          <label className="field-head" htmlFor="sim-pos">
            Posisi
          </label>
          <select
            id="sim-pos"
            value={form.primary_position}
            onChange={(e) => onChange({ ...form, primary_position: e.target.value })}
          >
            {POSITIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="field-head" htmlFor="sim-foot">
            Kaki Dominan
          </label>
          <select
            id="sim-foot"
            value={form.preferred_foot}
            onChange={(e) => onChange({ ...form, preferred_foot: e.target.value })}
          >
            <option value="Right">Right</option>
            <option value="Left">Left</option>
          </select>
        </div>

        {SLIDER_FIELDS.map(([key, label, min, max]) => (
          <div key={key} className="field">
            <label className="field-head" htmlFor={`sim-${key}`}>
              <span>{label}</span>
              <strong className="tabular" style={{ color: 'var(--ink-dark)' }}>
                {form[key]}
              </strong>
            </label>
            <input
              id={`sim-${key}`}
              type="range"
              min={min}
              max={max}
              value={form[key]}
              onChange={(e) => onChange({ ...form, [key]: Number(e.target.value) })}
            />
          </div>
        ))}
      </div>

      <button className="btn-predict" onClick={onPredict} disabled={loading}>
        {loading ? 'Menghitung prediksi…' : 'Hitung Prediksi Harga'}
      </button>

      {result && (
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border-light)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Prediksi LightGBM</div>
              <div
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 34,
                  fontWeight: 700,
                  color: 'var(--accent-emerald)',
                }}
                className="tabular"
              >
                {formatEur(result.predicted_lgbm_eur)}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Baseline Ridge</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--ink-muted)' }} className="tabular">
                {formatEur(result.predicted_ridge_eur)}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
