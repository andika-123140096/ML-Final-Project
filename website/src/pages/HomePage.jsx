import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import PageLayout from '../components/PageLayout'
import { PlayerAvatar } from '../components/PlayerAvatar'
import { usePlayers } from '../context/usePlayers'
import { formatEur, POSITION_FILTER_OPTIONS, POSITION_GROUPS } from '../utils/format'

const PAGE_SIZE = 24

export default function HomePage() {
  const navigate = useNavigate()
  const { allPlayers, searchQuery } = usePlayers()

  const [posFilter, setPosFilter] = useState('ALL')
  const [gemsOnly, setGemsOnly] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const posSet = POSITION_GROUPS[posFilter]
    return allPlayers.filter((p) => {
      if (q && !p.short_name.toLowerCase().includes(q) && !p.club_name.toLowerCase().includes(q)) {
        return false
      }
      if (posSet && !posSet.has(p.primary_position)) return false
      if (gemsOnly && (p.upside_pct || 0) < 10) return false
      return true
    })
  }, [allPlayers, searchQuery, posFilter, gemsOnly])

  const openPlayerPage = (sofifaId) => {
    navigate(`/player/${sofifaId}`)
  }

  return (
    <PageLayout>
      <div className="section-bar">
        <div>
          <h2 className="section-heading">Pilih Pemain untuk Dianalisis</h2>
          <p className="section-desc">
            Klik salah satu pemain untuk membuka halaman detail valuasi harga AI dan daftar pemain serupa.
          </p>
        </div>

        <div className="filter-pills">
          {POSITION_FILTER_OPTIONS.map(([pos, label]) => (
            <button
              key={pos}
              className={`filter-pill ${posFilter === pos ? 'active' : ''}`}
              onClick={() => {
                setPosFilter(pos)
                setVisibleCount(PAGE_SIZE)
              }}
            >
              {label}
            </button>
          ))}
          <button
            className={`filter-pill ${gemsOnly ? 'active' : ''}`}
            onClick={() => {
              setGemsOnly((v) => !v)
              setVisibleCount(PAGE_SIZE)
            }}
          >
            Di bawah harga pasar
          </button>
        </div>
      </div>

      {filteredDirectory.length === 0 ? (
        <div className="white-panel" style={{ textAlign: 'center', padding: 36 }}>
          Tidak ada pemain yang cocok dengan pencarian atau filter saat ini.
        </div>
      ) : (
        <>
          <div className="roster-table-wrap">
            <table className="roster-table">
              <thead>
                <tr>
                  <th>Pemain</th>
                  <th>Posisi</th>
                  <th style={{ textAlign: 'right' }}>Rating</th>
                  <th style={{ textAlign: 'right' }}>Usia</th>
                  <th style={{ textAlign: 'right' }}>Harga Pasar</th>
                  <th style={{ textAlign: 'right' }}>Prediksi AI</th>
                  <th style={{ textAlign: 'right' }}>Selisih</th>
                </tr>
              </thead>
              <tbody>
                {filteredDirectory.slice(0, visibleCount).map((p) => (
                  <tr
                    key={p.sofifa_id}
                    onClick={() => openPlayerPage(p.sofifa_id)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') openPlayerPage(p.sofifa_id)
                    }}
                  >
                    <td>
                      <div className="sim-card-top">
                        <PlayerAvatar player={p} size="sm" />
                        <div>
                          <div style={{ fontWeight: 600 }}>{p.short_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{p.club_name}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{p.primary_position}</span>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }} className="tabular">
                      {p.overall}
                    </td>
                    <td style={{ textAlign: 'right', color: 'var(--ink-muted)' }} className="tabular">
                      {p.age}
                    </td>
                    <td style={{ textAlign: 'right' }} className="tabular">
                      {formatEur(p.value_eur)}
                    </td>
                    <td
                      style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-emerald)' }}
                      className="tabular"
                    >
                      {formatEur(p.predicted_lgbm_eur)}
                    </td>
                    <td
                      style={{
                        textAlign: 'right',
                        fontWeight: 600,
                        color:
                          p.upside_pct >= 8
                            ? 'var(--accent-emerald)'
                            : p.upside_pct <= -8
                              ? 'var(--accent-crimson)'
                              : 'var(--ink-muted)',
                      }}
                      className="tabular"
                    >
                      {p.upside_pct >= 0 ? '+' : ''}
                      {p.upside_pct?.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {visibleCount < filteredDirectory.length && (
            <div className="pagination-bar">
              <button
                className="filter-pill"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              >
                Muat {PAGE_SIZE} pemain lagi ({filteredDirectory.length - visibleCount} tersisa)
              </button>
            </div>
          )}
        </>
      )}
    </PageLayout>
  )
}
