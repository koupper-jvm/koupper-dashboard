import { useEffect, useRef, useState } from 'react'
import type { LogResponse } from '../types/api'

const TERMINAL = /\[DONE\]|\[FAILED\]|\[TIMEOUT\]/

export function useLogPoller(selectedJob: { queue: string; id: string } | null) {
  const [log, setLog] = useState<LogResponse | null>(null)
  const esRef = useRef<EventSource | null>(null)

  useEffect(() => {
    if (esRef.current) { esRef.current.close(); esRef.current = null }

    if (!selectedJob) {
      setLog(null)
      return
    }

    const es = new EventSource(`/api/logs/${encodeURIComponent(selectedJob.id)}/stream`)
    esRef.current = es
    const lines: string[] = []

    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        if (data.line) {
          lines.push(data.line)
          const done = TERMINAL.test(data.line)
          setLog({ jobId: selectedJob.id, lines: [...lines], live: !done, error: data.error })
          if (done) es.close()
        } else if (data.done) {
          setLog(prev => prev ? { ...prev, live: false } : null)
          es.close()
        } else if (data.error) {
          setLog({ jobId: selectedJob.id, lines, live: false, error: data.error })
          es.close()
        }
      } catch {}
    }

    es.onerror = () => {
      setLog(prev => prev ? { ...prev, live: false } : null)
      es.close()
    }

    return () => es.close()
  }, [selectedJob?.queue, selectedJob?.id])

  return log
}
