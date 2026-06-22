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

  // Init particles — start immediately at visible positions
  useEffect(() => {
    const particles: Particle[] = []
    for (let i = 0; i < 36; i++) {
      particles.push({
        angle: (i / 36) * Math.PI * 2 + (Math.random() - 0.5) * 0.5,
        radius: 8 + (i % 3) * 6 + Math.random() * 6,
        speed: 0.4 + Math.random() * 1.2,
        size: 1.5 + Math.random() * 2.2,
        opacity: 0.4 + Math.random() * 0.5,
        hue: [260, 280, 300, 320, 200, 180][i % 6] + Math.random() * 20,
      })
    }
    particlesRef.current = particles
    // Force initial render
    const canvas = canvasRef.current
    if (canvas) {
      const ctx = canvas.getContext('2d')
      if (ctx) {
        const dpr = window.devicePixelRatio || 1
        canvas.width = 52 * dpr; canvas.height = 44 * dpr
        canvas.style.width = '52px'; canvas.style.height = '44px'
        ctx.scale(dpr, dpr)
      }
    }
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
      const baseRadius = 7 + e * 6
      const glowSpread = 4 + e * 10

      // Glow under orb
      const glow = ctx2d!.createRadialGradient(cx, cy, baseRadius * 0.4, cx, cy, baseRadius + glowSpread)
      glow.addColorStop(0, `rgba(129,140,248,${0.7 + e * 0.3})`)
      glow.addColorStop(0.4, `rgba(99,102,241,${0.4 + e * 0.4})`)
      glow.addColorStop(1, 'rgba(79,70,229,0)')
      ctx2d!.fillStyle = glow
      ctx2d!.beginPath(); ctx2d!.arc(cx, cy, baseRadius + glowSpread, 0, Math.PI * 2); ctx2d!.fill()

      // Core orb
      const core = ctx2d!.createRadialGradient(cx - 1, cy - 2, 0, cx, cy, baseRadius)
      core.addColorStop(0, '#e0e7ff')
      core.addColorStop(0.3, `hsl(239, 84%, ${60 + e * 20}%)`)
      core.addColorStop(1, '#3730a3')
      ctx2d!.fillStyle = core
      ctx2d!.beginPath(); ctx2d!.arc(cx, cy, baseRadius, 0, Math.PI * 2); ctx2d!.fill()

      // Particles
      for (const p of particlesRef.current) {
        p.angle += p.speed * 0.02 * (1 + e * 3)
        const r = p.radius + e * 12 * Math.sin(p.angle * 3 + t * 2)
        const x = cx + Math.cos(p.angle) * r
        const y = cy + Math.sin(p.angle) * r * 0.7

        const alpha = p.opacity * (0.35 + e * 0.65)
        const h = p.hue + e * 20
        ctx2d!.fillStyle = `hsla(${h}, 85%, ${58 + e * 20}%, ${alpha})`
        ctx2d!.shadowColor = `hsla(${h}, 90%, 65%, ${alpha * 0.9})`
        ctx2d!.shadowBlur = p.size * 2
        ctx2d!.beginPath(); ctx2d!.arc(x, y, p.size, 0, Math.PI * 2); ctx2d!.fill()
        ctx2d!.shadowBlur = 0
      }

      // Energy wave ring
      if (playing && e > 0.08) {
        const waveR = baseRadius + 5 + Math.sin(t * 5) * 4
        ctx2d!.strokeStyle = `rgba(167,139,250,${0.2 + e * 0.4})`
        ctx2d!.lineWidth = 1.8
        ctx2d!.setLineDash([4, 4])
        ctx2d!.lineDashOffset = -t * 30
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