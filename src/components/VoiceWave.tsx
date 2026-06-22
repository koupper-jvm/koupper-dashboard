import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react'

export interface VoiceHandle {
  speak: (text: string) => void
  stop:  () => void
}

interface Props {
  greeting?: string
}

export const VoiceWave = forwardRef<VoiceHandle, Props>(function VoiceWave({ greeting }, ref) {
  const [playing, setPlaying]   = useState(false)
  const [ready, setReady]       = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [energy, setEnergy]     = useState(0)   // 0-1 audio energy
  const [pulsePhase, setPulse]  = useState(0)   // rotating gradient

  const analyserRef    = useRef<AnalyserNode | null>(null)
  const animRef        = useRef<number>(0)
  const ctxRef         = useRef<AudioContext | null>(null)
  const audioRef       = useRef<HTMLAudioElement | null>(null)
  const abortRef       = useRef<AbortController | null>(null)
  const pendingRef     = useRef<string | null>(null)
  const lastSpokenRef  = useRef<string | null>(null)
  const unlockingRef   = useRef(false)

  // Pulse animation
  useEffect(() => {
    if (!playing) { setEnergy(0); return }
    let start = 0
    let frame: number
    function anim(ts: number) {
      if (!start) start = ts
      setPulse(((ts - start) % 3000) / 3000)
      frame = requestAnimationFrame(anim)
    }
    frame = requestAnimationFrame(anim)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  // Audio energy
  useEffect(() => {
    if (!playing || !analyserRef.current) return
    let frame: number
    function read() {
      if (!analyserRef.current) return
      const data = new Uint8Array(analyserRef.current.frequencyBinCount)
      analyserRef.current.getByteFrequencyData(data)
      const avg = data.reduce((s, v) => s + v, 0) / data.length / 255
      setEnergy(avg)
      frame = requestAnimationFrame(read)
    }
    frame = requestAnimationFrame(read)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  useEffect(() => {
    fetch('/api/voice/status')
      .then(r => r.json())
      .then(d => setReady(d.ready === true))
      .catch(() => setReady(false))
  }, [])

  function stopAnim() {
    cancelAnimationFrame(animRef.current)
    setPlaying(false)
    setEnergy(0)
  }

  async function playText(ctx: AudioContext, text: string) {
    lastSpokenRef.current = text
    abortRef.current?.abort()
    abortRef.current = new AbortController()
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    stopAnim()

    try {
      const res = await fetch('/api/voice', {
        method: 'POST', headers: { 'Content-Type': 'text/plain' },
        body: text, signal: abortRef.current.signal,
      })
      if (!res.ok) return
      const data = await res.json()
      if (data.error || !data.url) return
      if (abortRef.current?.signal.aborted) return

      // Fetch the MP3 as blob to avoid Range request issues with static file server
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
        analyser.fftSize = 128
        analyser.smoothingTimeConstant = 0.8
        source.connect(analyser)
        analyser.connect(ctx.destination)
        analyserRef.current = analyser
        setPlaying(true)
        audio.play().catch(e => console.warn('[VoiceWave] play failed:', e))
      }
      audio.onended = () => { URL.revokeObjectURL(blobUrl); stopAnim() }
      audio.onerror = () => { console.warn('[VoiceWave] audio error:', audio.error?.message); URL.revokeObjectURL(blobUrl); stopAnim() }
      audio.src = blobUrl
      audio.load()
    } catch (e: unknown) {
      if ((e as { name?: string })?.name !== 'AbortError') console.warn('[VoiceWave]', e)
      stopAnim()
    }
  }

  const speak = useCallback((text: string) => {
    if (!ready) return
    if (!unlocked || !ctxRef.current) { pendingRef.current = text; return }
    playText(ctxRef.current, text)
  }, [ready, unlocked])

  function stop() {
    abortRef.current?.abort()
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    pendingRef.current = null
    stopAnim()
  }

  useImperativeHandle(ref, () => ({ speak, stop }), [speak])

  // Unlock AudioContext on first user interaction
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
      const text = pendingRef.current; pendingRef.current = null
      playText(ctxRef.current, text)
    }
  }, [unlocked])

  useEffect(() => {
    return () => { abortRef.current?.abort(); cancelAnimationFrame(animRef.current); ctxRef.current?.close() }
  }, [])

  if (!ready) return null

  const orbSize = 28 + energy * 16
  const glowIntensity = 0.3 + energy * 0.7
  const angle = pulsePhase * 360

  return (
    <div
      className={`voice-orb${playing ? ' playing' : ''}${!unlocked ? ' needs-click' : ''}`}
      title={unlocked ? (playing ? 'Playing...' : 'Replay') : 'Click anywhere to activate voice'}
      onClick={() => {
        if (unlocked && ctxRef.current) {
          const text = lastSpokenRef.current ?? greeting
          if (text) playText(ctxRef.current, text)
        }
      }}
    >
      {/* Outer glow ring */}
      <div className="voice-orb-glow" style={{
        width: orbSize + 16, height: orbSize + 16,
        opacity: glowIntensity * 0.5,
        background: `conic-gradient(from ${angle}deg, #6366f1, #8b5cf6, #6366f1, #a78bfa, #6366f1)`,
      }} />
      {/* Inner orb */}
      <div className="voice-orb-core" style={{
        width: orbSize, height: orbSize,
        background: `radial-gradient(circle at 30% 30%, #a5b4fc, #6366f1 ${60 + energy * 20}%, #4338ca)`,
        boxShadow: `0 0 ${12 + energy * 20}px rgba(99,102,241,${glowIntensity})`,
      }} />
      {/* Mute indicator */}
      <div className="voice-orb-idle" />
    </div>
  )
})