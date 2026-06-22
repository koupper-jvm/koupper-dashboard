import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle } from 'react'

export interface VoiceHandle {
  speak: (text: string) => void
  stop:  () => void
}

interface Props { greeting?: string }

export const VoiceWave = forwardRef<VoiceHandle, Props>(function VoiceWave({ greeting }, ref) {
  const [playing, setPlaying]   = useState(false)
  const [ready, setReady]       = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [levels, setLevels]     = useState<number[]>([2,3,2,4,2,6,4,3,6,8,7,5,8,6,5,7,4,6,3,4])

  const analyserRef  = useRef<AnalyserNode | null>(null)
  const ctxRef       = useRef<AudioContext | null>(null)
  const audioRef     = useRef<HTMLAudioElement | null>(null)
  const abortRef     = useRef<AbortController | null>(null)
  const pendingRef   = useRef<string | null>(null)
  const lastSpokenRef = useRef<string | null>(null)
  const unlockingRef = useRef(false)

  // Audio visualizer
  useEffect(() => {
    if (!playing || !analyserRef.current) { 
      setLevels([2,3,2,4,2,6,4,3,6,8,7,5,8,6,5,7,4,6,3,4])
      return 
    }
    let frame: number
    function read() {
      if (!analyserRef.current) return
      const data = new Uint8Array(analyserRef.current.frequencyBinCount)
      analyserRef.current.getByteFrequencyData(data)
      const step = Math.floor(data.length / 20)
      setLevels(Array.from({ length: 20 }, (_, i) => {
        const v = data[Math.min(i * step, data.length - 1)] / 255
        return 1 + v * 20
      }))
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
    setPlaying(false)
  }, [])

  async function playText(ctx: AudioContext, text: string) {
    lastSpokenRef.current = text
    stopAll()
    abortRef.current = new AbortController()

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
        analyser.fftSize = 64; analyser.smoothingTimeConstant = 0.85
        source.connect(analyser); analyser.connect(ctx.destination)
        analyserRef.current = analyser
        setPlaying(true)
        audio.play().catch(e => console.warn('[VoiceWave]', e))
      }
      audio.onended = () => { URL.revokeObjectURL(blobUrl); setPlaying(false) }
      audio.onerror = () => { URL.revokeObjectURL(blobUrl); setPlaying(false) }
      audio.src = blobUrl; audio.load()
    } catch (e: unknown) {
      if ((e as { name?: string })?.name !== 'AbortError') console.warn('[VoiceWave]', e)
      setPlaying(false)
    }
  }

  const speak = useCallback((text: string) => {
    if (!ready || !unlocked || !ctxRef.current) { pendingRef.current = text; return }
    playText(ctxRef.current, text)
  }, [ready, unlocked])

  const stop = useCallback(() => stopAll(), [stopAll])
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

  useEffect(() => { if (unlocked && ctxRef.current && pendingRef.current) { const t = pendingRef.current; pendingRef.current = null; playText(ctxRef.current, t) } }, [unlocked])
  useEffect(() => () => { abortRef.current?.abort(); ctxRef.current?.close() }, [])

  const maxLvl = Math.max(...levels, 1)

  return (
    <div
      className={`voice-eq${playing ? ' playing' : ''}${!unlocked ? ' needs-click' : ''}`}
      title={unlocked ? (playing ? 'Playing...' : 'Replay last response') : 'Click anywhere to activate voice'}
      onClick={() => { if (unlocked && ctxRef.current) { const t = lastSpokenRef.current ?? greeting; if (t) playText(ctxRef.current, t) } }}
    >
      {levels.map((h, i) => (
        <div
          key={i}
          className="voice-eq-bar"
          style={{
            height: `${h}px`,
            opacity: playing ? 0.5 + (h / maxLvl) * 0.5 : 0.3,
            background: playing
              ? `hsl(${250 + i * 3}, 85%, ${40 + (h / maxLvl) * 30}%)`
              : undefined,
            boxShadow: playing
              ? `0 0 ${2 + (h / maxLvl) * 6}px hsl(${250 + i * 3}, 85%, 55%)`
              : 'none',
          }}
        />
      ))}
    </div>
  )
})