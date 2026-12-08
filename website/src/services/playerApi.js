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

const POS_GROUP_MAP = {
  ST: 'FWD',
  CF: 'FWD',
  LW: 'FWD',
  RW: 'FWD',
  LF: 'FWD',
  RF: 'FWD',
  CAM: 'MID',
  CM: 'MID',
  CDM: 'MID',
  LM: 'MID',
  RM: 'MID',
  CB: 'DEF',
  LB: 'DEF',
  RB: 'DEF',
  LWB: 'DEF',
  RWB: 'DEF',
  GK: 'GK',
}

function getPlayerStats(p) {
  if (Array.isArray(p.s) && p.s.length === 6) return p.s
  if (p.stats) {
    return [
      p.stats.pace ?? 65,
      p.stats.shooting ?? 60,
      p.stats.passing ?? 65,
      p.stats.dribbling ?? 65,
      p.stats.defending ?? 55,
      p.stats.physic ?? 65,
    ]
  }
  return null
}

function ageValueCurve(age) {
  // Approximate FIFA 22 log-value age curve (peaks around 22-25, decays steeply after 28)
  if (age <= 24) return 0.015 * (age - 20)
  if (age <= 27) return 0.06 - 0.025 * (age - 24)
  return -0.015 - 0.11 * (age - 27)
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
        const data = await res.json()
        return { ...data, source: 'live' }
      }
    } catch {
      // Fallback to client-side kNN interpolation
    }
  }

  if (!allPlayers.length) {
    return {
      predicted_lgbm_eur: 0,
      predicted_ridge_eur: 0,
      similar_players: [],
      source: 'offline',
    }
  }

  const targetStats = [
    Number(labForm.pace ?? 70),
    Number(labForm.shooting ?? 65),
    Number(labForm.passing ?? 70),
    Number(labForm.dribbling ?? 70),
    Number(labForm.defending ?? 55),
    Number(labForm.physic ?? 70),
  ]
  const targetStatMean = targetStats.reduce((sum, v) => sum + v, 0) / 6
  const targetGroup = POS_GROUP_MAP[labForm.primary_position] || 'MID'

  const evaluated = allPlayers.map((p) => {
    const pAge = p.age ?? 25
    const pOvr = p.overall ?? 75
    const pPot = p.potential ?? pOvr
    const pGroup = POS_GROUP_MAP[p.primary_position] || 'MID'

    const posDiff =
      p.primary_position === labForm.primary_position ? 0 : pGroup === targetGroup ? 0.8 : 2.0
    const footDiff =
      p.preferred_foot && labForm.preferred_foot && p.preferred_foot !== labForm.preferred_foot ? 0.45 : 0

    const pStats = getPlayerStats(p)
    let statTerm = 0
    let pStatMean = targetStatMean
    if (pStats) {
      let sq = 0
      let sum = 0
      for (let i = 0; i < 6; i++) {
        const d = (pStats[i] - targetStats[i]) / 10
        sq += d * d
        sum += pStats[i]
      }
      statTerm = sq / 6
      pStatMean = sum / 6
    }

    // Similarity distance: uses all attributes (age, overall, potential, position, foot, 6 technical stats)
    const sAge = (pAge - labForm.age) / 3.0
    const sOvr = (pOvr - labForm.overall) / 3.5
    const sPot = (pPot - labForm.potential) / 4.5
    const simDistSq =
      sAge * sAge * 1.5 +
      sOvr * sOvr * 1.6 +
      sPot * sPot * 0.8 +
      posDiff * posDiff * 1.2 +
      footDiff * footDiff +
      statTerm * 2.4

    // Valuation kNN distance: heavier weight on overall, potential, and age
    const vOvr = (pOvr - labForm.overall) / 2.0
    const vPot = (pPot - labForm.potential) / 3.0
    const vAge = (pAge - labForm.age) / 2.5
    const valDistSq =
      vOvr * vOvr * 2.8 +
      vPot * vPot * 1.4 +
      vAge * vAge * 1.5 +
      posDiff * posDiff * 0.9 +
      footDiff * footDiff * 0.25 +
      statTerm * 1.1

    return { p, simDistSq, valDistSq, pAge, pOvr, pPot, pStatMean }
  })

  // Top 6 most similar players across all attributes
  const scored = [...evaluated]
    .sort((a, b) => a.simDistSq - b.simDistSq)
    .slice(0, 6)
    .map(({ p, simDistSq }) => {
      const dist = Math.sqrt(simDistSq)
      const sim = Math.max(15, Math.min(99.5, 100 * Math.exp(-dist * 0.22)))
      return { ...p, style_similarity: Number(sim.toFixed(1)) }
    })

  // Inverse-distance weighted kNN in log1p space + smooth residual adjustments
  const neighbors = evaluated.sort((a, b) => a.valDistSq - b.valDistSq).slice(0, 15)
  let sumW = 0
  let sumLogLgbm = 0
  let sumLogRidge = 0
  let avgOvr = 0
  let avgPot = 0
  let avgAge = 0
  let avgStatMean = 0

  for (const n of neighbors) {
    const w = 1 / (n.valDistSq + 0.08)
    const lgbmVal = Math.max(50_000, n.p.predicted_lgbm_eur || n.p.value_eur || 1_000_000)
    const ridgeVal = Math.max(50_000, n.p.predicted_ridge_eur || lgbmVal * 0.88)
    sumW += w
    sumLogLgbm += w * Math.log1p(lgbmVal)
    sumLogRidge += w * Math.log1p(ridgeVal)
    avgOvr += w * n.pOvr
    avgPot += w * n.pPot
    avgAge += w * n.pAge
    avgStatMean += w * n.pStatMean
  }

  avgOvr /= sumW
  avgPot /= sumW
  avgAge /= sumW
  avgStatMean /= sumW

  const residualLog =
    (labForm.overall - avgOvr) * 0.145 +
    (labForm.potential - avgPot) * 0.045 +
    (ageValueCurve(labForm.age) - ageValueCurve(avgAge)) +
    (targetStatMean - avgStatMean) * 0.008 +
    (labForm.preferred_foot === 'Left' ? 0.012 : 0)

  const estLgbm = Math.max(100_000, Math.expm1(sumLogLgbm / sumW + residualLog))
  const estRidge = Math.max(100_000, Math.expm1(sumLogRidge / sumW + residualLog * 0.92))

  return {
    predicted_lgbm_eur: Math.round(estLgbm),
    predicted_ridge_eur: Math.round(estRidge),
    similar_players: scored,
    source: 'offline',
  }
}
