import { useEffect, useMemo, useState } from 'react'
import { checkApiHealth, fetchMetrics, fetchPlayersIndex } from '../services/playerApi'
import { PlayersContext } from './usePlayers'

export function PlayersProvider({ children }) {
  const [apiLive, setApiLive] = useState(false)
  const [totalPool, setTotalPool] = useState(17041)
  const [metrics, setMetrics] = useState(null)
  const [allPlayers, setAllPlayers] = useState([])
  const [indexLoaded, setIndexLoaded] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState({ loaded: 0, total: 0, pct: null })
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    let active = true

    fetchPlayersIndex((progress) => {
      if (active) setDownloadProgress(progress)
    })
      .then((data) => {
        if (!active) return
        setAllPlayers(data.players || [])
        if (data.total_pool) setTotalPool(data.total_pool)
        setIndexLoaded(true)
      })
      .catch(() => {
        if (active) setIndexLoaded(true)
      })

    fetchMetrics()
      .then((m) => {
        if (active && m) setMetrics(m)
      })
      .catch(() => {})

    checkApiHealth().then((health) => {
      if (active && health) {
        setApiLive(true)
        if (health.total_pool) setTotalPool(health.total_pool)
      }
    })

    return () => {
      active = false
    }
  }, [])

  const value = useMemo(
    () => ({
      apiLive,
      totalPool,
      metrics,
      allPlayers,
      indexLoaded,
      downloadProgress,
      searchQuery,
      setSearchQuery,
    }),
    [apiLive, totalPool, metrics, allPlayers, indexLoaded, downloadProgress, searchQuery]
  )

  return <PlayersContext.Provider value={value}>{children}</PlayersContext.Provider>
}
