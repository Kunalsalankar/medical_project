import { useEffect, useMemo, useRef, useState } from 'react'

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

function toNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : NaN
}

function clamp01(x) {
  if (x < 0) return 0
  if (x > 1) return 1
  return x
}

function format2(n) {
  return Number.isFinite(n) ? n.toFixed(2) : '—'
}

function summarizeAiError(msg) {
  const m = String(msg || '').trim()
  if (!m) return ''
  const lower = m.toLowerCase()

  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return 'AI unavailable: quota/rate-limit exceeded'
  }
  if (lower.includes('api key') && lower.includes('not') && lower.includes('set')) {
    return 'AI not configured: missing API key'
  }
  if (lower.includes('not found') && lower.includes('model')) {
    return 'AI configuration issue: model not found'
  }
  if (m.length <= 80) return m
  return `${m.slice(0, 80)}…`
}

function buildWavePath({ width, height, amplitude = 1, offset = 0, cycles = 2, phase = 0 }) {
  const w = Math.max(10, Number(width) || 10)
  const h = Math.max(10, Number(height) || 10)
  const amp = Number.isFinite(amplitude) ? amplitude : 1
  const off = Number.isFinite(offset) ? offset : 0
  const c = Number.isFinite(cycles) ? cycles : 2
  const ph = Number.isFinite(phase) ? phase : 0
  const mid = h / 2 + off
  const points = 64

  let d = ''
  for (let i = 0; i <= points; i += 1) {
    const t = i / points
    const x = t * w
    const y = mid - Math.sin((t * Math.PI * 2 * c) + ph) * amp
    d += `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)} `
  }
  return d.trim()
}

function buildLinePath(points, xKey, yKey, width, height, pad = 10) {
  if (!points?.length) return ''
  const xs = points.map((p) => Number(p[xKey]))
  const ys = points.map((p) => Number(p[yKey]))
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const dx = maxX - minX || 1
  const dy = maxY - minY || 1

  const sx = (x) => pad + ((x - minX) / dx) * (width - pad * 2)
  const sy = (y) => height - pad - ((y - minY) / dy) * (height - pad * 2)

  return points
    .map((p, i) => {
      const x = sx(Number(p[xKey]))
      const y = sy(Number(p[yKey]))
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
}

function SimpleLineChart({ title, points, xKey, yKey, yUnit, stroke = '#0ea5e9' }) {
  const width = 520
  const height = 160
  const d = buildLinePath(points, xKey, yKey, width, height)
  const last = points?.length ? points[points.length - 1] : null
  const lastVal = last ? Number(last[yKey]) : NaN

  return (
    <div className="chart">
      <div className="chartHeader">
        <div className="chartTitle">{title}</div>
        <div className="chartMeta">
          Latest: {Number.isFinite(lastVal) ? `${lastVal.toFixed(2)} ${yUnit}` : '—'}
        </div>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="chartSvg" role="img" aria-label={title}>
        <rect x="0" y="0" width={width} height={height} rx="12" className="chartBg" />
        <path d={d} fill="none" stroke={stroke} strokeWidth="3" />
      </svg>
    </div>
  )
}

function useAnimatedValue(target, durationMs = 650) {
  const [value, setValue] = useState(target)
  const rafRef = useRef(0)
  const fromRef = useRef(target)
  const startRef = useRef(0)
  const targetRef = useRef(target)
  const valueRef = useRef(target)

  useEffect(() => {
    valueRef.current = value
  }, [value])

  useEffect(() => {
    targetRef.current = target
    cancelAnimationFrame(rafRef.current)

    const from = Number.isFinite(valueRef.current) ? valueRef.current : target
    fromRef.current = from
    startRef.current = performance.now()

    const tick = (now) => {
      const t = clamp01((now - startRef.current) / durationMs)
      const eased = 1 - Math.pow(1 - t, 3)
      const next = fromRef.current + (targetRef.current - fromRef.current) * eased
      setValue(next)
      if (t < 1) rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [target])

  return value
}

export default function App() {
  const [deviceMode, setDeviceMode] = useState('Ventilator')
  const [requirementsText, setRequirementsText] = useState(
    'Design a safe ventilator. Must alarm on high pressure, keep oxygen >= 21%, provide >= 30 min backup battery, and keep enclosure temp < 42°C.'
  )

  const [ventTidalVolume, setVentTidalVolume] = useState('500')
  const [ventAirwayPressure, setVentAirwayPressure] = useState('25')
  const [ventOxygen, setVentOxygen] = useState('30')
  const [ventBatteryBackupMin, setVentBatteryBackupMin] = useState('45')
  const [ventEnclosureTemp, setVentEnclosureTemp] = useState('35')

  const [standardName, setStandardName] = useState('ISO 60601')

  const [requiredBatteryLife, setRequiredBatteryLife] = useState('24')
  const [customMaxTempLimit, setCustomMaxTempLimit] = useState('45')
  const [customRequiredAccuracy, setCustomRequiredAccuracy] = useState('0.2')

  const [batteryComponentId, setBatteryComponentId] = useState('')
  const [sensorComponentId, setSensorComponentId] = useState('')
  const [mcuComponentId, setMcuComponentId] = useState('')

  const [components, setComponents] = useState(null)
  const [componentsError, setComponentsError] = useState('')

  const [powerDissipation, setPowerDissipation] = useState('1')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [designResult, setDesignResult] = useState(null)
  const [ventWhatIf, setVentWhatIf] = useState(null)

  const [showAiErrorDetails, setShowAiErrorDetails] = useState(false)

  const [whatIfStatus, setWhatIfStatus] = useState('')
  const [whatIfError, setWhatIfError] = useState('')

  const [lastBasePayload, setLastBasePayload] = useState(null)

  const kpiRef = useRef(null)

  const [whatIfBatteryPercent, setWhatIfBatteryPercent] = useState('100')
  const [whatIfAmbientTemp, setWhatIfAmbientTemp] = useState('0')
  const [whatIfSensorError, setWhatIfSensorError] = useState(false)

  const [faultSensorFailure, setFaultSensorFailure] = useState(false)
  const [faultOverheating, setFaultOverheating] = useState(false)
  const [faultBatteryDrop, setFaultBatteryDrop] = useState(false)

  const targetBatteryLife = result?.battery_life ?? 0
  const targetFinalTemp = result?.final_temperature ?? 25
  const animBatteryLife = useAnimatedValue(targetBatteryLife)
  const animFinalTemp = useAnimatedValue(targetFinalTemp)

  const ventSim = ventWhatIf?.simulation || designResult?.simulation || null
  const targetVentPressure = ventSim?.airway_pressure_cmh2o ?? 0
  const targetVentOxygen = ventSim?.oxygen_percentage ?? 0
  const targetVentBattery = ventSim?.battery_backup_minutes ?? 0
  const targetVentTemp = ventSim?.enclosure_temp_c ?? 25
  const animVentPressure = useAnimatedValue(targetVentPressure)
  const animVentOxygen = useAnimatedValue(targetVentOxygen)
  const animVentBattery = useAnimatedValue(targetVentBattery)
  const animVentTemp = useAnimatedValue(targetVentTemp)

  useEffect(() => {
    let cancelled = false
    async function loadComponents() {
      try {
        const res = await fetch(`${API_URL}/components`)
        if (!res.ok) throw new Error(`Failed to load components (${res.status})`)
        const db = await res.json()
        if (cancelled) return
        setComponents(db)
        setComponentsError('')
        const firstBattery = db?.batteries?.[0]?.id || ''
        const firstSensor = db?.sensors?.[0]?.id || ''
        const firstMcu = db?.mcus?.[0]?.id || ''
        setBatteryComponentId((v) => v || firstBattery)
        setSensorComponentId((v) => v || firstSensor)
        setMcuComponentId((v) => v || firstMcu)
      } catch (e) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : String(e)
          setComponentsError(msg)
        }
      }
    }
    loadComponents()
    return () => {
      cancelled = true
    }
  }, [])

  const selectedSensor = useMemo(() => {
    const items = components?.sensors || []
    return items.find((x) => x.id === sensorComponentId) || null
  }, [components, sensorComponentId])

  const selectedBattery = useMemo(() => {
    const items = components?.batteries || []
    return items.find((x) => x.id === batteryComponentId) || null
  }, [components, batteryComponentId])

  const selectedMcu = useMemo(() => {
    const items = components?.mcus || []
    return items.find((x) => x.id === mcuComponentId) || null
  }, [components, mcuComponentId])

  const derivedNotes = useMemo(() => {
    const sensorAcc = selectedSensor?.accuracy_c
    if (typeof sensorAcc === 'number') {
      if (sensorAcc <= 0.1) return 'Selected sensor: high accuracy.'
      if (sensorAcc <= 0.5) return 'Selected sensor: standard accuracy.'
      return 'Selected sensor: low accuracy.'
    }
    const acc = toNumber(customRequiredAccuracy)
    if (!Number.isFinite(acc)) return ''
    if (acc <= 0) return 'Accuracy must be > 0.'
    if (acc <= 0.1) return 'Tight accuracy requirement.'
    if (acc <= 0.5) return 'Standard accuracy requirement.'
    return 'Loose accuracy requirement.'
  }, [customRequiredAccuracy, selectedSensor])

  const standardPreview = useMemo(() => {
    if (standardName === 'ISO 60601') return { max_temp_limit: 42, min_accuracy: 0.1 }
    return {
      max_temp_limit: toNumber(customMaxTempLimit),
      min_accuracy: toNumber(customRequiredAccuracy)
    }
  }, [standardName, customMaxTempLimit, customRequiredAccuracy])

  const canRun = Boolean(batteryComponentId && sensorComponentId && mcuComponentId)

  async function runSimulation() {
    setError('')
    setWhatIfError('')
    setWhatIfStatus('')
    setResult(null)
    setDesignResult(null)
    setVentWhatIf(null)

    if (!canRun) {
      setError('Please select battery, sensor, and MCU components.')
      return
    }

    const payload = {
      standard_name: standardName,
      required_battery_life: toNumber(requiredBatteryLife),
      max_temp_limit: toNumber(customMaxTempLimit),
      required_accuracy: toNumber(customRequiredAccuracy),
      battery_component_id: batteryComponentId,
      sensor_component_id: sensorComponentId,
      mcu_component_id: mcuComponentId,
      power_dissipation: toNumber(powerDissipation)
    }

    for (const [k, v] of Object.entries(payload)) {
      if (typeof v === 'number' && !Number.isFinite(v)) {
        setError(`Invalid number for ${k.replaceAll('_', ' ')}`)
        return
      }
    }

    setLoading(true)
    try {
      const res = await fetch(`${API_URL}/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) {
        const text = await res.text()
        throw new Error(text || `Request failed (${res.status})`)
      }
      const data = await res.json()
      setLastBasePayload(payload)
      setResult(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function runDesign() {
    setError('')
    setWhatIfError('')
    setWhatIfStatus('')
    setResult(null)
    setDesignResult(null)
    setVentWhatIf(null)

    const req = (requirementsText || '').trim()
    if (!req) {
      setError('Please enter requirements.')
      return
    }

    const payload = {
      device_type: 'Mechanical Ventilator (Class III)',
      requirements: req,
      ventilator_inputs: {
        tidal_volume_ml: toNumber(ventTidalVolume),
        airway_pressure_cmh2o: toNumber(ventAirwayPressure),
        oxygen_percentage: toNumber(ventOxygen),
        battery_backup_minutes: toNumber(ventBatteryBackupMin),
        enclosure_temp_c: toNumber(ventEnclosureTemp)
      }
    }

    for (const [k, v] of Object.entries(payload.ventilator_inputs)) {
      if (typeof v === 'number' && !Number.isFinite(v)) {
        setError(`Invalid number for ${k.replaceAll('_', ' ')}`)
        return
      }
    }

    setLoading(true)
    try {
      const res = await fetch(`${API_URL}/design`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) {
        const txt = await res.text()
        throw new Error(`Design request failed (${res.status}): ${txt}`)
      }
      const data = await res.json()
      setDesignResult(data)
      requestAnimationFrame(() => {
        kpiRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function runWhatIf() {
    setError('')
    setWhatIfError('')
    setWhatIfStatus('Starting what-if simulation…')

    if (deviceMode === 'Ventilator') {
      if (!designResult?.simulation) {
        const msg = 'Run Ventilator Design first to establish a baseline.'
        setError(msg)
        setWhatIfError(msg)
        setWhatIfStatus('')
        return
      }

      const batteryPct = toNumber(whatIfBatteryPercent)
      const ambientDelta = toNumber(whatIfAmbientTemp)
      if (!Number.isFinite(batteryPct) || !Number.isFinite(ambientDelta)) {
        const msg = 'Invalid what-if inputs.'
        setError(msg)
        setWhatIfError(msg)
        setWhatIfStatus('')
        return
      }

      const base = designResult.simulation

      const pct = Math.max(0, Math.min(100, batteryPct)) / 100
      const extraHeat = ambientDelta
      const forcedHeat = faultOverheating ? 12 : 0
      const temp = (Number(base.enclosure_temp_c) || 25) + extraHeat + forcedHeat

      const baseBackup = Number(base.battery_backup_minutes) || 0
      const batteryDropFactor = faultBatteryDrop ? 0.6 : 1
      const backup = Math.max(0, baseBackup * pct * batteryDropFactor)

      const baseO2 = Number(base.oxygen_percentage) || 0
      const o2Penalty = faultSensorFailure || whatIfSensorError ? 6 : 0
      const oxygen = Math.max(0, Math.min(100, baseO2 - o2Penalty))

      const basePaw = Number(base.airway_pressure_cmh2o) || 0
      const pawSpike = faultSensorFailure ? 4 : 0
      const pressure = Math.max(0, basePaw + pawSpike)

      const sim = {
        airway_pressure_cmh2o: pressure,
        oxygen_percentage: oxygen,
        battery_backup_minutes: backup,
        enclosure_temp_c: temp
      }

      const violations = []
      if (pressure > 35) violations.push('High airway pressure detected (Paw > 35 cmH2O).')
      if (oxygen < 21) violations.push('Low oxygen delivery detected (FiO2 < 21%).')
      if (backup < 30) violations.push('Backup battery below required threshold (< 30 min).')
      if (temp > 42) violations.push('Enclosure temperature exceeds limit (> 42°C).')
      if (faultSensorFailure || whatIfSensorError) violations.push('Sensor fault injected (unstable readings).')

      setVentWhatIf({ simulation: sim, violations })
      setWhatIfStatus('What-if applied to Ventilator twin.')
      return
    }

    if (!lastBasePayload) {
      const msg = 'Run the main simulation first to establish a baseline.'
      setError(msg)
      setWhatIfError(msg)
      setWhatIfStatus('')
      return
    }

    const payload = {
      base: lastBasePayload,
      battery_percent: toNumber(whatIfBatteryPercent),
      ambient_temperature: toNumber(whatIfAmbientTemp),
      sensor_error_enabled: Boolean(whatIfSensorError),
      faults: {
        force_sensor_failure: Boolean(faultSensorFailure),
        force_overheating: Boolean(faultOverheating),
        force_battery_drop: Boolean(faultBatteryDrop)
      }
    }

    if (!Number.isFinite(payload.battery_percent) || !Number.isFinite(payload.ambient_temperature)) {
      const msg = 'Invalid what-if inputs.'
      setError(msg)
      setWhatIfError(msg)
      setWhatIfStatus('')
      return
    }

    setLoading(true)
    try {
      const res = await fetch(`${API_URL}/whatif`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) {
        const text = await res.text()
        throw new Error(text || `Request failed (${res.status})`)
      }
      const data = await res.json()
      setResult(data)
      setWhatIfStatus('What-if simulation completed.')
      requestAnimationFrame(() => {
        kpiRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(msg)
      setWhatIfError(msg)
      setWhatIfStatus('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page">
      <header className="header">
        <div>
          <h1>SysDesign-AI Lite</h1>
          <p className="sub">
            {deviceMode === 'Ventilator'
              ? 'Mechanical Ventilator – GenAI Design Twin'
              : 'Digital Thermometer – Design Validation (Digital Twin)'}
          </p>
        </div>
      </header>

      <div className="grid">
        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h2>Device</h2>
          <div className="formGrid">
            <label>
              <span>Device type</span>
              <select value={deviceMode} onChange={(e) => setDeviceMode(e.target.value)}>
                <option value="Ventilator">Mechanical Ventilator (Class III)</option>
                <option value="Thermometer">Digital Thermometer (Legacy)</option>
              </select>
            </label>
          </div>
        </section>

        {deviceMode === 'Ventilator' ? (
          <section className="card" style={{ gridColumn: '1 / -1' }}>
            <h2>Ventilator Inputs</h2>
            <div className="formGrid">
              <label>
                <span>Requirements (RAG + Gemini)</span>
                <textarea value={requirementsText} onChange={(e) => setRequirementsText(e.target.value)} rows={5} />
              </label>

              <div className="miniGrid">
                <label>
                  <span>Tidal volume (mL)</span>
                  <input value={ventTidalVolume} onChange={(e) => setVentTidalVolume(e.target.value)} />
                </label>
                <label>
                  <span>Airway pressure (cmH2O)</span>
                  <input value={ventAirwayPressure} onChange={(e) => setVentAirwayPressure(e.target.value)} />
                </label>
                <label>
                  <span>Oxygen (%)</span>
                  <input value={ventOxygen} onChange={(e) => setVentOxygen(e.target.value)} />
                </label>
                <label>
                  <span>Battery backup (min)</span>
                  <input value={ventBatteryBackupMin} onChange={(e) => setVentBatteryBackupMin(e.target.value)} />
                </label>
                <label>
                  <span>Enclosure temp (°C)</span>
                  <input value={ventEnclosureTemp} onChange={(e) => setVentEnclosureTemp(e.target.value)} />
                </label>
              </div>

              <div className="actions">
                <button onClick={runDesign} disabled={loading}>
                  {loading ? 'Running…' : 'Run Ventilator Design'}
                </button>
              </div>

              {error ? <div className="error">{error}</div> : null}
            </div>
          </section>
        ) : null}

        {deviceMode === 'Thermometer' ? (
          <>
        <section className="card">
          <h2>Standard & Requirements</h2>

          <div className="formGrid">
            <label>
              <span>Select Standard</span>
              <select value={standardName} onChange={(e) => setStandardName(e.target.value)}>
                <option value="ISO 60601">ISO 60601</option>
                <option value="Custom">Custom</option>
              </select>
            </label>

            <label>
              <span>Required battery life (hours)</span>
              <input value={requiredBatteryLife} onChange={(e) => setRequiredBatteryLife(e.target.value)} />
            </label>

            <label>
              <span>Custom max allowed temperature (°C)</span>
              <input value={customMaxTempLimit} onChange={(e) => setCustomMaxTempLimit(e.target.value)} disabled={standardName !== 'Custom'} />
            </label>

            <label>
              <span>Custom required accuracy (°C)</span>
              <input value={customRequiredAccuracy} onChange={(e) => setCustomRequiredAccuracy(e.target.value)} disabled={standardName !== 'Custom'} />
            </label>
          </div>

          <div className="note">{derivedNotes}</div>

          <div className="stdBox">
            <div className="stdTitle">Retrieved standard limits</div>
            <div className="stdRow">
              <div className="stdKey">Max temp limit</div>
              <div className="stdVal">{Number.isFinite(standardPreview.max_temp_limit) ? `${standardPreview.max_temp_limit} °C` : '—'}</div>
            </div>
            <div className="stdRow">
              <div className="stdKey">Min accuracy</div>
              <div className="stdVal">{Number.isFinite(standardPreview.min_accuracy) ? `±${standardPreview.min_accuracy} °C` : '—'}</div>
            </div>
            <div className="stdStatus">Standard Loaded Successfully</div>
          </div>
        </section>

        <section className="card">
          <h2>Component Selection</h2>

          <div className="formGrid">
            <label>
              <span>Battery</span>
              <select value={batteryComponentId} onChange={(e) => setBatteryComponentId(e.target.value)} disabled={!components}>
                {(components?.batteries || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Sensor</span>
              <select value={sensorComponentId} onChange={(e) => setSensorComponentId(e.target.value)} disabled={!components}>
                {(components?.sensors || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>MCU</span>
              <select value={mcuComponentId} onChange={(e) => setMcuComponentId(e.target.value)} disabled={!components}>
                {(components?.mcus || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Power dissipation (W)</span>
              <input value={powerDissipation} onChange={(e) => setPowerDissipation(e.target.value)} />
            </label>
          </div>

          <div className="miniGrid">
            <div className="miniItem">
              <div className="miniKey">Auto-filled capacity</div>
              <div className="miniVal">{selectedBattery ? `${selectedBattery.capacity_mah} mAh` : '—'}</div>
            </div>
            <div className="miniItem">
              <div className="miniKey">Auto-filled current draw</div>
              <div className="miniVal">{selectedMcu ? `${selectedMcu.current_draw_ma} mA` : '—'}</div>
            </div>
            <div className="miniItem">
              <div className="miniKey">Auto-filled accuracy</div>
              <div className="miniVal">{selectedSensor ? `±${selectedSensor.accuracy_c} °C` : '—'}</div>
            </div>
            <div className="miniItem">
              <div className="miniKey">Estimated cost</div>
              <div className="miniVal">{result ? `$${result.estimated_cost.toFixed(0)}` : '—'}</div>
            </div>
          </div>

          <div className="actions">
            <button onClick={runSimulation} disabled={loading}>
              {loading ? 'Running…' : 'Run Simulation'}
            </button>
          </div>

          {componentsError ? <div className="error">{componentsError}</div> : null}

          {error ? <div className="error">{error}</div> : null}
        </section>
          </>
        ) : null}

        <section className="card twin" style={{ gridColumn: '1 / -1' }}>
          <h2>Digital Twin Simulation</h2>

          {deviceMode === 'Ventilator' ? (
            !designResult ? (
              <div className="empty">Run Ventilator Design to see the ventilator twin update in real-time.</div>
            ) : (
              <div className="ventTwin">
                <div className="ventLeft">
                  <div className="ventDevice">
                    <div className={`ventAlarm ${(ventWhatIf?.violations || designResult.violations)?.length ? 'bad' : 'ok'}`}>
                      <div className="ventAlarmLeft">ALARM</div>
                      <div className="ventAlarmMsg">
                        {(ventWhatIf?.violations || designResult.violations)?.length
                          ? (ventWhatIf?.violations || designResult.violations)[0]
                          : 'No active alarms'}
                      </div>
                      <div className="ventAlarmRight">
                        <span className={`ventLed ${designResult.safety_status === 'Safe' ? 'ok' : 'bad'}`} />
                        <span className={`ventLed ${designResult.compliance_status === 'Compliant' ? 'ok' : 'bad'}`} />
                      </div>
                    </div>

                    <div className="ventBezel">
                      <div className="ventHeader">
                        <div className="ventBrand">MECH VENT</div>
                        <div className="ventMode">SIM / DIGITAL TWIN</div>
                      </div>

                      <div className="ventMain">
                        <div className="ventWavePanel">
                          <div className="ventWaveTitle">Airway Pressure</div>
                          <div className="ventWaveMeta">Paw {format2(animVentPressure)} cmH2O</div>
                          <svg className="ventWave" viewBox="0 0 520 140" role="img" aria-label="Pressure waveform">
                            <rect x="0" y="0" width="520" height="140" rx="16" className="ventWaveBg" />
                            <path
                              d={buildWavePath({
                                width: 520,
                                height: 140,
                                amplitude: 18 + clamp01(animVentPressure / 40) * 32,
                                cycles: 2.5,
                                phase: performance.now() / 900
                              })}
                              className="ventWaveLine pressure"
                            />
                          </svg>
                        </div>

                        <div className="ventWavePanel">
                          <div className="ventWaveTitle">Flow</div>
                          <div className="ventWaveMeta">FiO2 {format2(animVentOxygen)}%</div>
                          <svg className="ventWave" viewBox="0 0 520 140" role="img" aria-label="Flow waveform">
                            <rect x="0" y="0" width="520" height="140" rx="16" className="ventWaveBg" />
                            <path
                              d={buildWavePath({
                                width: 520,
                                height: 140,
                                amplitude: 12 + clamp01(animVentOxygen / 100) * 26,
                                cycles: 3,
                                phase: performance.now() / 820
                              })}
                              className="ventWaveLine flow"
                            />
                          </svg>
                        </div>
                      </div>

                      <div className="ventControls">
                        <div className="ventControlBlock">
                          <div className="ventControlLabel">FiO2</div>
                          <div className="ventKnob">
                            <div
                              className="ventKnobDot"
                              style={{
                                transform: `rotate(${Math.round(clamp01(animVentOxygen / 100) * 260 - 130)}deg)`
                              }}
                            />
                          </div>
                          <div className="ventControlValue">{format2(animVentOxygen)} %</div>
                        </div>

                        <div className="ventControlBlock">
                          <div className="ventControlLabel">Paw Limit</div>
                          <div className="ventKnob">
                            <div
                              className="ventKnobDot"
                              style={{
                                transform: `rotate(${Math.round(clamp01(animVentPressure / 60) * 260 - 130)}deg)`
                              }}
                            />
                          </div>
                          <div className="ventControlValue">{format2(animVentPressure)} cmH2O</div>
                        </div>

                        <div className="ventButtons">
                          <div className={`ventBtn ${designResult.safety_status === 'Safe' ? 'ok' : 'bad'}`}>SAFETY</div>
                          <div className={`ventBtn ${designResult.compliance_status === 'Compliant' ? 'ok' : 'bad'}`}>COMPLIANCE</div>
                          <div className={`ventBtn ${designResult.risk_level === 'Low' ? 'ok' : 'bad'}`}>RISK</div>
                        </div>

                        <div className="ventFooter">
                          <div className="ventFooterItem">
                            <div className="ventFooterKey">Backup</div>
                            <div className="ventFooterVal">{format2(animVentBattery)} min</div>
                          </div>
                          <div className="ventFooterItem">
                            <div className="ventFooterKey">Temp</div>
                            <div className="ventFooterVal">{format2(animVentTemp)} °C</div>
                          </div>
                          <div className="ventFooterItem">
                            <div className="ventFooterKey">Mode</div>
                            <div className="ventFooterVal">SIM</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="ventRight">
                  <div className="twinItem">
                    <div className="twinLabel">Active alarms / violations</div>
                    {(ventWhatIf?.violations || designResult.violations)?.length ? (
                      <ul className="suggestions">
                        {(ventWhatIf?.violations || designResult.violations).map((v, idx) => (
                          <li key={idx}>{v}</li>
                        ))}
                      </ul>
                    ) : (
                      <div className="empty">No active violations.</div>
                    )}
                  </div>

                  {designResult.ai_error ? (
                    <div className="twinItem">
                      <div className="twinLabel">AI status</div>
                      <div className="aiStatus">
                        <div className="aiStatusTop">
                          <div className="aiStatusText">{summarizeAiError(designResult.ai_error)}</div>
                          <button
                            type="button"
                            className="aiStatusToggle"
                            onClick={() => setShowAiErrorDetails((v) => !v)}
                          >
                            {showAiErrorDetails ? 'Hide details' : 'Show details'}
                          </button>
                        </div>
                        {showAiErrorDetails ? (
                          <div className="error aiError">{designResult.ai_error}</div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  <div className="twinItem">
                    <div className="twinLabel">AI suggestions</div>
                    {designResult.suggestions?.length ? (
                      <ul className="suggestions">
                        {designResult.suggestions.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    ) : (
                      <div className="empty">No suggestions.</div>
                    )}
                  </div>
                </div>
              </div>
            )
          ) : !result ? (
            <div className="empty">Run a simulation to see the twin update in real-time.</div>
          ) : (
            <div className="twinGrid">
              <div className="twinItem">
                <div className="twinLabel">Thermal model</div>
                <div className="thermoWrap">
                  {(() => {
                    const limit = result?.standard_limits?.max_temp_limit_c
                    const denom = Number.isFinite(limit) && limit > 0 ? limit : 1
                    const level = clamp01(animFinalTemp / denom)
                    const over = Number.isFinite(limit) ? animFinalTemp > limit : false
                    return (
                      <>
                        <div className="thermo">
                          <div className="thermoFill" style={{ height: `${Math.round(level * 100)}%` }} />
                        </div>
                        <div className="twinReadout">
                          <div className="twinValue">{format2(animFinalTemp)} °C</div>
                          <div className={`badge ${over ? 'bad' : 'ok'}`}>{over ? 'Over limit' : 'Within limit'}</div>
                          <div className="twinMeta">Limit: {format2(limit)} °C</div>
                        </div>
                      </>
                    )
                  })()}
                </div>
              </div>

              <div className="twinItem">
                <div className="twinLabel">Power / battery model</div>
                <div className="batteryWrap">
                  {(() => {
                    const req = toNumber(requiredBatteryLife)
                    const denom = Number.isFinite(req) && req > 0 ? req : 1
                    const pct = clamp01(animBatteryLife / denom)
                    const low = Number.isFinite(req) ? animBatteryLife < req : false
                    return (
                      <>
                        <div className="battery">
                          <div className="batteryCap" />
                          <div className="batteryBody">
                            <div
                              className={`batteryFill ${low ? 'bad' : 'ok'}`}
                              style={{ width: `${Math.round(pct * 100)}%` }}
                            />
                          </div>
                        </div>
                        <div className="twinReadout">
                          <div className="twinValue">{format2(animBatteryLife)} hours</div>
                          <div className={`badge ${low ? 'warn' : 'ok'}`}>{low ? 'Below requirement' : 'Meets requirement'}</div>
                          <div className="twinMeta">Required: {format2(req)} hours</div>
                        </div>
                      </>
                    )
                  })()}
                </div>
              </div>
            </div>
          )}
        </section>

        <section ref={kpiRef} className="card kpi" style={{ gridColumn: '1 / -1' }}>
          <h2>KPI Dashboard</h2>

          {deviceMode === 'Ventilator' ? (
            !designResult ? (
              <div className="empty">Run Ventilator Design to see results.</div>
            ) : (
              <>
                <div className="kpiGrid kpiGrid2">
                  <div className="kpiItem">
                    <div className="kpiLabel">Compliance status</div>
                    <div className={`pill ${designResult.compliance_status === 'Compliant' ? 'ok' : 'bad'}`}>{designResult.compliance_status}</div>
                  </div>
                  <div className="kpiItem">
                    <div className="kpiLabel">Safety status</div>
                    <div className={`pill ${designResult.safety_status === 'Safe' ? 'ok' : 'bad'}`}>{designResult.safety_status}</div>
                  </div>
                  <div className="kpiItem">
                    <div className="kpiLabel">Risk</div>
                    <div className={`pill ${designResult.risk_level === 'Low' ? 'ok' : 'bad'}`}>{designResult.risk_level} (Score {designResult.risk_score})</div>
                  </div>
                </div>

                <div className="kpiGrid" style={{ marginTop: 10 }}>
                  <div className="kpiItem">
                    <div className="kpiLabel">Airway pressure</div>
                    <div className="kpiValue">{format2(ventSim?.airway_pressure_cmh2o)} cmH2O</div>
                  </div>
                  <div className="kpiItem">
                    <div className="kpiLabel">Oxygen</div>
                    <div className="kpiValue">{format2(ventSim?.oxygen_percentage)} %</div>
                  </div>
                  <div className="kpiItem">
                    <div className="kpiLabel">Backup battery</div>
                    <div className="kpiValue">{format2(ventSim?.battery_backup_minutes)} min</div>
                  </div>
                  <div className="kpiItem">
                    <div className="kpiLabel">Enclosure temp</div>
                    <div className="kpiValue">{format2(ventSim?.enclosure_temp_c)} °C</div>
                  </div>

                  <div className="kpiItem" style={{ gridColumn: '1 / -1' }}>
                    <div className="kpiLabel">Retrieved standard clauses (top matches)</div>
                    {designResult.retrieved_chunks?.length ? (
                      <ul className="suggestions">
                        {designResult.retrieved_chunks.map((c, idx) => (
                          <li key={idx}>
                            <span className="mono">[{c.source}]</span> {c.text}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="empty">No retrieved chunks.</div>
                    )}
                  </div>
                </div>
              </>
            )
          ) : (
            !result ? (
              <div className="empty">Run a simulation to see results.</div>
            ) : (
            <>
              <div className="kpiGrid kpiGrid2">
                <div className="kpiItem">
                  <div className="kpiLabel">Compliance %</div>
                  <div className="kpiValue">{result.compliance_percent}%</div>
                </div>

                <div className="kpiItem">
                  <div className="kpiLabel">Safety status</div>
                  <div className={`pill ${result.safety_status === 'Safe' ? 'ok' : 'bad'}`}>{result.safety_status}</div>
                </div>

                <div className="kpiItem">
                  <div className="kpiLabel">Risk level</div>
                  <div className={`pill ${result.risk_level === 'Low' ? 'ok' : 'bad'}`}>{result.risk_level} (Score {result.risk_score})</div>
                </div>

                <div className="kpiItem">
                  <div className="kpiLabel">Estimated cost</div>
                  <div className="kpiValue">${result.estimated_cost.toFixed(0)}</div>
                </div>

                <div className="kpiItem">
                  <div className="kpiLabel">Estimated time saved</div>
                  <div className="kpiValue">{result.estimated_time_saved_hours.toFixed(0)} hours</div>
                </div>
              </div>

              <div className="kpiGrid" style={{ marginTop: 10 }}>
                <div className="kpiItem">
                  <div className="kpiLabel">Battery life</div>
                  <div className="kpiValue">{result.battery_life.toFixed(2)} hours</div>
                </div>

                <div className="kpiItem">
                  <div className="kpiLabel">Final temperature</div>
                  <div className="kpiValue">{result.final_temperature.toFixed(2)} °C</div>
                </div>

                <div className="kpiItem">
                  <div className="kpiLabel">Effective accuracy</div>
                  <div className="kpiValue">±{result.effective_accuracy.toFixed(2)} °C</div>
                </div>

                <div className="kpiItem">
                  <div className="kpiLabel">Compliance status</div>
                  <div className={`pill ${result.compliance_status === 'Compliant' ? 'ok' : 'bad'}`}>{result.compliance_status}</div>
                </div>

                <div className="kpiItem" style={{ gridColumn: '1 / -1' }}>
                  <div className="kpiLabel">Standard</div>
                  <div className="stdInline">
                    <div className="stdChip">{result.standard_loaded_message}</div>
                    <div className="stdInlineMeta">
                      Max temp: {result.standard_limits.max_temp_limit_c}°C | Min accuracy: ±{result.standard_limits.min_accuracy_c}°C
                    </div>
                  </div>
                </div>

                <div className="kpiItem" style={{ gridColumn: '1 / -1' }}>
                  <div className="kpiLabel">Suggestions</div>
                  {result.suggestions?.length ? (
                    <ul className="suggestions">
                      {result.suggestions.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">No suggestions. Design looks good.</div>
                  )}
                </div>

                <div className="kpiItem" style={{ gridColumn: '1 / -1' }}>
                  <div className="kpiLabel">System response</div>
                  {result.system_response?.length ? (
                    <ul className="suggestions">
                      {result.system_response.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">No system events.</div>
                  )}
                </div>

                <div className="kpiItem" style={{ gridColumn: '1 / -1' }}>
                  <div className="kpiLabel">Recommended Fix</div>
                  {result.recommended_fixes?.length ? (
                    <ul className="suggestions">
                      {result.recommended_fixes.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">No fixes required.</div>
                  )}
                </div>
              </div>
            </>
          ))}
        </section>

        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h2>Engineering Breakdown</h2>
          {!result ? (
            <div className="empty">Run a simulation to see breakdowns.</div>
          ) : (
            <details className="breakdown" open>
              <summary>Expand: Power, Thermal, Battery-life, Risk</summary>
              <div className="breakdownBody">
                <div className="breakdownBlock">
                  <div className="breakdownTitle">Power calculation breakdown</div>
                  <pre className="mono">{`Battery Capacity = ${selectedBattery?.capacity_mah ?? '—'} mAh\nCurrent Draw = ${selectedMcu?.current_draw_ma ?? '—'} mA\n\nBattery Life = Capacity / Current\n= ${selectedBattery?.capacity_mah ?? '—'} / ${selectedMcu?.current_draw_ma ?? '—'}\n= ${result.battery_life.toFixed(2)} hours\n\nPower = Voltage × Current\n= ${format2(result.power_breakdown?.voltage_v)}V × ${format2(result.power_breakdown?.current_a)}A\n= ${format2(result.power_breakdown?.power_w)} W`}</pre>
                </div>

                <div className="breakdownBlock">
                  <div className="breakdownTitle">Thermal model used</div>
                  <pre className="mono">{`T_final = T_ambient + (Power × Thermal Resistance)\n\nT_ambient = ${format2(result.thermal_breakdown?.ambient_c)}°C\nPower = ${format2(result.thermal_breakdown?.power_w)}W\nThermal Resistance = ${format2(result.thermal_breakdown?.thermal_resistance_c_per_w)} °C/W\n\nTemperature Rise = ${format2(result.thermal_breakdown?.temperature_rise_c)}°C\nT_final = ${format2(result.thermal_breakdown?.final_temperature_c)}°C`}</pre>
                </div>

                <div className="breakdownBlock">
                  <div className="breakdownTitle">Risk score logic</div>
                  <pre className="mono">{`Risk Score (demo model)\n+3 if thermal limit exceeded\n+3 if accuracy degraded vs standard\n+3 if safety trigger activated\n\nThermal = ${result.risk_breakdown?.thermal ?? 0}\nAccuracy = ${result.risk_breakdown?.accuracy ?? 0}\nSafety trigger = ${result.risk_breakdown?.safety_trigger ?? 0}\nTotal = ${result.risk_breakdown?.total ?? 0}`}</pre>
                </div>
              </div>
            </details>
          )}
        </section>

        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h2>Graphs</h2>
          {!result ? (
            <div className="empty">Run a simulation to generate curves.</div>
          ) : (
            <div className="chartsGrid">
              <SimpleLineChart
                title="Temperature vs Time"
                points={result.temperature_series}
                xKey="t_s"
                yKey="temp_c"
                yUnit="°C"
                stroke="#ef4444"
              />
              <SimpleLineChart
                title="Battery Discharge Curve"
                points={result.battery_series}
                xKey="t_h"
                yKey="battery_percent"
                yUnit="%"
                stroke="#22c55e"
              />
            </div>
          )}
        </section>

        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h2>MVP Hardware Mapping</h2>
          <details className="breakdown">
            <summary>Hardware used in MVP (example) + Digital Twin mapping</summary>
            <div className="breakdownBody">
              <div className="breakdownBlock">
                <div className="breakdownTitle">Hardware Used in MVP</div>
                <ul className="suggestions">
                  <li>ESP32 (or similar MCU)</li>
                  <li>Temperature sensor (DS18B20 / NTC / digital sensor)</li>
                  <li>Li-ion battery (e.g., 220mAh / 500mAh)</li>
                  <li>Voltage sensing (ADC divider)</li>
                  <li>Current sensing (INA219 / shunt-based)</li>
                </ul>
              </div>
              <div className="breakdownBlock">
                <div className="breakdownTitle">Digital Twin → Real Hardware</div>
                <ul className="suggestions">
                  <li>Battery model → measured discharge curve from voltage sensor</li>
                  <li>Current draw model → measured MCU + sensor current</li>
                  <li>Thermal model → measured surface temperature vs time</li>
                  <li>Accuracy model → calibrated sensor error (test points)</li>
                </ul>
              </div>
            </div>
          </details>
        </section>

        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h2>What-If Analysis</h2>

          <div className="formGrid formGrid2">
            <label>
              <span>Battery level (%)</span>
              <input value={whatIfBatteryPercent} onChange={(e) => setWhatIfBatteryPercent(e.target.value)} />
            </label>

            <label>
              <span>Ambient temperature delta (°C)</span>
              <input value={whatIfAmbientTemp} onChange={(e) => setWhatIfAmbientTemp(e.target.value)} />
            </label>
          </div>

          <div className="toggleRow">
            <label className="toggle">
              <input type="checkbox" checked={whatIfSensorError} onChange={(e) => setWhatIfSensorError(e.target.checked)} />
              <span>Sensor error toggle</span>
            </label>
          </div>

          <div className="faultGrid">
            <label className="toggle">
              <input type="checkbox" checked={faultSensorFailure} onChange={(e) => setFaultSensorFailure(e.target.checked)} />
              <span>Force Sensor Failure</span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={faultOverheating} onChange={(e) => setFaultOverheating(e.target.checked)} />
              <span>Force Overheating</span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={faultBatteryDrop} onChange={(e) => setFaultBatteryDrop(e.target.checked)} />
              <span>Force Battery Drop</span>
            </label>
          </div>

          <div className="actions">
            <button onClick={runWhatIf} disabled={loading}>
              {loading ? 'Running…' : 'Run What-If Simulation'}
            </button>
          </div>

          {whatIfStatus ? <div className="statusBox">{whatIfStatus}</div> : null}
          {whatIfError ? <div className="error">{whatIfError}</div> : null}

          {result && whatIfStatus ? (
            <div className="whatIfSnapshot">
              <div className="whatIfTitle">What-If Result Snapshot</div>
              <div className="whatIfGrid">
                <div className="whatIfItem">
                  <div className="whatIfKey">Battery life</div>
                  <div className="whatIfVal">{result.battery_life.toFixed(2)} hours</div>
                </div>
                <div className="whatIfItem">
                  <div className="whatIfKey">Final temperature</div>
                  <div className="whatIfVal">{result.final_temperature.toFixed(2)} °C</div>
                </div>
                <div className="whatIfItem">
                  <div className="whatIfKey">Effective accuracy</div>
                  <div className="whatIfVal">±{result.effective_accuracy.toFixed(2)} °C</div>
                </div>
                <div className="whatIfItem">
                  <div className="whatIfKey">Safety</div>
                  <div className={`pill ${result.safety_status === 'Safe' ? 'ok' : 'bad'}`}>{result.safety_status}</div>
                </div>
                <div className="whatIfItem">
                  <div className="whatIfKey">Compliance</div>
                  <div className={`pill ${result.compliance_status === 'Compliant' ? 'ok' : 'bad'}`}>{result.compliance_status}</div>
                </div>
                <div className="whatIfItem">
                  <div className="whatIfKey">Risk</div>
                  <div className={`pill ${result.risk_level === 'Low' ? 'ok' : 'bad'}`}>{result.risk_level} ({result.risk_score})</div>
                </div>
              </div>
            </div>
          ) : null}
        </section>

        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h2>Traceability</h2>
          {!result ? (
            <div className="empty">Run a simulation to generate traceability.</div>
          ) : (
            <details className="trace">
              <summary>Requirement → Standard → Simulation Result</summary>
              <div className="traceBody">
                {(result.traceability || []).map((t, idx) => (
                  <div key={idx} className="traceRow">
                    <div className="traceReq">{t.requirement}</div>
                    <div className="traceStd">{t.standard}</div>
                    <div className="traceRes">{t.simulation_result}</div>
                    <div className={`traceComp ${t.compliance === 'PASS' ? 'ok' : 'bad'}`}>{t.compliance}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      </div>

      <footer className="footer">
        <div>Backend: {API_URL}</div>
      </footer>
    </div>
  )
}
