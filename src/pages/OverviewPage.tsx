import { useState, useMemo } from 'react'
import { Activity, CheckCircle2, Clock, XCircle, Zap, Cpu, TrendingUp, ChevronRight, ChevronLeft, Info, AlertTriangle, SkullIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import type { Job } from '../types/api'

const PAGE_SIZE = 8

// ── Tooltip ───────────────────────────────────────────────────────────────────
function Tip({ text }: { text: string }) {
  const [show, setShow] = useState(false)
  return (
    <span className="ov-tip-wrap"
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}>
      <Info size={11} className="ov-tip-icon" />
      {show && <span className="ov-tip-box">{text}</span>}
    </span>
  )
}

// ── Status card ───────────────────────────────────────────────────────────────
function StatusCard({ icon: Icon, label, value, sub, desc, color, onClick, warn }: {
  icon: React.ElementType; label: string; value: string | number
  sub?: string; desc?: string; color: string; onClick?: () => void; warn?: boolean
}) {
  return (
    <div
      className={`ov-card${onClick ? ' ov-card-clickable' : ''}${warn ? ' ov-card-warn' : ''}`}
      onClick={onClick}
      title={desc}
    >
      <div className="ov-card-icon" style={{ color, background: `${color}18` }}>
        <Icon size={20} strokeWidth={1.8} />
      </div>
      <div className="ov-card-body">
        <div className="ov-card-value" style={{ color: warn ? '#f87171' : undefined }}>{value}</div>
        <div className="ov-card-label">{label}</div>
        {sub  && <div className="ov-card-sub">{sub}</div>}
        {desc && <div className="ov-card-desc">{desc}</div>}
      </div>
      {warn && <AlertTriangle size={14} className="ov-card-warn-icon" />}
    </div>
  )
}

// ── Helpers ───────────────────────────────────────────────────────────────────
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
  } catch { return '' }
}

function jobDateLabel(finishedAt?: string | null): string {
  const src = finishedAt ?? new Date().toISOString()
  try {
    const d = new Date(src.replace(/(\.\d{3})\d+/, '$1'))
    if (isNaN(d.getTime())) return ''
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
  } catch { return '' }
}

// ── Status legend ─────────────────────────────────────────────────────────────
const STATUS_META: Record<string, { color: string; label: string; desc: string }> = {
  PROCESSING: { color: '#00f2fe', label: 'Ejecutando',  desc: 'El worker está corriendo este job ahora mismo' },
  PENDING:    { color: '#fbbf24', label: 'En cola',     desc: 'Esperando que el worker lo tome' },
  DONE:       { color: '#4ade80', label: 'Completado',  desc: 'Terminó exitosamente' },
  FAILED:     { color: '#ff007a', label: 'Falló',       desc: 'Terminó con error — puedes reintentar desde Jobs' },
  DEAD:       { color: '#475569', label: 'Abandonado',  desc: 'Superó el máximo de reintentos (3x) y fue descartado' },
}

function StatusLegend() {
  return (
    <div className="ov-legend">
      {Object.entries(STATUS_META).map(([status, { color, label, desc }]) => (
        <span key={status} className="ov-legend-item" title={desc}>
          <span className="ov-legend-dot" style={{ background: color }} />
          <span className="ov-legend-status">{status}</span>
          <span className="ov-legend-label">— {label}</span>
        </span>
      ))}
    </div>
  )
}

// ── Job row ───────────────────────────────────────────────────────────────────
function JobRow({ job, onClick }: { job: Job; onClick: () => void }) {
  const meta = STATUS_META[job.status]
  const color = meta?.color ?? '#6e7681'
  const elapsed = elapsedSince(job.time)
  const agentName = job.id.replace(/-\d+(-step\d+)?$/, '')
  const isDead = job.status === 'DEAD'

  return (
    <div className="ov-job-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4, cursor: 'pointer' }}
      onClick={onClick}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span className="ov-job-dot" style={{ background: color, flexShrink: 0 }} />
        <span className="ov-job-id" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {agentName}
        </span>

        {/* Status badge */}
        <span className="ov-job-status-badge" style={{ background: `${color}18`, color, borderColor: `${color}40` }}
          title={meta?.desc}>
          {isDead && <SkullIcon size={9} style={{ marginRight: 3 }} />}
          {job.status}
        </span>

        <span style={{ fontSize: 10, color: 'var(--muted)', flexShrink: 0, fontFamily: 'var(--mono)' }}>
          {jobDateLabel(job.finishedAt)}
        </span>
        <span className="ov-job-time" style={{ flexShrink: 0 }}>{job.time}</span>
        {job.status === 'PROCESSING' && elapsed && (
          <span className="job-card-elapsed" style={{ flexShrink: 0 }}>+{elapsed}</span>
        )}
        <ChevronRight size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
      </div>

      {job.pipelineTotal && (
        <div className="job-card-pipeline" style={{ margin: '2px 20px 0' }}>
          <span style={{ fontSize: 9, color: 'var(--muted)', marginRight: 6 }}>pipeline</span>
          <div className="job-pipeline-bar">
            <div className="job-pipeline-fill"
              style={{ width: `${((job.pipelineStep ?? 0) + 1) / job.pipelineTotal * 100}%`, background: color }} />
          </div>
          <span className="job-pipeline-label" title={`Paso ${(job.pipelineStep ?? 0) + 1} de ${job.pipelineTotal}`}>
            {(job.pipelineStep ?? 0) + 1}/{job.pipelineTotal}
          </span>
        </div>
      )}
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export function OverviewPage() {
  const { snapshot, nodes, setSelectedJob } = useApp()
  const navigate = useNavigate()
  const [page, setPage] = useState(0)

  const metrics = snapshot?.metrics ?? { pending: 0, processing: 0, done: 0, failed: 0 }
  const obs     = snapshot?.observability
  const agents  = snapshot?.agents ?? []
  const tokens  = snapshot?.tokenMetrics
  const nodesOnline  = nodes.filter(n => n.status === 'ready').length
  const nodesOffline = nodes.filter(n => n.status !== 'ready').length

  const parseTs = (iso?: string | null) => iso ? new Date(iso.replace(/(\.\d{3})\d+/, '$1')).getTime() : 0
  const isActive = (s: string) => s === 'PROCESSING' || s === 'PENDING'

  const rawJobs = snapshot?.jobs ?? []
  const jobsKey = rawJobs.map(j => `${j.id}:${j.status}:${j.finishedAt ?? ''}:${j.pipelineStep ?? ''}`).join('|')
  const jobs = useMemo(() => [...rawJobs].sort((a, b) => {
    const aAct = isActive(a.status), bAct = isActive(b.status)
    if (aAct !== bAct) return aAct ? -1 : 1
    const tDiff = parseTs(b.finishedAt) - parseTs(a.finishedAt)
    return tDiff !== 0 ? tDiff : a.id.localeCompare(b.id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [jobsKey])

  const totalPages = Math.ceil(jobs.length / PAGE_SIZE)
  const safePage   = Math.min(page, Math.max(0, totalPages - 1))
  const pageJobs   = jobs.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)

  const failedCount = metrics.failed ?? 0
  const deadCount   = jobs.filter(j => j.status === 'DEAD').length
  const successRate = parseFloat(obs?.successRate ?? '100')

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
      <p className="page-desc">
        Vista en tiempo real de tu swarm CORTEX — jobs activos, salud de agentes y throughput del sistema.
        Cada dato se actualiza vía SSE sin necesidad de recargar.
      </p>

      {/* ── Warnings ── */}
      {failedCount > 0 && (
        <div className="ov-alert ov-alert-error" onClick={() => navigate('/jobs?filter=FAILED')}
          style={{ cursor: 'pointer' }}>
          <AlertTriangle size={14} />
          <strong>{failedCount} job{failedCount > 1 ? 's' : ''} fallaron</strong>
          <span>— revisa el error y reintenta desde la sección Jobs</span>
          <ChevronRight size={13} style={{ marginLeft: 'auto' }} />
        </div>
      )}
      {deadCount > 0 && (
        <div className="ov-alert ov-alert-dead">
          <SkullIcon size={13} />
          <strong>{deadCount} job{deadCount > 1 ? 's' : ''} abandonados (DEAD)</strong>
          <span>— superaron 3 reintentos y fueron descartados. Usa "Purge Dead" en Jobs para limpiarlos.</span>
        </div>
      )}
      {nodesOffline > 0 && (
        <div className="ov-alert ov-alert-warn">
          <AlertTriangle size={14} />
          <span>{nodesOffline} nodo{nodesOffline > 1 ? 's' : ''} sin conexión — ve a Nodes para reconectar</span>
        </div>
      )}

      {/* ── Metric cards ── */}
      <div className="ov-cards">
        <StatusCard icon={Activity}     label="Ejecutando"    value={metrics.processing} color="#00f2fe"
          desc="Jobs que el worker está procesando ahora mismo"
          onClick={() => navigate('/jobs?filter=PROCESSING')} />
        <StatusCard icon={Clock}        label="En cola"       value={metrics.pending}    color="#fbbf24"
          desc="Jobs esperando que el worker quede libre"
          onClick={() => navigate('/jobs?filter=PENDING')} />
        <StatusCard icon={CheckCircle2} label="Completados"   value={metrics.done}       color="#4ade80"
          desc="Jobs que terminaron exitosamente (histórico total)"
          onClick={() => navigate('/jobs?filter=DONE')} />
        <StatusCard icon={XCircle}      label="Fallidos"      value={failedCount}        color="#ff007a"
          desc="Jobs que terminaron con error — haz clic para revisarlos"
          warn={failedCount > 0}
          onClick={() => navigate('/jobs?filter=FAILED')} />
        <StatusCard icon={Cpu}          label="Agentes"       value={agents.length}      color="#a78bfa"
          desc="Scripts .kts registrados en ~/.koupper/agents"
          onClick={() => navigate('/agents')} />
        <StatusCard icon={Zap}          label="Nodos online"  value={nodesOnline}        color="#4ade80"
          sub={nodes.length > 0 ? `${nodes.length} total registrados` : 'Ninguno registrado'}
          desc="Máquinas remotas con el daemon koupper activo y respondiendo heartbeat"
          warn={nodesOffline > 0}
          onClick={() => navigate('/nodes')} />
      </div>

      {/* ── Observability ── */}
      {obs && (
        <>
        <div className="ov-section" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <div className="section-title" style={{ marginBottom: 0 }}>Observabilidad</div>
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>· últimos 60 min</span>
          </div>

          {(() => {
            const noData = Number(obs.jobsPerMin) === 0 && Number(obs.p50Ms) === 0
            const p50 = Number(obs.p50Ms)
            const p95 = Number(obs.p95Ms)
            const fmtMs = (ms: number) => ms >= 1000 ? `${(ms/1000).toFixed(1)}s` : `${ms}ms`
            return noData ? (
              <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                Sin actividad en los últimos 60 min — los datos aparecen cuando corren jobs
              </div>
            ) : (
              <div className="ov-obs-grid">
                <div className="ov-obs-item">
                  <div className="ov-obs-val">{obs.jobsPerMin}</div>
                  <div className="ov-obs-key">
                    jobs por minuto
                    <Tip text="Cuántos jobs termina el sistema por minuto en promedio. Más alto = más trabajo procesado." />
                  </div>
                </div>
                <div className="ov-obs-item">
                  <div className="ov-obs-val" style={{ color: successRate >= 95 ? '#10d68e' : successRate >= 80 ? '#fbbf24' : '#f04455' }}>
                    {obs.successRate}%
                  </div>
                  <div className="ov-obs-key">
                    jobs exitosos
                    <Tip text="De cada 100 jobs que corrieron, cuántos terminaron bien. Bajo 80% = algo está fallando seguido." />
                  </div>
                  {successRate < 80 && (
                    <div style={{ fontSize: 9, color: '#f04455', marginTop: 2 }}>⚠ revisar jobs fallidos</div>
                  )}
                </div>
                <div className="ov-obs-item">
                  <div className="ov-obs-val">{fmtMs(p50)}</div>
                  <div className="ov-obs-key">
                    duración típica
                    <Tip text="La mitad de los jobs terminan antes de este tiempo. Es el tiempo 'normal' que tarda un job." />
                  </div>
                </div>
                <div className="ov-obs-item">
                  <div className="ov-obs-val" style={{ color: p95 > p50 * 5 ? '#fbbf24' : undefined }}>{fmtMs(p95)}</div>
                  <div className="ov-obs-key">
                    duración máx (95%)
                    <Tip text="El 95% de los jobs terminan antes de este tiempo. Si es mucho mayor que la duración típica, algunos jobs están tardando demasiado." />
                  </div>
                  {p95 > p50 * 5 && p50 > 0 && (
                    <div style={{ fontSize: 9, color: '#fbbf24', marginTop: 2 }}>⚠ outliers lentos</div>
                  )}
                </div>
              </div>
            )
          })()}

          <div style={{ fontSize: 10, color: 'var(--muted)', marginBottom: 4 }}>
            Actividad por minuto (última hora)
          </div>
          <div className="ov-sparkline">
            {obs.sparkline.map(([, v], i) => (
              <div key={i} className="ov-spark-bar"
                style={{ height: `${Math.max(4, (v / (Math.max(...obs.sparkline.map(s => s[1])) || 1)) * 40)}px` }} />
            ))}
          </div>
        </div>

        {tokens && tokens.byProvider.length > 0 && (
          <div className="ov-section" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <div className="section-title" style={{ marginBottom: 0 }}>
                <TrendingUp size={13} style={{ marginRight: 6 }} />Tokens LLM
              </div>
              <Tip text="Tokens consumidos por proveedor de IA en esta sesión. Input = texto enviado, Output = respuesta." />
            </div>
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
              <div className="ov-token-total">
                Total sesión: <strong>{tokens.total.total.toLocaleString()}</strong> tokens
                <Tip text="1,000 tokens ≈ 750 palabras" />
              </div>
            </div>
          </div>
          )}
        </>
      )}

      {/* ── Live jobs ── */}
      <div className="ov-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="section-title" style={{ marginBottom: 0 }}>Jobs recientes</div>
            <Tip text="Jobs activos primero, luego histórico ordenado por fecha. Haz clic en cualquiera para ver detalle y logs." />
          </div>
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

        <StatusLegend />

        {jobs.length === 0
          ? (
            <div className="empty-state">
              <div>Sin jobs registrados</div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                Los jobs aparecen aquí cuando un agente es ejecutado por el worker o el heartbeat
              </div>
            </div>
          )
          : <div className="ov-jobs">
              {pageJobs.map(j => <JobRow key={j.id} job={j} onClick={() => goToJob(j)} />)}
            </div>
        }
      </div>
    </div>
  )
}
