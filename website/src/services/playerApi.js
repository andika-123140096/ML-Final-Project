export const API_BASE =
  import.meta.env.VITE_API_BASE || (import.meta.env.DEV ? 'http://127.0.0.1:8000' : '')

const playerShardCache = new Map()

export async function fetchPlayersIndex(onProgress) {
  const res = await fetch('/players/index.json')
  const contentLength = Number(res.headers.get('content-length') || 0)

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader()
    const chunks = []
    let received = 0

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      received += value.length
      if (onProgress) {
        onProgress({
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
    return JSON.parse(new TextDecoder('utf-8').decode(combined))
  }

  return res.json()
}

export async function fetchMetrics() {
  const res = await fetch('/players/metrics.json')
  if (!res.ok) return null
  return res.json()
}

export async function checkApiHealth() {
  if (!API_BASE) return null
  try {
    const res = await fetch(`${API_BASE}/api/health`)
    if (!res.ok) return null
    const data = await res.json()
    return data?.status === 'ok' ? data : null
  } catch {
    return null
  }
}

export async function fetchPlayerDetail(sofifaId, { apiLive = false, fallbackPlayer = null } = {}) {
  if (!sofifaId) return fallbackPlayer

  if (apiLive && API_BASE) {
    try {
      const res = await fetch(`${API_BASE}/api/players/${sofifaId}`)
      if (res.ok) {
        return await res.json()
      }
    } catch {
      // Fallback to static shard
    }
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
    if (full) return full
  } catch {
    // Fallback to index entry
  }

  return fallbackPlayer
}

export async function predictPlayerValue(labForm, { apiLive = false, allPlayers = [] } = {}) {
  if (apiLive && API_BASE) {
    try {
      const res = await fetch(`${API_BASE}/api/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(labForm),
      })
      if (res.ok) {
        return await res.json()
      }
    } catch {
      // Fallback to client-side approximation
    }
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

  return {
    predicted_lgbm_eur: estLgbm,
    predicted_ridge_eur: estLgbm * 0.88,
    similar_players: scored,
  }
}
