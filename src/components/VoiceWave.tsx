import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react'

export interface VoiceHandle {
  speak: (text: string) => void
  stop:  () => void
}

interface Props { greeting?: string }

interface Particle {
  angle: number; radius: number; speed: number; size: number; opacity: number; hue: number
}

export const VoiceWave = forwardRef<VoiceHandle, Props>(function VoiceWave({ greeting }, ref) {
  const [ready, setReady]       = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [playing, setPlaying]   = useState(false)
  const [energy, setEnergy]     = useState(0)

  const canvasRef     = useRef<HTMLCanvasElement>(null)
  const particlesRef  = useRef<Particle[]>([])
  const animRef       = useRef<number>(0)
  const analyserRef   = useRef<AnalyserNode | null>(null)
  const ctxRef        = useRef<AudioContext | null>(null)
  const audioRef      = useRef<HTMLAudioElement | null>(null)
  const abortRef      = useRef<AbortController | null>(null)
  const pendingRef    = useRef<string | null>(null)
  const lastSpokenRef = useRef<string | null>(null)
  const unlockingRef  = useRef(false)

  // Init particles
  useEffect(() => {
    const particles: Particle[] = []
    for (let i = 0; i < 40; i++) {
      particles.push({
        angle: Math.random() * Math.PI * 2,
        radius: 12 + Math.random() * 22,
        speed: 0.3 + Math.random() * 0.8,
        size: 1.2 + Math.random() * 2,
        opacity: 0.3 + Math.random() * 0.5,
        hue: 240 + Math.random() * 40,
      })
    }
    particlesRef.current = particles
  }, [])

  // Canvas animation loop
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx2d = canvas.getContext('2d')
    if (!ctx2d) return

    const dpr = window.devicePixelRatio || 1
    const w = 52; const h = 44
    canvas.width = w * dpr; canvas.height = h * dpr
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`
    ctx2d.scale(dpr, dpr)

    let frame: number
    let t = 0
    function draw() {
      ctx2d!.clearRect(0, 0, w, h)
      const cx = w / 2; const cy = h / 2
      t += 0.016

      // Energy-driven parameters
      const e = playing ? energy : 0
      const baseRadius = 6 + e * 8
      const glowSpread = 3 + e * 12

      // Glow under orb
      const glow = ctx2d!.createRadialGradient(cx, cy, baseRadius * 0.5, cx, cy, baseRadius + glowSpread)
      glow.addColorStop(0, `rgba(99,102,241,${0.6 + e * 0.3})`)
      glow.addColorStop(0.5, `rgba(139,92,246,${0.3 + e * 0.3})`)
      glow.addColorStop(1, 'rgba(99,102,241,0)')
      ctx2d!.fillStyle = glow
      ctx2d!.beginPath(); ctx2d!.arc(cx, cy, baseRadius + glowSpread, 0, Math.PI * 2); ctx2d!.fill()

      // Core orb
      const core = ctx2d!.createRadialGradient(cx - 1, cy - 2, 0, cx, cy, baseRadius)
      core.addColorStop(0, '#c7d2fe')
      core.addColorStop(0.4, `hsl(${240 + e * 20}, 80%, ${55 + e * 15}%)`)
      core.addColorStop(1, '#4338ca')
      ctx2d!.fillStyle = core
      ctx2d!.beginPath(); ctx2d!.arc(cx, cy, baseRadius, 0, Math.PI * 2); ctx2d!.fill()

      // Particles
      for (const p of particlesRef.current) {
        p.angle += p.speed * 0.02 * (1 + e * 2)
        const r = p.radius + e * 10 * Math.sin(p.angle * 3 + t * 2)
        const x = cx + Math.cos(p.angle) * r
        const y = cy + Math.sin(p.angle) * r * 0.7

        const alpha = p.opacity * (0.3 + e * 0.7)
        ctx2d!.fillStyle = `hsla(${p.hue + e * 30}, 80%, ${55 + e * 30}%, ${alpha})`
        ctx2d!.shadowColor = `hsla(${p.hue}, 80%, 60%, ${alpha * 0.8})`
        ctx2d!.shadowBlur = p.size * 1.5
        ctx2d!.beginPath(); ctx2d!.arc(x, y, p.size, 0, Math.PI * 2); ctx2d!.fill()
        ctx2d!.shadowBlur = 0
      }

      // Concentric rings (subtle)
      for (let ring = 0; ring < 2; ring++) {
        const rr = baseRadius + 8 + ring * 8 + Math.sin(t * 1.5 + ring) * 2
        ctx2d!.strokeStyle = `rgba(99,102,241,${0.08 + e * 0.06 - ring * 0.03})`
        ctx2d!.lineWidth = 0.8
        ctx2d!.beginPath(); ctx2d!.arc(cx, cy, rr, 0, Math.PI * 2); ctx2d!.stroke()
      }

      // Energy wave ring (when playing)
      if (playing && e > 0.1) {
        const waveR = baseRadius + 6 + Math.sin(t * 4) * 3
        ctx2d!.strokeStyle = `rgba(139,92,246,${0.15 + e * 0.3})`
        ctx2d!.lineWidth = 1.5
        ctx2d!.setLineDash([3, 4])
        ctx2d!.beginPath(); ctx2d!.arc(cx, cy, waveR, 0, Math.PI * 2); ctx2d!.stroke()
        ctx2d!.setLineDash([])
      }

      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    animRef.current = frame
    return () => cancelAnimationFrame(frame)
  }, [playing, energy])

  // Audio energy
  useEffect(() => {
    if (!playing || !analyserRef.current) return
    let frame: number
    function read() {
      if (!analyserRef.current) return
      const data = new Uint8Array(analyserRef.current.frequencyBinCount)
      analyserRef.current.getByteFrequencyData(data)
      setEnergy(data.reduce((s, v) => s + v, 0) / data.length / 255)
      frame = requestAnimationFrame(read)
    }
    frame = requestAnimationFrame(read)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  useEffect(() => {
    fetch('/api/voice/status')
      .then(r => r.json()).then(d => setReady(d.ready === true)).catch(() => setReady(false))
  }, [])

  const stopAll = useCallback(() => {
    abortRef.current?.abort()
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    cancelAnimationFrame(animRef.current)
    setPlaying(false); setEnergy(0)
  }, [])

  async function playText(ctx: AudioContext, text: string) {
    lastSpokenRef.current = text
    abortRef.current?.abort()
    abortRef.current = new AbortController()
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    setPlaying(false); setEnergy(0)

    try {
      const res = await fetch('/api/voice', {
        method: 'POST', headers: { 'Content-Type': 'text/plain' },
        body: text, signal: abortRef.current.signal,
      })
      if (!res.ok) return
      const data = await res.json()
      if (data.error || !data.url) return
      if (abortRef.current?.signal.aborted) return

      const audioRes = await fetch(data.url, { signal: abortRef.current.signal })
      if (!audioRes.ok) return
      const blob = await audioRes.blob()
      const blobUrl = URL.createObjectURL(blob)

      const audio = new Audio()
      audio.crossOrigin = 'anonymous'
      audioRef.current = audio

      audio.oncanplaythrough = () => {
        if (abortRef.current?.signal.aborted) return
        const source = ctx.createMediaElementSource(audio)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 128; analyser.smoothingTimeConstant = 0.8
        source.connect(analyser); analyser.connect(ctx.destination)
        analyserRef.current = analyser
        setPlaying(true)
        audio.play().catch(e => console.warn('[VoiceWave]', e))
      }
      audio.onended = () => { URL.revokeObjectURL(blobUrl); stopAll() }
      audio.onerror = () => { console.warn('[VoiceWave] error:', audio.error?.message); URL.revokeObjectURL(blobUrl); stopAll() }
      audio.src = blobUrl; audio.load()
    } catch (e: unknown) {
      if ((e as { name?: string })?.name !== 'AbortError') console.warn('[VoiceWave]', e)
      stopAll()
    }
  }

  const speak = useCallback((text: string) => {
    if (!ready) return
    if (!unlocked || !ctxRef.current) { pendingRef.current = text; return }
    playText(ctxRef.current, text)
  }, [ready, unlocked])

  const stop = useCallback(() => stopAll(), [])
  useImperativeHandle(ref, () => ({ speak, stop }), [speak, stop])

  useEffect(() => {
    if (unlocked || !ready) return
    function unlock() {
      if (unlockingRef.current) return
      unlockingRef.current = true
      const ctx = new AudioContext(); ctxRef.current = ctx
      ctx.resume().then(() => {
        setUnlocked(true)
        const text = pendingRef.current ?? greeting
        pendingRef.current = null
        if (text) playText(ctx, text)
      })
    }
    document.addEventListener('click', unlock, { once: true })
    document.addEventListener('keydown', unlock, { once: true })
    return () => { document.removeEventListener('click', unlock); document.removeEventListener('keydown', unlock) }
  }, [unlocked, ready, greeting])

  useEffect(() => {
    if (unlocked && ctxRef.current && pendingRef.current) {
      const text = pendingRef.current; pendingRef.current = null
      playText(ctxRef.current, text)
    }
  }, [unlocked])

  useEffect(() => () => { abortRef.current?.abort(); cancelAnimationFrame(animRef.current); ctxRef.current?.close() }, [])

  if (!ready) return null

  return (
    <canvas
      ref={canvasRef}
      className={`voice-canvas${playing ? ' playing' : ''}${!unlocked ? ' needs-click' : ''}`}
      title={unlocked ? (playing ? 'Playing...' : 'Replay last response') : 'Click anywhere to activate voice'}
      onClick={() => {
        if (unlocked && ctxRef.current) {
          const text = lastSpokenRef.current ?? greeting
          if (text) playText(ctxRef.current, text)
        }
      }}
    />
  )
})