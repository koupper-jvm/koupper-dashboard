import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react'

const BAR_COUNT = 40

export interface VoiceHandle {
  speak: (text: string) => void
  stop:  () => void
}

interface Props {
  greeting?: string
}

export const VoiceWave = forwardRef<VoiceHandle, Props>(function VoiceWave({ greeting }, ref) {
  const [bars, setBars]         = useState<number[]>(Array(BAR_COUNT).fill(2))
  const [playing, setPlaying]   = useState(false)
  const [ready, setReady]       = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [pulse, setPulse]       = useState(0)

  const analyserRef    = useRef<AnalyserNode | null>(null)
  const animRef        = useRef<number>(0)
  const ctxRef         = useRef<AudioContext | null>(null)
  const audioRef       = useRef<HTMLAudioElement | null>(null)
  const abortRef       = useRef<AbortController | null>(null)
  const pendingRef     = useRef<string | null>(null)
  const lastSpokenRef  = useRef<string | null>(null)
  const unlockingRef   = useRef(false)

  // Pulse animation for the outer ring
  useEffect(() => {
    if (!playing && !unlocked) return
    let frame: number
    let start = 0
    function anim(ts: number) {
      if (!start) start = ts
      setPulse((ts - start) % 2000 / 2000)
      frame = requestAnimationFrame(anim)
    }
    if (playing) frame = requestAnimationFrame(anim)
    return () => cancelAnimationFrame(frame)
  }, [playing, unlocked])

  useEffect(() => {
    fetch('/api/voice/status')
      .then(r => r.json())
      .then(d => setReady(d.ready === true))
      .catch(() => setReady(false))
  }, [])

  function stopAnim() {
    cancelAnimationFrame(animRef.current)
    setBars(Array(BAR_COUNT).fill(2))
    setPlaying(false)
  }

  function animate() {
    if (!analyserRef.current) return
    const data = new Uint8Array(analyserRef.current.frequencyBinCount)
    analyserRef.current.getByteFrequencyData(data)
    const step = Math.floor(data.length / BAR_COUNT)
    setBars(Array.from({ length: BAR_COUNT }, (_, i) => {
      const raw = data[Math.min(i * step, data.length - 1)] / 255
      // Create a symmetrical wave with center emphasis
      const centerDist = Math.abs((i / BAR_COUNT) - 0.5) * 2
      const envelope = 1 - centerDist * 0.6
      return Math.max(2, raw * envelope * 36)
    }))
    animRef.current = requestAnimationFrame(animate)
  }

  async function playText(ctx: AudioContext, text: string) {
    lastSpokenRef.current = text
    abortRef.current?.abort()
    abortRef.current = new AbortController()

    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    cancelAnimationFrame(animRef.current)
    setPlaying(false)

    try {
      const res = await fetch('/api/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: text,
        signal: abortRef.current.signal,
      })
      if (!res.ok) return
      const { url, error } = await res.json()
      if (error || !url) return
      if (abortRef.current?.signal.aborted) return

      const audio = new Audio(url)
      audio.crossOrigin = 'anonymous'
      audioRef.current = audio

      const source   = ctx.createMediaElementSource(audio)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.7
      source.connect(analyser)
      analyser.connect(ctx.destination)
      analyserRef.current = analyser

      audio.onplay  = () => { setPlaying(true); animate() }
      audio.onended = stopAnim
      audio.onerror = stopAnim

      await audio.play()
    } catch (e: unknown) {
      if ((e as { name?: string })?.name !== 'AbortError')
        console.warn('[VoiceWave]', e)
      stopAnim()
    }
  }

  const speak = useCallback((text: string) => {
    if (!ready) return
    if (!unlocked || !ctxRef.current) {
      pendingRef.current = text
      return
    }
    playText(ctxRef.current, text)
  }, [ready, unlocked])

  function stop() {
    abortRef.current?.abort()
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    pendingRef.current = null
    stopAnim()
  }

  useImperativeHandle(ref, () => ({ speak, stop }), [speak])

  // Wait for first user interaction to unlock AudioContext
  useEffect(() => {
    if (unlocked || !ready) return
    function unlock() {
      if (unlockingRef.current) return
      unlockingRef.current = true
      const ctx = new AudioContext()
      ctxRef.current = ctx
      ctx.resume().then(() => {
        setUnlocked(true)
        const text = pendingRef.current ?? greeting
        pendingRef.current = null
        if (text) playText(ctx, text)
      })
    }
    document.addEventListener('click',   unlock, { once: true })
    document.addEventListener('keydown', unlock, { once: true })
    return () => {
      document.removeEventListener('click',   unlock)
      document.removeEventListener('keydown', unlock)
    }
  }, [unlocked, ready, greeting])

  useEffect(() => {
    if (unlocked && ctxRef.current && pendingRef.current) {
      const text = pendingRef.current
      pendingRef.current = null
      playText(ctxRef.current, text)
    }
  }, [unlocked])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      cancelAnimationFrame(animRef.current)
      ctxRef.current?.close()
    }
  }, [])

  if (!ready) return null

  const maxBar = Math.max(...bars, 1)
  const pulseScale = 1 + Math.sin(pulse * Math.PI * 2) * 0.15

  return (
    <div
      className={`voice-wave${playing ? ' playing' : ''}${!unlocked ? ' needs-click' : ''}`}
      title={unlocked
        ? playing ? 'Playing...' : 'Click to replay last response'
        : 'Click anywhere to activate voice'}
      onClick={() => {
        if (unlocked && ctxRef.current) {
          const text = lastSpokenRef.current ?? greeting
          if (text) playText(ctxRef.current, text)
        }
      }}
    >
      {/* Pulsating outer ring */}
      <div className="voice-ring" style={{
        opacity: playing ? 0.6 : 0.2,
        transform: `scale(${playing ? pulseScale : 0.9})`,
        borderColor: playing ? 'rgba(99,102,241,0.4)' : 'rgba(99,102,241,0.15)',
      }} />
      <div className="voice-ring voice-ring-2" style={{
        opacity: playing ? 0.35 : 0.1,
        transform: `scale(${playing ? 1 + Math.cos(pulse * Math.PI * 2) * 0.2 : 0.85})`,
      }} />

      {/* Bars */}
      <div className="voice-bars">
        {bars.map((h, i) => (
          <div
            key={i}
            className="voice-bar"
            style={{
              height: `${Math.max(3, h)}px`,
              opacity: playing ? 0.6 + h / maxBar * 0.4 : 0.35,
              background: playing
                ? `hsl(${240 + i * 2}, 80%, ${40 + h / maxBar * 35}%)`
                : 'var(--muted)',
              boxShadow: playing
                ? `0 0 ${4 + h / maxBar * 8}px hsl(${240 + i * 2}, 80%, 60%)`
                : 'none',
            }}
          />
        ))}
      </div>
    </div>
  )
})