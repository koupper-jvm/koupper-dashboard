import { useState, useEffect } from 'react'
import { RotateCcw, Trash2, FileText, CheckCircle2, XCircle, Clock, Hash, Layers, ChevronRight, Search, X } from 'lucide-react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import type { Job, JobDetail, AgentSchema, AgentSchemaField } from '../types/api'

const STATUS_COLOR: Record<string, string> = {
  PROCESSING: '#00f2fe', DONE: '#4ade80', FAILED: '#ff007a',
  PENDING: '#fbbf24', DEAD: '#475569',
}

function isFailedResult(result: string | null | undefined): boolean {
  if (!result) return false
  try { return JSON.parse(result)?.success === false } catch {}
  return result.includes('success=false')
}

function resolveStatus(status: string, result?: string | null): { label: string; color: string } {
  if (status === 'DONE' && isFailedResult(result))
    return { label: 'FAILED', color: '#ff007a' }
  return { label: status, color: STATUS_COLOR[status] ?? '#6e7681' }
}

function scriptName(id: string) {
  return id.replace(/-\d+$/, '')
}

function jobDateLabel(finishedAt?: string | null): string | null {
  if (!finishedAt) return null
  try {
    // Truncate to milliseconds — JS can't parse nanosecond precision
    const normalized = finishedAt.replace(/(\.\d{3})\d+/, '$1')
    const d = new Date(normalized)
    if (isNaN(d.getTime())) return null
    const now = new Date()
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const jobMidnight   = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    const diffDays = Math.round((todayMidnight.getTime() - jobMidnight.getTime()) / 86_400_000)
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: diffDays > 365 ? 'numeric' : undefined })
  } catch { return null }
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
    return `${Math.floor(totalMin / 60)}h ${totalMin % 60}m`
  } catch { return '' }
}

function JobCard({ job, selected, onClick }: { job: Job; selected: boolean; onClick: () => void }) {
  const { label, color } = resolveStatus(job.status, job.result)
  return (
    <div data-jobid={job.id} className={`job-card ${selected ? 'job-card-selected' : ''}`} onClick={onClick}>
      <div className="job-card-top">
        <span className="job-card-dot" style={{ background: color }} />
        <span className="job-card-id">{scriptName(job.id)}</span>
        <span className="job-card-status" style={{ color }}>{label}</span>
      </div>
      <div className="job-card-meta">
        <span className="job-card-queue" title="Queue">⬡ {job.queue}</span>
        {job.status === 'PROCESSING' && elapsedSince(job.time) && (
          <span className="job-card-elapsed">{elapsedSince(job.time)}</span>
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
        <span style={{ fontSize: 10, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {jobDateLabel(job.finishedAt) ?? new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}
        </span>
        <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{job.time}</span>
      </div>
      {job.pipelineTotal && (
        <div className="job-card-pipeline">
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

function ProvisionResultView({ result }: { result: Record<string, unknown> }) {
  const success = result.success as boolean
  const steps   = (result.steps as string[]) ?? []
  const error   = result.error as string | undefined
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        {success
          ? <CheckCircle2 size={16} style={{ color: '#4ade80', flexShrink: 0 }} />
          : <XCircle size={16} style={{ color: '#ff007a', flexShrink: 0 }} />
        }
        <span style={{ fontSize: 13, fontWeight: 600, color: success ? '#4ade80' : '#ff007a' }}>
          {String(result.action ?? '')} {success ? 'exitoso' : 'fallido'}
        </span>
        <code style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)', marginLeft: 'auto' }}>
          {String(result.host ?? '')}
        </code>
      </div>
      {steps.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {steps.map((s, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12 }}>
              <span style={{ color: '#4ade80', flexShrink: 0, marginTop: 1 }}>✓</span>
              <span style={{ color: 'var(--text-secondary)' }}>{s}</span>
            </div>
          ))}
        </div>
      )}
      {error && (
        <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 6, background: 'rgba(255,0,122,0.08)', border: '1px solid rgba(255,0,122,0.2)', fontSize: 12, color: '#ff007a', fontFamily: 'var(--mono)' }}>
          {error}
        </div>
      )}
    </div>
  )
}

function InputView({ input }: { input: unknown }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return <pre style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 }}>{JSON.stringify(input, null, 2)}</pre>
  }
  const entries = Object.entries(input as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {entries.map(([k, v]) => (
        <div key={k} style={{ display: 'flex', gap: 8, fontSize: 12 }}>
          <span style={{ color: 'var(--muted)', fontFamily: 'var(--mono)', minWidth: 120, flexShrink: 0 }}>{k}</span>
          <span style={{ color: 'var(--text-secondary)', wordBreak: 'break-all', fontFamily: typeof v === 'object' ? 'var(--mono)' : 'inherit' }}>
            {typeof v === 'object' ? JSON.stringify(v) : String(v)}
          </span>
        </div>
      ))}
    </div>
  )
}

// Parse Kotlin data class toString() format: "ClassName(key=value, key2=[a, b])"
// Handles nested classes and arrays. Strings with commas are preserved intact.
function parseKotlinDataClass(str: string): Record<string, unknown> | null {
  const match = str.match(/^(\w+)\(([\s\S]*)\)$/)
  if (!match) return null
  const result: Record<string, unknown> = {}
  const content = match[2]
  let depth = 0, current = '', key = '', parsingKey = true
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (ch === '[' || ch === '(') depth++
    else if (ch === ']' || ch === ')') depth--
    if (parsingKey && depth === 0 && ch === '=') { key = current.trim(); current = ''; parsingKey = false }
    else if (!parsingKey && depth === 0 && ch === ',' && content[i + 1] === ' ') {
      // Check if next token looks like a key (followed by =) or is a value continuation
      const after = content.slice(i + 2)
      const nextIsKey = /^\w+\s*=/.test(after)
      if (nextIsKey) {
        result[key] = parseKotlinValue(current.trim()); current = ''; key = ''; parsingKey = true; i++
      } else {
        current += ch // comma is part of a string value
      }
    } else { current += ch }
  }
  if (key) result[key] = parseKotlinValue(current.trim())
  return Object.keys(result).length > 0 ? result : null
}

function parseKotlinValue(str: string): unknown {
  if (str === 'null') return null
  if (str === 'true') return true
  if (str === 'false') return false
  
  // Try nested data class first: ClassName(key=val, key=Class2(...))
  const nested = parseKotlinDataClass(str)
  if (nested) return nested
  
  // Array: need parenthesis-aware split
  if (str.startsWith('[') && str.endsWith(']')) {
    const inner = str.slice(1, -1).trim()
    if (!inner) return []
    // Split by ', ' but respect nested brackets/parens
    const items: string[] = []
    let depth = 0, start = 0
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i]
      if (ch === '[' || ch === '(') depth++
      else if (ch === ']' || ch === ')') depth--
      else if (depth === 0 && ch === ',' && inner[i + 1] === ' ') {
        items.push(inner.slice(start, i).trim()); start = i + 2; i++
      }
    }
    items.push(inner.slice(start).trim())
    return items.map(s => parseKotlinValue(s))
  }
  
  const n = Number(str); if (!isNaN(n) && str !== '') return n
  return str
}

function FieldList({ fields }: { fields: AgentSchemaField[] }) {
  return (
    <div style={{ paddingLeft: 12, borderLeft: '2px solid var(--border)', marginTop: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
      {fields.map(f => (
        <div key={f.name} style={{ display: 'flex', gap: 8, fontSize: 11, fontFamily: 'var(--mono)' }}>
          <span style={{ color: 'var(--text-secondary)', minWidth: 110, flexShrink: 0 }}>{f.name}</span>
          <span style={{ color: '#7dd3fc' }}>{f.type}</span>
          {f.default !== undefined && <span style={{ color: 'var(--muted)' }}>= {f.default}</span>}
        </div>
      ))}
    </div>
  )
}

function SchemaBlock({ label, typeName, fields, accent, emptyHint }: {
  label: string; typeName?: string; fields?: AgentSchemaField[]; accent: string; emptyHint?: string
}) {
  return (
    <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>{label}</div>
      {typeName
        ? <>
            <code style={{ fontFamily: 'var(--mono)', fontSize: 13, color: accent }}>{typeName}</code>
            {fields && fields.length > 0 && <FieldList fields={fields} />}
          </>
        : <span style={{ fontSize: 12, color: 'var(--muted)', fontStyle: 'italic' }}>
            {emptyHint ?? '—'}
          </span>
      }
    </div>
  )
}

function SchemaView({ schema }: { schema: AgentSchema }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <SchemaBlock label="Input" typeName={schema.inputType} fields={schema.inputFields} accent="var(--accent)" emptyHint="—" />
      <SchemaBlock label="Output" typeName={schema.outputType ?? 'Unit'} fields={schema.outputType === 'Unit' ? undefined : schema.outputFields} accent={schema.outputType === 'Unit' ? 'var(--muted)' : '#4ade80'} />
      {schema.envVars && schema.envVars.length > 0 && (
        <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 8 }}>Env vars</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {schema.envVars.map(ev => (
              <div key={ev.name} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 11, fontFamily: 'var(--mono)' }}>
                <code style={{ color: '#fbbf24', flexShrink: 0, minWidth: 120 }}>{ev.name}</code>
                <span style={{ color: 'var(--muted)' }}>=</span>
                {ev.value != null
                  ? <span style={{ color: 'var(--text-secondary)', wordBreak: 'break-all' }}>{ev.value}</span>
                  : <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>not set</span>
                }
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 10, paddingBottom: 6, borderBottom: '1px solid var(--border)' }}>
        {title}
      </div>
      {children}
    </div>
  )
}

// The panel only needs the job ref — it finds status/result from context internally
function JobDetailPanel({ jobRef, onRetry, onDelete }: {
  jobRef: { id: string; queue: string }
  onRetry: () => void
  onDelete: () => void
}) {
  const navigate = useNavigate()
  const { snapshot, setSelectedJob } = useApp()
  const [detail, setDetail]         = useState<JobDetail | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting]     = useState(false)
  const [loadingDetail, setLoading] = useState(false)

  // Find full job data from snapshot (status, result, time)
  const job: Job | undefined = snapshot?.jobs.find(
    j => j.id === jobRef.id && j.queue === jobRef.queue
  )

  useEffect(() => {
    setDetail(null)
    setLoading(true)
    fetch(`/api/jobs/detail/${jobRef.id}`)
      .then(r => r.json())
      .then(d => { if (d.ok && d.found) setDetail(d.job as JobDetail) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [jobRef.id, jobRef.queue])

  const status = job?.status ?? (detail as Record<string,unknown> | null)?.status as string ?? 'UNKNOWN'
  const detailResult = (detail as Record<string,unknown> | null)?.result
  const resultForStatus = job?.result ?? (typeof detailResult === 'string' ? detailResult : null)
  const { label: statusLabel, color } = resolveStatus(status, resultForStatus)
  const name   = detail?.fileName ?? scriptName(jobRef.id)

  // Input: explicit input object (parsed if it came back as a JSON string), or env vars
  const rawInput = (detail as Record<string, unknown> | null)?.input ?? (detail as Record<string, unknown> | null)?.env ?? null
  const inputData: unknown = rawInput == null ? null
    : typeof rawInput === 'string'
      ? (() => { try { return JSON.parse(rawInput) } catch { return rawInput } })()
      : rawInput

  // Output: result from file (priority) or snapshot
  // API may return result as already-parsed object or as a JSON string
  const rawResultRaw = (detail as Record<string, unknown> | null)?.result ?? job?.result ?? null
  const rawResult: string | null = rawResultRaw == null ? null
    : typeof rawResultRaw === 'string' ? rawResultRaw
    : JSON.stringify(rawResultRaw)
  let parsedResult: Record<string, unknown> | null = null
  if (rawResultRaw != null) {
    if (typeof rawResultRaw === 'object' && !Array.isArray(rawResultRaw)) {
      parsedResult = rawResultRaw as Record<string, unknown>
    } else {
      try { parsedResult = JSON.parse(rawResult!) }
      catch { try { parsedResult = parseKotlinDataClass(rawResult!) } catch { parsedResult = null } }
    }
  }
  const isProvResult = !!(parsedResult && 'steps' in parsedResult && 'success' in parsedResult)

  async function handleDelete() {
    setDeleting(true)
    await fetch('/api/jobs/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: jobRef.id }),
    }).catch(() => {})
    setDeleting(false)
    onDelete()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div style={{ paddingBottom: 16, borderBottom: '1px solid var(--border)', marginBottom: 20, flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, fontFamily: 'var(--mono)', marginBottom: 6 }}>
              {name}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color }}>● {statusLabel}</span>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>⬡ {jobRef.queue}</span>
              {status === 'PROCESSING' && job?.time && elapsedSince(job.time) && (
                <span style={{ fontSize: 11, color: '#00f2fe' }}>{elapsedSince(job.time)}</span>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}>
            {confirmDelete ? (
              <>
                <span style={{ fontSize: 11, color: '#ff007a' }}>¿Borrar?</span>
                <button className="icon-btn icon-btn-danger" title="Confirmar borrado" onClick={handleDelete} disabled={deleting}>
                  {deleting ? '…' : <Trash2 size={14} />}
                </button>
                <button className="icon-btn" title="Cancelar" onClick={() => setConfirmDelete(false)}>✕</button>
              </>
            ) : (
              <>
                <button className="icon-btn" title="Reintentar jobs fallidos en esta cola" onClick={onRetry}><RotateCcw size={14} /></button>
                <button className="icon-btn icon-btn-danger" title="Borrar este job" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /></button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable body */}
      <div style={{ flex: 1, overflowY: 'auto' }}>

        <Section title="Información">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12 }}>
              <Hash size={12} style={{ color: 'var(--muted)', flexShrink: 0, marginTop: 2 }} />
              <span style={{ color: 'var(--muted)', minWidth: 80, flexShrink: 0 }}>ID</span>
              <code style={{ fontSize: 10, color: 'var(--muted)', fontFamily: 'var(--mono)', wordBreak: 'break-all' }}>{jobRef.id}</code>
            </div>
            {job?.time && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <Clock size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                <span style={{ color: 'var(--muted)', minWidth: 80 }}>Iniciado</span>
                <span style={{ color: 'var(--text-secondary)' }}>{job.time}</span>
              </div>
            )}
            {detail?.submittedAt && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <Clock size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                <span style={{ color: 'var(--muted)', minWidth: 80 }}>Enviado</span>
                <span style={{ color: 'var(--text-secondary)' }}>{new Date(detail.submittedAt).toLocaleString()}</span>
              </div>
            )}
            {!!(detail as Record<string, unknown> | null)?.completedAt && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <Clock size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                <span style={{ color: 'var(--muted)', minWidth: 80 }}>Completado</span>
                <span style={{ color: 'var(--text-secondary)' }}>{new Date(String((detail as Record<string, unknown>).completedAt)).toLocaleString()}</span>
              </div>
            )}
            {detail?.scriptPath && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <FileText size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                <span style={{ color: 'var(--muted)', minWidth: 80 }}>Script</span>
                <code style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'var(--mono)' }}>{detail.scriptPath}</code>
              </div>
            )}
            {detail?.clientId && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <Layers size={12} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                <span style={{ color: 'var(--muted)', minWidth: 80 }}>Cliente</span>
                <span style={{ color: 'var(--text-secondary)' }}>{detail.clientId}</span>
              </div>
            )}
          </div>
        </Section>

        {/* Schema */}
        {detail?.schema && (
          <Section title="Tipo">
            <SchemaView schema={detail.schema} />
          </Section>
        )}

        {/* Input — always show */}
        <Section title="Input">
          {loadingDetail
            ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>Cargando…</span>
            : inputData != null
              ? <InputView input={inputData} />
              : detail?.schema?.inputType
                ? <span style={{ fontSize: 12, color: 'var(--muted)', fontStyle: 'italic' }}>
                    Input pasado en memoria entre steps del pipeline
                  </span>
                : <span style={{ fontSize: 12, color: 'var(--muted)', fontStyle: 'italic' }}>
                    Sin parámetros de entrada
                  </span>
          }
        </Section>

        {/* Output */}
        <Section title="Output">
          {rawResult
            ? isProvResult
              ? <ProvisionResultView result={parsedResult!} />
              : parsedResult
                ? <InputView input={parsedResult} />
                : <pre style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'var(--mono)', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 }}>{rawResult}</pre>
            : detail?.logError
              ? <div style={{ padding: '8px 10px', borderRadius: 6, background: 'rgba(255,0,122,0.08)', border: '1px solid rgba(255,0,122,0.2)', fontSize: 11, color: '#ff007a', fontFamily: 'var(--mono)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{detail.logError}</div>
              : status === 'PROCESSING'
                ? <span style={{ fontSize: 12, color: 'var(--accent)' }}>Ejecutando…</span>
                : <span style={{ fontSize: 12, color: 'var(--muted)' }}>Sin resultado aún</span>
          }
        </Section>
      </div>

      {/* Footer: link to logs */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 8, flexShrink: 0 }}>
        <button
          style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', padding: 0 }}
          onClick={() => {
            setSelectedJob({ queue: jobRef.queue, id: jobRef.id })
            navigate('/logs')
          }}
        >
          <FileText size={13} />
          Ver logs de ejecución
          <ChevronRight size={13} />
        </button>
      </div>
    </div>
  )
}

export function JobsPage() {
  const { snapshot, selectedJob, setSelectedJob } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const [filter, setFilter] = useState<string>(() => searchParams.get('filter') ?? 'all')
  const [query, setQuery] = useState('')

  useEffect(() => {
    const param = searchParams.get('filter') ?? 'all'
    setFilter(param)
  }, [searchParams])

  // Scroll selected job card into view when selectedJob changes (e.g. navigated from logs)
  useEffect(() => {
    if (!selectedJob) return
    const el = document.querySelector<HTMLElement>(`[data-jobid="${selectedJob.id}"]`)
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedJob?.id])

  const parseTs = (iso?: string | null) => iso ? new Date(iso.replace(/(\.\d{3})\d+/, '$1')).getTime() : 0
  const isActive = (s: string) => s === 'PROCESSING' || s === 'PENDING'
  const jobs = [...(snapshot?.jobs ?? [])].sort((a, b) => {
    const aAct = isActive(a.status), bAct = isActive(b.status)
    if (aAct !== bAct) return aAct ? -1 : 1
    return parseTs(b.finishedAt) - parseTs(a.finishedAt)
  })
  const lq = query.trim().toLowerCase()
  const filtered = jobs.filter(j =>
    (filter === 'all' || j.status === filter) &&
    (!lq || j.id.toLowerCase().includes(lq) || j.queue.toLowerCase().includes(lq))
  )

  async function retryJob() {
    if (!selectedJob) return
    await fetch('/api/jobs/retry', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: selectedJob.id, queue: selectedJob.queue }),
    }).catch(() => {})
  }

  function deleteJob() {
    setSelectedJob(null)
  }

  return (
    <div className={`page page-split${selectedJob ? ' has-selection' : ''}`}>
      {/* Left: job list */}
      <div className="jobs-list-col">
        <h2 className="col-title">Jobs</h2>
        <p className="col-desc">Cola de ejecución de todos los agentes.</p>
        <div className="search-box col-search" style={{ marginBottom: 10 }}>
          <Search size={14} />
          <input placeholder="Buscar por nombre…" value={query} onChange={e => setQuery(e.target.value)} />
          {query && <button onClick={() => setQuery('')}><X size={13} /></button>}
        </div>
        <div className="jobs-filter-pills">
          {['all', 'PROCESSING', 'PENDING', 'DONE', 'FAILED'].map(s => (
            <button key={s}
              className={`filter-pill ${filter === s ? 'active' : ''}`}
              style={filter === s && s !== 'all' ? { borderColor: STATUS_COLOR[s], color: STATUS_COLOR[s] } : {}}
              onClick={() => {
                setFilter(s)
                s === 'all' ? setSearchParams({}) : setSearchParams({ filter: s })
              }}
            >{s === 'all' ? 'Todos' : s}</button>
          ))}
        </div>

        <div className="jobs-count" style={{ marginTop: 12 }}>
          {filtered.length} job{filtered.length !== 1 ? 's' : ''}
        </div>

        <div className="jobs-cards">
          {filtered.length === 0
            ? <div className="empty-state">Sin jobs con ese filtro</div>
            : filtered.map(j => (
                <JobCard key={j.id} job={j} selected={selectedJob?.id === j.id}
                  onClick={() => setSelectedJob(selectedJob?.id === j.id ? null : { queue: j.queue, id: j.id })} />
              ))
          }
        </div>
      </div>

      {/* Right: job detail — renders whenever selectedJob is set */}
      <div className="jobs-log-col">
        {selectedJob
          ? <JobDetailPanel jobRef={selectedJob} onRetry={retryJob} onDelete={deleteJob} />
          : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 12, color: 'var(--muted)' }}>
              <FileText size={32} strokeWidth={1.4} style={{ color: 'var(--muted-2, #2a3a55)' }} />
              <span style={{ fontSize: 13 }}>Selecciona un job para ver su detalle</span>
            </div>
          )
        }
      </div>
    </div>
  )
}
