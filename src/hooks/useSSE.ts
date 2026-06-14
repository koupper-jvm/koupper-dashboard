import { useEffect, useRef, useState } from 'react'
import type { SwarmSnapshot } from '../types/api'

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected'

export function useSSE() {
  const [snapshot, setSnapshot] = useState<SwarmSnapshot | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('connecting')
  const esRef    = useRef<EventSource | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<SwarmSnapshot | null>(null)

  useEffect(() => {
    function flush() {
      if (pendingRef.current) {
        setSnapshot(pendingRef.current)
        pendingRef.current = null
      }
    }

    function connect() {
      const es = new EventSource('/events')
      esRef.current = es

      es.onopen = () => setStatus('connected')
      es.onerror = () => {
        setStatus('disconnected')
        es.close()
        setTimeout(connect, 3000)
      }
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data) as SwarmSnapshot
          if (data.type !== 'snapshot') return
          pendingRef.current = data
          // Debounce: commit at most once per 300ms so burst events don't
          // cause rapid re-renders that make the job list visually flicker.
          if (timerRef.current === null) {
            timerRef.current = setTimeout(() => {
              timerRef.current = null
              flush()
            }, 300)
          }
        } catch {}
      }
    }

    connect()
    return () => {
      esRef.current?.close()
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  return { snapshot, status }
}
