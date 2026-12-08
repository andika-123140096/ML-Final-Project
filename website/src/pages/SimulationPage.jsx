import { useCallback, useEffect, useState } from 'react'
import ModelAccuracyPanel from '../components/ModelAccuracyPanel'
import PageLayout from '../components/PageLayout'
import ValuationSimulator from '../components/ValuationSimulator'
import { usePlayers } from '../context/usePlayers'
import { predictPlayerValue } from '../services/playerApi'

const INITIAL_FORM = {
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
}

export default function SimulationPage() {
  const { allPlayers, apiLive, metrics } = usePlayers()
  const [labForm, setLabForm] = useState(INITIAL_FORM)
  const [labResult, setLabResult] = useState(null)
  const [labLoading, setLabLoading] = useState(false)

  const runPrediction = useCallback(async () => {
    setLabLoading(true)
    const result = await predictPlayerValue(labForm, { apiLive, allPlayers })
    setLabResult(result)
    setLabLoading(false)
  }, [apiLive, allPlayers, labForm])

  useEffect(() => {
    let active = true
    predictPlayerValue(INITIAL_FORM, { apiLive, allPlayers }).then((result) => {
      if (active) setLabResult(result)
    })
    return () => {
      active = false
    }
  }, [apiLive, allPlayers])

  return (
    <PageLayout>
      <div className="lab-split">
        <ValuationSimulator
          form={labForm}
          onChange={setLabForm}
          onPredict={runPrediction}
          loading={labLoading}
          result={labResult}
        />
        <ModelAccuracyPanel
          metrics={metrics}
          similarPlayers={labResult?.similar_players}
        />
      </div>
    </PageLayout>
  )
}
