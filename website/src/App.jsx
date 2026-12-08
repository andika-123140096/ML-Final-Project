import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import DownloadScreen from './components/DownloadScreen'
import { PlayersProvider } from './context/PlayersContext'
import { usePlayers } from './context/usePlayers'
import HomePage from './pages/HomePage'
import PlayerDetailPage from './pages/PlayerDetailPage'
import SimulationPage from './pages/SimulationPage'
import './App.css'

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [pathname])
  return null
}

function AppRoutes() {
  const { indexLoaded, downloadProgress, totalPool } = usePlayers()

  if (!indexLoaded) {
    return <DownloadScreen progress={downloadProgress} totalPool={totalPool} />
  }

  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/player/:id" element={<PlayerDetailPage />} />
        <Route path="/simulasi" element={<SimulationPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export default function App() {
  return (
    <PlayersProvider>
      <AppRoutes />
    </PlayersProvider>
  )
}
