import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AttributeComparison from '../components/AttributeComparison'
import PageLayout from '../components/PageLayout'
import PlayerSpotlight from '../components/PlayerSpotlight'
import SimilarPlayersList from '../components/SimilarPlayersList'
import { usePlayers } from '../context/usePlayers'
import { fetchPlayerDetail } from '../services/playerApi'

export default function PlayerDetailPage() {
  const { id } = useParams()
  const playerId = Number(id)
  const { allPlayers, apiLive } = usePlayers()

  const [selectedPlayer, setSelectedPlayer] = useState(null)
  const [comparedPlayer, setComparedPlayer] = useState(null)
  const [simMode, setSimMode] = useState('all')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const fallbackPlayer = allPlayers.find((p) => p.sofifa_id === playerId) || null

    Promise.resolve().then(() => {
      if (active) setLoading(true)
    })

    fetchPlayerDetail(playerId, { apiLive, fallbackPlayer }).then((detail) => {
      if (!active) return
      setSelectedPlayer(detail)
      setComparedPlayer(detail?.similar_players?.[0] || null)
      setSimMode('all')
      setLoading(false)
    })

    return () => {
      active = false
    }
  }, [playerId, allPlayers, apiLive])

  const displayedSimilar = useMemo(() => {
    const list = selectedPlayer?.similar_players || []
    if (simMode === 'cheaper') {
      const cheaper = list.filter((s) => s.value_eur < selectedPlayer.value_eur)
      return cheaper.length > 0 ? cheaper : list
    }
    return list
  }, [selectedPlayer, simMode])

  return (
    <PageLayout
      loading={loading}
      stageContent={<PlayerSpotlight player={selectedPlayer} comparedPlayer={comparedPlayer} />}
    >
      {!loading && !selectedPlayer ? (
        <div className="white-panel" style={{ textAlign: 'center', padding: 36 }}>
          <p style={{ marginBottom: 14 }}>Pemain tidak ditemukan.</p>
          <Link to="/" className="filter-pill active" style={{ textDecoration: 'none' }}>
            Kembali ke Daftar Pemain
          </Link>
        </div>
      ) : (
        selectedPlayer && (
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
              <SimilarPlayersList
                primaryPlayer={selectedPlayer}
                similarPlayers={displayedSimilar}
                comparedPlayer={comparedPlayer}
                onSelectCompare={setComparedPlayer}
              />
              <AttributeComparison
                primaryPlayer={selectedPlayer}
                comparedPlayer={comparedPlayer}
              />
            </div>
          </>
        )
      )}
    </PageLayout>
  )
}
