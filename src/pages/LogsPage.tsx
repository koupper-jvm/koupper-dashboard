import { useState, useMemo, useEffect } from 'react'
import { Search, FileText, MousePointerClick, ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useLogStream } from '../hooks/useLogStream'
import { LogViewer } from '../components/LogViewer'
import type { Job } from '../types/api'

const STATUS_COLOR: Record<string, string> = {
  PROCESSING: '#00f2fe',
  DONE:       '#4ade80',
  FAILED:     '#ff007a',
  DEAD:       '#475569',
  PENDING:    '#fbbf24',
}

function isFailedResult(result: string | null | undefined): boolean {
  if (!result) return false
  try { return JSON.parse(result)?.success === false } catch {}
  return result.includes('success=false')
}

function dotColor(job: Job): string {
  if ((job.status === 'DONE' && isFailedResult(job.result)) || job.status === 'FAILED' || job.status === 'DEAD')
    return '#ff007a'
  return STATUS_COLOR[job.status] ?? '#6e7681'
}

function scriptName(id: string) {
  return id.replace(/-\d+$/, '')
}

function formatFinishedAt(finishedAt?: string | null, fallbackTime?: string): string {
  if (!finishedAt) return fallbackTime ?? '—'
  try {
    const normalized = finishedAt.replace(/(\.\d{3})\d+/, '$1')
    const d = new Date(normalized)
    if (isNaN(d.getTime())) return fallbackTime ?? '—'
    const now = new Date()
    const sameYear = d.getFullYear() === now.getFullYear()
    const datePart = d.toLocaleDateString('es-MX', {
      day: '2-digit', month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    })
    const timePart = d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false })
    return `${datePart} ${timePart}`
  } catch { return fallbackTime ?? '—' }
}

function runSuffix(id: string): string {
  const m = id.match(/-(\d+)$/)
  if (!m) return ''
  // Last 6 chars of the ms timestamp is enough to identify a run
  return `#${m[1].slice(-6)}`
}

export function LogsPage() {
  const navigate   = useNavigate()
  const { snapshot, selectedJob, setSelectedJob } = useApp()
  const [filter, setFilter] = useState('')
  const log = useLogStream(selectedJob)

  // Scroll selected log row into view when selectedJob changes (e.g. navigated from jobs)
  useEffect(() => {
    if (!selectedJob) return
    const el = document.querySelector<HTMLElement>(`[data-logjobid="${selectedJob.id}"]`)
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedJob?.id])

  const jobs = useMemo(() => {
    const all = snapshot?.jobs ?? []
    return [...all].sort((a, b) => {
      const aActive = !a.finishedAt
      const bActive = !b.finishedAt
      if (aActive && !bActive) return -1
      if (!aActive && bActive) return 1
      const ta = a.finishedAt ?? a.time ?? ''
      const tb = b.finishedAt ?? b.time ?? ''
      return tb.localeCompare(ta)
    })
  }, [snapshot?.jobs])

  const filtered = jobs.filter(j =>
    !filter || j.id.toLowerCase().includes(filter.toLowerCase())
  )

  return (
    <div className={`page page-split${selectedJob ? ' has-selection' : ''}`}>
      <div className="jobs-list-col">
        <h2 className="col-title">Logs</h2>
        <p className="col-desc">Salida de ejecución de cada job.</p>
        <div className="search-box col-search">
          <Search size={14} />
          <input placeholder="Filtrar jobs…" value={filter} onChange={e => setFilter(e.target.value)} />
        </div>
        <div className="jobs-count">{filtered.length} job{filtered.length !== 1 ? 's' : ''}</div>
        <div className="jobs-cards">
          {filtered.length === 0
            ? <div className="empty-state"><FileText size={20} /> Sin jobs</div>
            : filtered.map(j => (
                <div key={j.id}
                  data-logjobid={j.id}
                  className={`log-job-row ${selectedJob?.id === j.id ? 'log-job-selected' : ''}`}
                  onClick={() => setSelectedJob(selectedJob?.id === j.id ? null : { queue: j.queue, id: j.id })}
                >
                  <span className="log-job-dot" style={{ background: dotColor(j) }} />
                  <div className="log-job-info">
                    <span className="log-job-name">
                      {scriptName(j.id)}
                      <span className="log-job-run">{runSuffix(j.id)}</span>
                    </span>
                    <span className="log-job-meta">
                      {j.queue !== 'default' && <span className="log-job-queue">{j.queue}</span>}
                      <span className="log-job-time">{formatFinishedAt(j.finishedAt, j.time)}</span>
                    </span>
                  </div>
                </div>
              ))
          }
        </div>
      </div>
      <div className="jobs-log-col">
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <h1 className="page-title" style={{ fontSize: 15 }}>
              {selectedJob ? scriptName(selectedJob.id) : 'Selecciona un job'}
            </h1>
            {selectedJob && (
              <span style={{ fontSize: 10, fontFamily: 'var(--mono)', color: 'var(--muted)' }}>
                {selectedJob.id}
              </span>
            )}
          </div>
          {selectedJob && (
            <button
              style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0 }}
              onClick={() => navigate('/jobs', { replace: false })}
            >
              Ver job <ChevronRight size={12} />
            </button>
          )}
        </div>
        {selectedJob
          ? <LogViewer log={log} title={selectedJob.id} />
          : (
            <div className="empty-state" style={{ flex: 1, flexDirection: 'column', gap: 12 }}>
              <MousePointerClick size={32} strokeWidth={1.4} style={{ color: 'var(--muted-2)' }} />
              <span>Selecciona un job para ver su log</span>
            </div>
          )
        }
      </div>
    </div>
  )
}
