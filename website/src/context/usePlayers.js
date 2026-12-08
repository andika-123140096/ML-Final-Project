import { createContext, useContext } from 'react'

export const PlayersContext = createContext(null)

export function usePlayers() {
  const ctx = useContext(PlayersContext)
  if (!ctx) {
    throw new Error('usePlayers must be used within a PlayersProvider')
  }
  return ctx
}
