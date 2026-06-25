import { useEffect, useRef, useState } from 'react'
import type { LogResponse } from '../types/api'

const TERMINAL = /\[DONE\]|\[FAILED\]|\[TIMEOUT\]/

export function useLogStream(selectedJob: { queue: string; id: string } | null) {
  const [log, setLog] = useState<LogResponse | null>(null)
  const esRef = useRef<EventSource | null>(null)

  function stop() {
    if (esRef.current) { esRef.current.close(); esRef.current = null }
  }

  useEffect(() => {
    stop()
    setLog(null)
    if (!selectedJob) return

    const { id } = selectedJob
    setLog({ jobId: id, lines: [], live: true })

    const es = new EventSource(`/api/logs/${encodeURIComponent(id)}/stream`)
    esRef.current = es
    const lines: string[] = []

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        if (data.line) {
          lines.push(data.line)
          const done = TERMINAL.test(data.line)
          setLog({ jobId: id, lines: [...lines], live: !done, error: data.error })
          if (done) stop()
        } else if (data.done) {
          setLog(prev => prev ? { ...prev, live: false } : null)
          stop()
        } else if (data.error) {
          setLog({ jobId: id, lines, live: false, error: data.error })
          stop()
        }
      } catch {
        // ignore malformed SSE events
      }
    }

    es.onerror = () => {
      setLog(prev => prev ? { ...prev, live: false } : null)
      stop()
    }

    return stop
  }, [selectedJob?.queue, selectedJob?.id])

  return log
}
