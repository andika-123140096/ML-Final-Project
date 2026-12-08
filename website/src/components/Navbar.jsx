import { useMemo, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { usePlayers } from '../context/usePlayers'
import { PlayerAvatar } from './PlayerAvatar'

export default function Navbar() {
  const navigate = useNavigate()
  const { allPlayers, totalPool, searchQuery, setSearchQuery } = usePlayers()
  const [searchFocused, setSearchFocused] = useState(false)

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return []
    return allPlayers
      .filter((p) => p.short_name.toLowerCase().includes(q) || p.club_name.toLowerCase().includes(q))
      .slice(0, 10)
  }, [allPlayers, searchQuery])

  return (
    <header className="nav-bar">
      <Link to="/" className="brand-block">
        <div className="brand-mark">22</div>
        <div>
          <h1 className="brand-name">Scouting Pemain FIFA 22</h1>
          <div className="brand-caption">
            Cek harga pasar wajar dan temukan pemain dengan gaya main serupa ({totalPool.toLocaleString('id-ID')} pemain)
          </div>
        </div>
      </Link>

      <div className="search-picker">
        <input
          type="search"
          placeholder="Cari pemain atau klub…"
          value={searchQuery}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Cari pemain atau klub"
        />
        {searchFocused && searchMatches.length > 0 && (
          <div className="search-dropdown">
            {searchMatches.map((p) => (
              <button
                key={p.sofifa_id}
                className="search-option"
                onMouseDown={() => {
                  navigate(`/player/${p.sofifa_id}`)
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
        <NavLink to="/" end className={({ isActive }) => `nav-btn ${isActive ? 'active' : ''}`}>
          Daftar Pemain
        </NavLink>
        <NavLink to="/simulasi" className={({ isActive }) => `nav-btn ${isActive ? 'active' : ''}`}>
          Simulasi &amp; Akurasi
        </NavLink>
      </nav>
    </header>
  )
}
