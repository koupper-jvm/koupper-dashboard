import { useState, useMemo } from 'react'
import { Activity, CheckCircle2, Clock, XCircle, Zap, Cpu, TrendingUp, ChevronRight, ChevronLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import type { Job } from '../types/api'

const PAGE_SIZE = 8

function StatusCard({ icon: Icon, label, value, sub, color, onClick }: {
  icon: React.ElementType; label: string; value: string | number
  sub?: string; color: string; onClick?: () => void
}) {
  return (
    <div
      className={`ov-card${onClick ? ' ov-card-clickable' : ''}`}
      onClick={onClick}
    >
      <div className="ov-card-icon" style={{ color, background: `${color}18` }}>
        <Icon size={20} strokeWidth={1.8} />
      </div>
      <div className="ov-card-body">
        <div className="ov-card-value">{value}</div>
        <div className="ov-card-label">{label}</div>
        {sub && <div className="ov-card-sub">{sub}</div>}
      </div>
    </div>
  )
}

function elapsedSince(hhmmss: string): string {
  try {
    const [hh, mm, ss] = hhmmss.split(':').map(Number)
    if ([hh, mm, ss].some(isNaN)) return ''
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, ss)
    const diffMs = now.getTime() - start.getTime()
    if (diffMs < 0) return ''
    const totalSec = Math.floor(diffMs / 1000)
    const totalMin = Math.floor(totalSec / 60)
    const sec = totalSec % 60
    if (totalMin < 60) return `${totalMin}m ${sec}s`
    const hrs = Math.floor(totalMin / 60)
    const mins = totalMin % 60
    return `${hrs}h ${mins}m`
  } catch {
    return ''
  }
}

function jobDateLabel(finishedAt?: string | null): string {
  const src = finishedAt ?? new Date().toISOString()
  try {
    const d = new Date(src.replace(/(\.\d{3})\d+/, '$1'))
    if (isNaN(d.getTime())) return ''
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
  } catch { return '' }
}

function JobRow({ job, onClick }: { job: Job; onClick: () => void }) {
  const colors: Record<string, string> = {
    PROCESSING: '#00f2fe', DONE: '#4ade80', FAILED: '#ff007a',
    PENDING: '#fbbf24', DEAD: '#475569',
  }
  const color = colors[job.status] ?? '#6e7681'
  const elapsed = elapsedSince(job.time)
  const agentName = job.id.replace(/-\d+(-step\d+)?$/, '')
  return (
    <div className="ov-job-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, cursor: 'pointer' }}
      onClick={onClick}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span className="ov-job-dot" style={{ background: color, flexShrink: 0 }} />
        <span className="ov-job-id" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {agentName}
        </span>
        <span className="ov-job-status" style={{ color, flexShrink: 0 }}>{job.status}</span>
        <span style={{ fontSize: 10, color: 'var(--muted)', flexShrink: 0, fontFamily: 'var(--mono)' }}>
          {jobDateLabel(job.finishedAt)}
        </span>
        <span className="ov-job-time" style={{ flexShrink: 0 }}>{job.time}</span>
        {job.status === 'PROCESSING' && elapsed && (
          <span className="job-card-elapsed" style={{ flexShrink: 0 }}>{elapsed}</span>
        )}
        <ChevronRight size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
      </div>
      {job.pipelineTotal && (
        <div className="job-card-pipeline" style={{ margin: '2px 20px 0' }}>
          <div className="job-pipeline-bar">
            <div className="job-pipeline-fill"
              style={{ width: `${((job.pipelineStep ?? 0) + 1) / job.pipelineTotal * 100}%`, background: color }} />
          </div>
          <span className="job-pipeline-label">{(job.pipelineStep ?? 0) + 1}/{job.pipelineTotal}</span>
        </div>
      )}
    </div>
  )
}

export function OverviewPage() {
  const { snapshot, nodes, setSelectedJob } = useApp()
  const navigate = useNavigate()
  const [page, setPage] = useState(0)
  const metrics = snapshot?.metrics ?? { pending: 0, processing: 0, done: 0, failed: 0 }
  const obs = snapshot?.observability
  const agents = snapshot?.agents ?? []
  const tokens = snapshot?.tokenMetrics
  const nodesOnline = nodes.filter(n => n.status === 'ready').length

  const parseTs = (iso?: string | null) => iso ? new Date(iso.replace(/(\.\d{3})\d+/, '$1')).getTime() : 0
  const isActive = (s: string) => s === 'PROCESSING' || s === 'PENDING'

  const rawJobs = snapshot?.jobs ?? []
  // Key by content so useMemo is stable across renders where reference changes but data doesn't
  const jobsKey = rawJobs.map(j => `${j.id}:${j.status}:${j.finishedAt ?? ''}:${j.pipelineStep ?? ''}`).join('|')
  const jobs = useMemo(() => [...rawJobs].sort((a, b) => {
    const aAct = isActive(a.status), bAct = isActive(b.status)
    if (aAct !== bAct) return aAct ? -1 : 1
    const tDiff = parseTs(b.finishedAt) - parseTs(a.finishedAt)
    return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id) // stable tiebreaker
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [jobsKey])

  const totalPages = Math.ceil(jobs.length / PAGE_SIZE)
  const safePage   = Math.min(page, Math.max(0, totalPages - 1))
  const pageJobs   = jobs.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  function goToJob(job: Job) {
    setSelectedJob({ queue: job.queue, id: job.id })
    navigate('/jobs')
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">Overview</h1>
        <div className="page-time">{snapshot?.time ?? '—'}</div>
      </div>
      <p className="page-desc">Real-time snapshot of your CORTEX swarm — active jobs, agent health, and system throughput.</p>

      {/* Metrics row */}
      <div className="ov-cards">
        <StatusCard icon={Activity}    label="Processing"   value={metrics.processing} color="#00f2fe"
          onClick={() => navigate('/jobs?filter=PROCESSING')} />
        <StatusCard icon={Clock}       label="Pending"      value={metrics.pending}    color="#fbbf24"
          onClick={() => navigate('/jobs?filter=PENDING')} />
        <StatusCard icon={CheckCircle2}label="Done"         value={metrics.done}       color="#4ade80"
          onClick={() => navigate('/jobs?filter=DONE')} />
        <StatusCard icon={XCircle}     label="Failed"       value={metrics.failed}     color="#ff007a"
          onClick={() => navigate('/jobs?filter=FAILED')} />
        <StatusCard icon={Cpu}         label="Agents"       value={agents.length}      color="#a78bfa"
          onClick={() => navigate('/agents')} />
        <StatusCard icon={Zap}         label="Nodes online" value={nodesOnline}        color="#4ade80"
          sub={nodes.length > 0 ? `${nodes.length} total` : undefined}
          onClick={() => navigate('/nodes')} />
      </div>

      {/* Observability + Tokens */}
      {obs && (
        <div className="ov-row">
          <div className="ov-section">
            <div className="section-title">Observability</div>
            <div className="ov-obs-grid">
              <div className="ov-obs-item">
                <div className="ov-obs-val">{obs.jobsPerMin}</div>
                <div className="ov-obs-key">jobs/min</div>
              </div>
              <div className="ov-obs-item">
                <div className="ov-obs-val" style={{ color: parseFloat(obs.successRate) > 95 ? '#10d68e' : '#f04455' }}>
                  {obs.successRate}%
                </div>
                <div className="ov-obs-key">success rate</div>
              </div>
              <div className="ov-obs-item">
                <div className="ov-obs-val">{obs.p50Ms}<span className="ov-obs-unit">ms</span></div>
                <div className="ov-obs-key">p50 latency</div>
              </div>
              <div className="ov-obs-item">
                <div className="ov-obs-val">{obs.p95Ms}<span className="ov-obs-unit">ms</span></div>
                <div className="ov-obs-key">p95 latency</div>
              </div>
            </div>
            {/* Sparkline */}
            <div className="ov-sparkline">
              {obs.sparkline.map(([, v], i) => (
                <div key={i} className="ov-spark-bar"
                  style={{ height: `${Math.max(4, (v / (Math.max(...obs.sparkline.map(s => s[1])) || 1)) * 40)}px` }} />
              ))}
            </div>
          </div>

          {tokens && tokens.byProvider.length > 0 && (
            <div className="ov-section">
              <div className="section-title"><TrendingUp size={13} style={{ marginRight: 6 }} />LLM Tokens</div>
              <div className="ov-tokens">
                {tokens.byProvider.map(p => (
                  <div key={p.provider} className="ov-token-row">
                    <span className="ov-token-provider">{p.provider}</span>
                    <div className="ov-token-bar-wrap">
                      <div className="ov-token-bar"
                        style={{ width: `${(p.total / (tokens.total.total || 1)) * 100}%` }} />
                    </div>
                    <span className="ov-token-count">{p.total.toLocaleString()}</span>
                  </div>
                ))}
                <div className="ov-token-total">Total: {tokens.total.total.toLocaleString()} tokens</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Live jobs */}
      <div className="ov-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="section-title" style={{ marginBottom: 0 }}>Live Jobs</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {totalPages > 1 && (
              <>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>{safePage + 1}/{totalPages}</span>
                <button className="icon-btn" disabled={safePage === 0} onClick={() => setPage(p => Math.max(0, p - 1))}><ChevronLeft size={13} /></button>
                <button className="icon-btn" disabled={safePage >= totalPages - 1} onClick={() => setPage(p => p + 1)}><ChevronRight size={13} /></button>
              </>
            )}
            <button style={{ fontSize: 11, color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3 }}
              onClick={() => navigate('/jobs')}>
              Ver todos <ChevronRight size={12} />
            </button>
          </div>
        </div>
        {jobs.length === 0
          ? <div className="empty-state">No active jobs</div>
          : <div className="ov-jobs">
              {pageJobs.map(j => <JobRow key={j.id} job={j} onClick={() => goToJob(j)} />)}
            </div>
        }
      </div>
    </div>
  )
}
