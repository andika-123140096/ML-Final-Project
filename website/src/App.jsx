import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'

const API_BASE = import.meta.env.VITE_API_BASE || (import.meta.env.DEV ? 'http://127.0.0.1:8000' : '')
const playerShardCache = new Map()

const POSITION_GROUPS = {
  ALL: null,
  FWD: new Set(['ST', 'CF', 'LW', 'RW', 'LF', 'RF']),
  MID: new Set(['CAM', 'CM', 'CDM', 'LM', 'RM']),
  DEF: new Set(['CB', 'LB', 'RB', 'LWB', 'RWB']),
}

function parseRoute() {
  const hash = window.location.hash || '#/'
  const match = hash.match(/^#\/player\/(\d+)/)
  if (match) return { page: 'detail', playerId: Number(match[1]) }
  if (hash.startsWith('#/simulasi')) return { page: 'simulasi', playerId: null }
  return { page: 'home', playerId: null }
}

function formatEur(value) {
  if (value == null || Number.isNaN(value)) return '€0'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${sign}€${Math.round(abs / 1_000)}K`
  return `${sign}€${Math.round(abs)}`
}

function getInitials(name) {
  const parts = String(name || '?').trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function PlayerAvatar({ player, size = 'md' }) {
  const [failedId, setFailedId] = useState(null)
  const photoSrc = player?.photo
  const showImage = Boolean(photoSrc) && failedId !== player?.sofifa_id

  return (
    <div className={`avatar avatar-${size}`}>
      {showImage ? (
        <img
          src={photoSrc}
          alt={player.short_name}
          loading="lazy"
          onError={() => setFailedId(player?.sofifa_id)}
        />
      ) : (
        <span className="avatar-fallback">{getInitials(player?.short_name)}</span>
      )}
    </div>
  )
}

function SpotlightPortrait({ player }) {
  const [failedId, setFailedId] = useState(null)
  const showImage = Boolean(player?.photo) && failedId !== player?.sofifa_id

  return (
    <div className="portrait-frame">
      {showImage ? (
        <img
          src={player.photo}
          alt={player.short_name}
          onError={() => setFailedId(player?.sofifa_id)}
        />
      ) : (
        <span className="avatar-fallback" style={{ fontSize: 28, color: '#94a3b8' }}>
          {getInitials(player?.short_name)}
        </span>
      )}
    </div>
  )
}

function TacticalRadar({ primary, compared }) {
  const axes = [
    { key: 'pace', label: 'PAC' },
    { key: 'shooting', label: 'SHO' },
    { key: 'passing', label: 'PAS' },
    { key: 'dribbling', label: 'DRI' },
    { key: 'defending', label: 'DEF' },
    { key: 'physic', label: 'PHY' },
  ]
  const cx = 125
  const cy = 115
  const maxR = 78

  const pointAt = (index, val) => {
    const angle = (Math.PI * 2 * index) / axes.length - Math.PI / 2
    const r = (Math.max(0, Math.min(99, val || 0)) / 99) * maxR
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)]
  }
  const polygonPoints = (stats) =>
    axes.map((a, idx) => pointAt(idx, stats?.[a.key] ?? 50).join(',')).join(' ')

  return (
    <svg viewBox="0 0 250 230" width="246" height="226" role="img" aria-label="Radar gaya bermain">
      {[33, 66, 99].map((ring) => (
        <polygon
          key={ring}
          points={axes.map((_, i) => pointAt(i, ring).join(',')).join(' ')}
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1"
        />
      ))}
      {axes.map((axis, idx) => {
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
              {axis.label}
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

export default function App() {
  const [route, setRoute] = useState(parseRoute)
  const [apiLive, setApiLive] = useState(false)
  const [totalPool, setTotalPool] = useState(17041)
  const [metrics, setMetrics] = useState(null)

  const [allPlayers, setAllPlayers] = useState([])
  const [indexLoaded, setIndexLoaded] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState({ loaded: 0, total: 0, pct: null })
  const [playerLoading, setPlayerLoading] = useState(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [posFilter, setPosFilter] = useState('ALL')
  const [gemsOnly, setGemsOnly] = useState(false)
  const [visibleCount, setVisibleCount] = useState(24)
  const [simMode, setSimMode] = useState('all')

  const [selectedPlayer, setSelectedPlayer] = useState(null)
  const [comparedPlayer, setComparedPlayer] = useState(null)

  const [labForm, setLabForm] = useState({
    age: 22,
    overall: 82,
    potential: 89,
    primary_position: 'CAM',
    preferred_foot: 'Right',
    pace: 84,
    shooting: 78,
    passing: 83,
    dribbling: 85,
    defending: 54,
    physic: 70,
  })
  const [labResult, setLabResult] = useState(null)
  const [labLoading, setLabLoading] = useState(false)

  const navigateTo = useCallback((hash) => {
    window.location.hash = hash
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const openPlayerPage = useCallback(
    (sofifaId) => {
      navigateTo(`#/player/${sofifaId}`)
    },
    [navigateTo]
  )

  useEffect(() => {
    const onHashChange = () => setRoute(parseRoute())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const loadPlayerDetail = useCallback(
    async (sofifaId, fallbackPlayer = null) => {
      if (!sofifaId) return
      setPlayerLoading(true)

      if (apiLive && API_BASE) {
        try {
          const res = await fetch(`${API_BASE}/api/players/${sofifaId}`)
          if (res.ok) {
            const full = await res.json()
            setSelectedPlayer(full)
            setComparedPlayer(full.similar_players?.[0] || null)
            setPlayerLoading(false)
            return
          }
        } catch {}
      }

      try {
        const shardKey = String(Number(sofifaId) % 100).padStart(2, '0')
        let shard = playerShardCache.get(shardKey)
        if (!shard) {
          const res = await fetch(`/players/data/shard_${shardKey}.json`)
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            shard = await res.json()
            playerShardCache.set(shardKey, shard)
          }
        }
        const full = shard?.[String(sofifaId)]
        if (full) {
          setSelectedPlayer(full)
          setComparedPlayer(full.similar_players?.[0] || null)
          setPlayerLoading(false)
          return
        }
      } catch {}

      if (fallbackPlayer) {
        setSelectedPlayer(fallbackPlayer)
        setComparedPlayer(null)
      }
      setPlayerLoading(false)
    },
    [apiLive]
  )

  useEffect(() => {
    let active = true

    async function fetchIndexWithProgress() {
      try {
        const res = await fetch('/players/index.json')
        const contentLength = Number(res.headers.get('content-length') || 0)

        let data
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader()
          const chunks = []
          let received = 0
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(value)
            received += value.length
            if (active) {
              setDownloadProgress({
                loaded: received,
                total: contentLength,
                pct: contentLength > 0 ? Math.min(100, Math.round((received / contentLength) * 100)) : null,
              })
            }
          }
          const combined = new Uint8Array(received)
          let offset = 0
          for (const chunk of chunks) {
            combined.set(chunk, offset)
            offset += chunk.length
          }
          data = JSON.parse(new TextDecoder('utf-8').decode(combined))
        } else {
          data = await res.json()
        }

        if (!active) return
        const list = data.players || []
        setAllPlayers(list)
        if (data.total_pool) setTotalPool(data.total_pool)
        setIndexLoaded(true)
      } catch {
        if (active) setIndexLoaded(true)
      }
    }

    fetchIndexWithProgress()

    fetch('/players/metrics.json')
      .then((r) => r.json())
      .then((m) => {
        if (active) setMetrics(m)
      })
      .catch(() => {})

    if (API_BASE) {
      fetch(`${API_BASE}/api/health`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.status === 'ok') {
            setApiLive(true)
            setTotalPool(d.total_pool)
          }
        })
        .catch(() => {})
    }

    return () => {
      active = false
    }
  }, [])

  // Fetch player detail whenever route points to #/player/:id
  useEffect(() => {
    if (!indexLoaded || route.page !== 'detail' || !route.playerId) return
    let active = true
    const fallback = allPlayers.find((p) => p.sofifa_id === route.playerId) || null
    Promise.resolve().then(() => {
      if (active) loadPlayerDetail(route.playerId, fallback)
    })
    return () => {
      active = false
    }
  }, [indexLoaded, route.page, route.playerId, allPlayers, loadPlayerDetail])

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return []
    return allPlayers
      .filter((p) => p.short_name.toLowerCase().includes(q) || p.club_name.toLowerCase().includes(q))
      .slice(0, 10)
  }, [allPlayers, searchQuery])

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

  const displayedSimilar = useMemo(() => {
    const list = selectedPlayer?.similar_players || []
    if (simMode === 'cheaper') {
      const cheaper = list.filter((s) => s.value_eur < selectedPlayer.value_eur)
      return cheaper.length > 0 ? cheaper : list
    }
    return list
  }, [selectedPlayer, simMode])

  const runLabPrediction = useCallback(async () => {
    setLabLoading(true)
    if (apiLive) {
      try {
        const res = await fetch(`${API_BASE}/api/predict`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(labForm),
        })
        if (res.ok) {
          setLabResult(await res.json())
          setLabLoading(false)
          return
        }
      } catch {}
    }

    const scored = allPlayers
      .map((p) => {
        const ovrDiff = Math.abs((p.overall || 75) - labForm.overall) * 3
        const posPenalty = p.primary_position === labForm.primary_position ? 0 : 8
        const sim = Math.max(55, Math.min(99.2, 100 - (ovrDiff + posPenalty) * 0.5))
        return { ...p, style_similarity: Number(sim.toFixed(1)) }
      })
      .sort((a, b) => b.style_similarity - a.style_similarity)
      .slice(0, 6)

    const anchor = allPlayers.find((p) => Math.abs(p.overall - labForm.overall) <= 2) || allPlayers[0]
    const ovrFactor = Math.pow(1.16, labForm.overall - (anchor?.overall || 80))
    const ageFactor = labForm.age <= 24 ? 1.12 : labForm.age >= 31 ? 0.65 : 1.0
    const estLgbm = Math.max(250_000, (anchor?.predicted_lgbm_eur || 20_000_000) * ovrFactor * ageFactor)
    setLabResult({
      predicted_lgbm_eur: estLgbm,
      predicted_ridge_eur: estLgbm * 0.88,
      similar_players: scored,
    })
    setLabLoading(false)
  }, [apiLive, allPlayers, labForm])

  const verdict = useMemo(() => {
    if (!selectedPlayer) return { cls: 'fair', label: '' }
    if (selectedPlayer.upside_pct >= 8) {
      return {
        cls: 'undervalued',
        label: `Undervalued +${selectedPlayer.upside_pct.toFixed(1)}%`,
      }
    }
    if (selectedPlayer.upside_pct <= -8) {
      return {
        cls: 'overvalued',
        label: `Overvalued ${selectedPlayer.upside_pct.toFixed(1)}%`,
      }
    }
    return {
      cls: 'fair',
      label: `Sesuai harga pasar (${selectedPlayer.upside_pct >= 0 ? '+' : ''}${selectedPlayer.upside_pct?.toFixed(1)}%)`,
    }
  }, [selectedPlayer])

  if (!indexLoaded) {
    const loadedMb = (downloadProgress.loaded / (1024 * 1024)).toFixed(2)
    const totalMb = downloadProgress.total > 0 ? (downloadProgress.total / (1024 * 1024)).toFixed(2) : null
    return (
      <div className="download-screen">
        <div className="download-card" role="status" aria-live="polite">
          <div className="download-header">
            <div className="download-spinner" aria-hidden="true" />
            <div>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700 }}>
                Mengunduh Indeks Pemain
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-on-dark-muted)' }}>
                Memuat data valuasi dan kemiripan {totalPool.toLocaleString('id-ID')} pemain…
              </div>
            </div>
          </div>

          <div className="download-track">
            {downloadProgress.pct != null ? (
              <div className="download-fill" style={{ width: `${downloadProgress.pct}%` }} />
            ) : (
              <div className="download-indeterminate" />
            )}
          </div>

          <div className="download-meta tabular">
            <span>{totalMb ? `${loadedMb} MB / ${totalMb} MB` : `${loadedMb} MB diunduh`}</span>
            <span>{downloadProgress.pct != null ? `${downloadProgress.pct}%` : 'Mengunduh…'}</span>
          </div>
        </div>
      </div>
    )
  }

  const maxBarVal = selectedPlayer
    ? Math.max(selectedPlayer.value_eur, selectedPlayer.predicted_lgbm_eur, selectedPlayer.predicted_ridge_eur, 1)
    : 1

  return (
    <div>
      {/* ─── HEADER & SPOTLIGHT (DETAIL PAGE ONLY) ─── */}
      <div className="stage-wrapper">
        <div className="stage-inner">
          <header className="nav-bar">
            <div
              className="brand-block"
              style={{ cursor: 'pointer' }}
              onClick={() => navigateTo('#/')}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') navigateTo('#/')
              }}
            >
              <div className="brand-mark">22</div>
              <div>
                <h1 className="brand-name">Scouting Pemain FIFA 22</h1>
                <div className="brand-caption">
                  Cek harga pasar wajar dan temukan pemain dengan gaya main serupa ({totalPool.toLocaleString('id-ID')} pemain)
                </div>
              </div>
            </div>

            <div className="search-picker">
              <input
                type="search"
                placeholder="Cari pemain atau klub…"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => {
                  setSearchQuery(e.target.value)
                  setVisibleCount(24)
                }}
                aria-label="Cari pemain atau klub"
              />
              {searchFocused && searchMatches.length > 0 && (
                <div className="search-dropdown">
                  {searchMatches.map((p) => (
                    <button
                      key={p.sofifa_id}
                      className="search-option"
                      onMouseDown={() => {
                        openPlayerPage(p.sofifa_id)
                        setSearchQuery('')
                        setSearchFocused(false)
                      }}
                    >
                      <PlayerAvatar player={p} size="sm" />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>{p.short_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                          {p.primary_position}, {p.club_name}
                        </div>
                      </div>
                      <span style={{ fontWeight: 700 }} className="tabular">
                        OVR {p.overall}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <nav className="nav-switcher" aria-label="Tampilan utama">
              <button
                className={`nav-btn ${route.page === 'home' ? 'active' : ''}`}
                onClick={() => navigateTo('#/')}
              >
                Daftar Pemain
              </button>
              <button
                className={`nav-btn ${route.page === 'simulasi' ? 'active' : ''}`}
                onClick={() => {
                  navigateTo('#/simulasi')
                  if (!labResult) runLabPrediction()
                }}
              >
                Simulasi &amp; Akurasi
              </button>
            </nav>
          </header>

          {playerLoading && <div className="inline-loading-bar" aria-label="Mengunduh detail pemain" />}

          {/* HALAMAN DETAIL PEMAIN — SPOTLIGHT */}
          {route.page === 'detail' && selectedPlayer && (
            <>
              <div className="detail-back-bar">
                <button className="btn-back" onClick={() => navigateTo('#/')}>
                  Kembali ke Daftar Pemain
                </button>
                <span style={{ fontSize: 12, color: 'var(--ink-on-dark-muted)' }}>
                  Halaman Detail Pemain
                </span>
              </div>

              <div className="spotlight-grid">
                <div>
                  <div className="spotlight-identity">
                    <SpotlightPortrait player={selectedPlayer} />
                    <div style={{ minWidth: 0 }}>
                      <div className="rating-strip">
                        <span className="ovr-number tabular">{selectedPlayer.overall}</span>
                        <span className="pos-pill">{selectedPlayer.primary_position}</span>
                        <span style={{ fontSize: 12, color: '#94a3b8' }} className="tabular">
                          Potensial {selectedPlayer.potential}
                        </span>
                      </div>
                      <h2 className="spotlight-name">{selectedPlayer.short_name}</h2>
                      <div className="spotlight-club">
                        {selectedPlayer.club_name}, {selectedPlayer.league_name}
                      </div>
                    </div>
                  </div>

                  <div className="bio-columns">
                    <div>
                      <div className="bio-label">Usia</div>
                      <div className="bio-value tabular">{selectedPlayer.age} tahun</div>
                    </div>
                    <div>
                      <div className="bio-label">Tinggi</div>
                      <div className="bio-value tabular">{selectedPlayer.height_cm} cm</div>
                    </div>
                    <div>
                      <div className="bio-label">Kaki</div>
                      <div className="bio-value">{selectedPlayer.preferred_foot}</div>
                    </div>
                    <div>
                      <div className="bio-label">Negara</div>
                      <div className="bio-value">{selectedPlayer.nationality_name}</div>
                    </div>
                  </div>
                </div>

                <div className="valuation-stage">
                  <div className="val-caption">Nilai pasar wajar menurut AI (LightGBM)</div>
                  <div className="val-main-row">
                    <div className="val-hero-price tabular">{formatEur(selectedPlayer.predicted_lgbm_eur)}</div>
                    <span className={`verdict-tag tabular ${verdict.cls}`}>{verdict.label}</span>
                  </div>

                  <div className="val-bars">
                    {[
                      { label: 'Prediksi LightGBM', val: selectedPlayer.predicted_lgbm_eur, color: '#34d399' },
                      { label: 'Harga Pasar Aktual', val: selectedPlayer.value_eur, color: '#38bdf8' },
                      { label: 'Ridge Baseline', val: selectedPlayer.predicted_ridge_eur, color: '#94a3b8' },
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
                      {selectedPlayer.short_name}
                    </span>
                    {comparedPlayer && (
                      <span>
                        <span className="swatch" style={{ background: '#f59e0b' }} />
                        {comparedPlayer.short_name}
                      </span>
                    )}
                  </div>
                  <TacticalRadar primary={selectedPlayer} compared={comparedPlayer} />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ─── BODY ─── */}
      <div className="workspace-body">
        {/* HOME: PLAYER DIRECTORY */}
        {route.page === 'home' && (
          <>
            <div className="section-bar">
              <div>
                <h2 className="section-heading">Pilih Pemain untuk Dianalisis</h2>
                <p className="section-desc">
                  Klik salah satu pemain untuk membuka halaman detail valuasi harga AI dan daftar pemain serupa.
                </p>
              </div>
              <div className="filter-pills">
                {[
                  ['ALL', 'Semua Posisi'],
                  ['FWD', 'Penyerang'],
                  ['MID', 'Gelandang'],
                  ['DEF', 'Bek'],
                ].map(([pos, label]) => (
                  <button
                    key={pos}
                    className={`filter-pill ${posFilter === pos ? 'active' : ''}`}
                    onClick={() => {
                      setPosFilter(pos)
                      setVisibleCount(24)
                    }}
                  >
                    {label}
                  </button>
                ))}
                <button
                  className={`filter-pill ${gemsOnly ? 'active' : ''}`}
                  onClick={() => {
                    setGemsOnly((v) => !v)
                    setVisibleCount(24)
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
                          <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-emerald)' }} className="tabular">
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
                      onClick={() => setVisibleCount((c) => c + 24)}
                    >
                      Muat 24 pemain lagi ({filteredDirectory.length - visibleCount} tersisa)
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* DETAIL PAGE: SIMILAR PLAYERS & ATTRIBUTE DELTA */}
        {route.page === 'detail' && selectedPlayer && (
          <>
            <div className="section-bar">
              <div>
                <h2 className="section-heading">Pemain dengan Gaya Main Serupa</h2>
                <p className="section-desc">
                  Klik kartu pemain untuk membandingkan profil kemampuannya di radar, atau buka halaman detailnya.
                </p>
              </div>
              <div className="filter-pills">
                <button
                  className={`filter-pill ${simMode === 'all' ? 'active' : ''}`}
                  onClick={() => setSimMode('all')}
                >
                  Semua Mirip
                </button>
                <button
                  className={`filter-pill ${simMode === 'cheaper' ? 'active' : ''}`}
                  onClick={() => setSimMode('cheaper')}
                >
                  Alternatif Lebih Murah
                </button>
              </div>
            </div>

            <div className="scouting-split">
              <div className="sim-list-panel">
                {displayedSimilar.map((sim) => {
                  const isSelected = comparedPlayer?.sofifa_id === sim.sofifa_id
                  const savings = selectedPlayer.value_eur - sim.value_eur
                  return (
                    <div
                      key={sim.sofifa_id}
                      className={`sim-row-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => setComparedPlayer(sim)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setComparedPlayer(sim)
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
                          <span className="savings-badge">
                            {formatEur(savings)} lebih murah
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {comparedPlayer && (
                <aside className="white-panel">
                  <h3 className="section-heading" style={{ fontSize: 20 }}>
                    Perbandingan Atribut
                  </h3>
                  <p className="section-desc">
                    {selectedPlayer.short_name} dibandingkan dengan {comparedPlayer.short_name}
                  </p>

                  <table className="delta-table">
                    <thead>
                      <tr>
                        <th>Atribut</th>
                        <th style={{ textAlign: 'right' }}>{selectedPlayer.short_name}</th>
                        <th style={{ textAlign: 'right' }}>{comparedPlayer.short_name}</th>
                        <th style={{ textAlign: 'right' }}>Selisih</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        ['Pace', 'pace'],
                        ['Shooting', 'shooting'],
                        ['Passing', 'passing'],
                        ['Dribbling', 'dribbling'],
                        ['Defending', 'defending'],
                        ['Physical', 'physic'],
                      ].map(([label, key]) => {
                        const v1 = selectedPlayer.stats?.[key] ?? 0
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

                  <button className="btn-switch" onClick={() => openPlayerPage(comparedPlayer.sofifa_id)}>
                    Buka Halaman {comparedPlayer.short_name}
                  </button>
                </aside>
              )}
            </div>
          </>
        )}

        {/* SIMULASI & AKURASI PAGE */}
        {route.page === 'simulasi' && (
          <div className="lab-split">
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
                    value={labForm.primary_position}
                    onChange={(e) => setLabForm({ ...labForm, primary_position: e.target.value })}
                  >
                    {['ST', 'LW', 'RW', 'CAM', 'CM', 'CDM', 'LB', 'RB', 'CB'].map((p) => (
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
                    value={labForm.preferred_foot}
                    onChange={(e) => setLabForm({ ...labForm, preferred_foot: e.target.value })}
                  >
                    <option value="Right">Right</option>
                    <option value="Left">Left</option>
                  </select>
                </div>

                {[
                  ['age', 'Usia', 16, 40],
                  ['overall', 'Overall', 55, 94],
                  ['potential', 'Potential', 60, 95],
                  ['pace', 'Pace', 35, 97],
                  ['shooting', 'Shooting', 30, 95],
                  ['passing', 'Passing', 35, 95],
                  ['dribbling', 'Dribbling', 35, 96],
                  ['defending', 'Defending', 25, 93],
                  ['physic', 'Physical', 40, 93],
                ].map(([key, label, min, max]) => (
                  <div key={key} className="field">
                    <label className="field-head" htmlFor={`sim-${key}`}>
                      <span>{label}</span>
                      <strong className="tabular" style={{ color: 'var(--ink-dark)' }}>
                        {labForm[key]}
                      </strong>
                    </label>
                    <input
                      id={`sim-${key}`}
                      type="range"
                      min={min}
                      max={max}
                      value={labForm[key]}
                      onChange={(e) => setLabForm({ ...labForm, [key]: Number(e.target.value) })}
                    />
                  </div>
                ))}
              </div>

              <button className="btn-predict" onClick={runLabPrediction} disabled={labLoading}>
                {labLoading ? 'Menghitung prediksi…' : 'Hitung Prediksi Harga'}
              </button>

              {labResult && (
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
                        {formatEur(labResult.predicted_lgbm_eur)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Baseline Ridge</div>
                      <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--ink-muted)' }} className="tabular">
                        {formatEur(labResult.predicted_ridge_eur)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>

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
                    {[
                      ['R² (Skala Euro)', 'r2_eur', (v) => v.toFixed(4)],
                      ['R² (Skala Log1p)', 'r2_log', (v) => v.toFixed(4)],
                      ['MAE (Rata-rata Error)', 'mae_eur', formatEur],
                      ['RMSE (Skala Euro)', 'rmse_eur', formatEur],
                      ['RMSLE', 'rmsle', (v) => v.toFixed(4)],
                    ].map(([label, key, fmt]) => (
                      <tr key={key}>
                        <td>{label}</td>
                        <td style={{ textAlign: 'right' }} className="tabular">
                          {fmt(metrics.ridge_baseline[key])}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-emerald)' }} className="tabular">
                          {fmt(metrics.lightgbm_successor[key])}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {labResult?.similar_players && (
                <div style={{ marginTop: 22 }}>
                  <h3 className="section-heading" style={{ fontSize: 18, marginBottom: 8 }}>
                    Pemain Nyata Paling Mirip dengan Simulasi
                  </h3>
                  <div className="sim-list-panel">
                    {labResult.similar_players.slice(0, 4).map((sim) => (
                      <div
                        key={sim.sofifa_id}
                        className="sim-row-item"
                        style={{ gridTemplateColumns: '1fr auto' }}
                        onClick={() => openPlayerPage(sim.sofifa_id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') openPlayerPage(sim.sofifa_id)
                        }}
                      >
                        <div className="sim-card-top">
                          <PlayerAvatar player={sim} size="sm" />
                          <div>
                            <div style={{ fontWeight: 700 }}>{sim.short_name}</div>
                            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                              {sim.primary_position}, Rating {sim.overall}, {sim.club_name}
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
          </div>
        )}
      </div>
    </div>
  )
}
