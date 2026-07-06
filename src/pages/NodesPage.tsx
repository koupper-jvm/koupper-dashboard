import { useState, useMemo, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Server, Wifi, WifiOff, Clock, Plus, Trash2, X, Play, FolderOpen, RefreshCw, Pencil, Info } from 'lucide-react'
import { useApp } from '../context/AppContext'
import type { NodeInfo } from '../hooks/useNodes'

const AGENT_INFO: Record<string, { label: string; desc: string }> = {
  FileIndexerAgent:    { label: 'Indexer',   desc: 'Escanea y cataloga archivos en el workspace' },
  SummarizerAgent:     { label: 'Summarizer', desc: 'Resume contenido usando el LLM del nodo' },
  RssFeedAgent:        { label: 'RSS',        desc: 'Descarga e indexa feeds RSS' },
  KnowledgeQueryAgent: { label: 'Query',      desc: 'Responde preguntas desde la base de conocimiento' },
  HeartbeatAgent:      { label: 'Heartbeat',  desc: 'Reporta salud del nodo al central cada N segundos' },
  NodeHeartbeatAgent:  { label: 'Metrics',    desc: 'Reporta CPU/RAM/disco/load/temp al central cada 30s' },
}

const ROLES = [
  {
    value: 'monitor',
    label: 'Monitor',
    desc: 'Reporta métricas de hardware cada 30s — sin carga de trabajo adicional',
    installs: ['NodeHeartbeatAgent'],
  },
  {
    value: 'indexer',
    label: 'Indexer',
    desc: 'Monitoreo + catálogo de archivos del workspace (NAS, disco externo, etc.)',
    installs: ['NodeHeartbeatAgent', 'FileIndexerAgent'],
  },
  {
    value: 'worker',
    label: 'Worker',
    desc: 'Nodo compute completo: indexa, resume con LLM local, ingiere RSS y responde queries',
    installs: ['NodeHeartbeatAgent', 'FileIndexerAgent', 'SummarizerAgent', 'RssFeedAgent', 'KnowledgeQueryAgent'],
  },
]

const sshCredsKey = (host: string) => `cortex-ssh-${host}`

function loadSshCreds(host: string): { user: string; keyPath?: string; password?: string } | null {
  try { return JSON.parse(localStorage.getItem(sshCredsKey(host)) ?? 'null') } catch { return null }
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const s = Math.floor(diff / 1_000)
  if (s < 5) return 'ahora'
  if (s < 120) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

interface ProvisionFormData {
  host: string
  user: string
  password: string
  keyPath: string
  port: string
  role: string
  workspacePath: string
  llmUrl: string
  llmModel: string
  centralUrl: string
  force: boolean
}

function ProvisionModal({ onClose, onProvisioned }: {
  onClose: () => void
  onProvisioned: (host: string, jobId: string) => void
}) {
  const { nodes } = useApp()
  const [form, setForm] = useState<ProvisionFormData>({
    host: '',
    user: '',
    password: '',
    keyPath: '',
    port: '',
    role: 'monitor',
    workspacePath: '',
    llmUrl: '',
    llmModel: '',
    centralUrl: '',
    force: false,
  })
  const [serverUrl, setServerUrl] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(d => { if (d.serverUrl) setServerUrl(d.serverUrl) }).catch(() => {})
  }, [])
  const [submitting, setSubmitting] = useState(false)
  const [dupError, setDupError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof ProvisionFormData, string>>>({})
  const [nodeTest, setNodeTest] = useState<{ state: 'idle' | 'testing' | 'ok' | 'err'; msg: string }>({ state: 'idle', msg: '' })
  const [nodeDirs, setNodeDirs] = useState<string[]>([])
  const [llmModels, setLlmModels] = useState<string[]>([])
  const [llmUrlStatus, setLlmUrlStatus] = useState<'idle' | 'loading' | 'ok' | 'err'>('idle')
  const [llmUrlMsg, setLlmUrlMsg] = useState('')

  const llmRequired = form.role === 'worker'
  const workspaceRequired = form.role !== 'monitor'

  function validateUrl(url: string): string | null {
    if (!url) return null
    try {
      const u = new URL(url)
      if (!['http:', 'https:'].includes(u.protocol)) return 'Debe ser http:// o https://'
      return null
    } catch { return 'URL inválida — usa http://ip:puerto' }
  }

  function validatePort(port: string): string | null {
    if (!port) return null
    const n = parseInt(port, 10)
    if (isNaN(n) || n < 1 || n > 65535) return 'Puerto inválido (1-65535)'
    return null
  }

  function setFieldError(field: keyof ProvisionFormData, err: string | null) {
    setFieldErrors(prev => { const n = { ...prev }; if (err) n[field] = err; else delete n[field]; return n })
  }

  async function fetchModels(url: string) {
    if (!url || validateUrl(url)) return
    setLlmUrlStatus('loading'); setLlmUrlMsg(''); setLlmModels([])
    try {
      const d = await fetch('/api/llm-models', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      }).then(r => r.json())
      if (d.ok && d.models?.length) {
        setLlmModels(d.models)
        setLlmUrlStatus('ok'); setLlmUrlMsg(`${d.models.length} modelos`)
        if (!form.llmModel && d.models.length === 1) set('llmModel', d.models[0])
      } else {
        setLlmUrlStatus('err'); setLlmUrlMsg(d.error ?? 'Sin modelos disponibles')
      }
    } catch (e: any) { setLlmUrlStatus('err'); setLlmUrlMsg(e.message ?? 'No se pudo conectar') }
  }

  function validateAll(): boolean {
    const errs: Partial<Record<keyof ProvisionFormData, string>> = {}
    if (!form.host.trim()) errs.host = 'Host requerido'
    else { const e = validateHostFormat(form.host.trim()); if (e) errs.host = e }
    if (!form.user.trim()) errs.user = 'Usuario requerido'
    if (!form.password.trim() && !form.keyPath.trim()) errs.password = 'Contraseña o llave SSH requerida'
    const portErr = validatePort(form.port); if (portErr) errs.port = portErr
    if (workspaceRequired && !form.workspacePath.trim()) errs.workspacePath = 'Directorio requerido para este rol'
    if (llmRequired) {
      if (!form.llmUrl.trim()) errs.llmUrl = 'URL del LLM requerida para rol worker'
      else { const e = validateUrl(form.llmUrl); if (e) errs.llmUrl = e }
      if (!form.llmModel.trim()) errs.llmModel = 'Modelo requerido para rol worker'
    } else if (form.llmUrl.trim()) {
      const e = validateUrl(form.llmUrl); if (e) errs.llmUrl = e
    }
    if (form.centralUrl.trim()) {
      const e = validateUrl(form.centralUrl); if (e) errs.centralUrl = e
    }
    setFieldErrors(errs)
    return Object.keys(errs).length === 0
  }

  async function testNode() {
    const host = form.host.trim()
    const user = form.user.trim()
    const pass = form.password.trim()
    if (!host || !user || !pass) return
    setNodeTest({ state: 'testing', msg: '' })
    try {
      // Encola un job de prueba SSH (action=run con echo) y espera el resultado
      const res = await fetch('/api/run-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'NodeProvisionerAgent',
          queue: 'default',
          input: JSON.stringify({ action: 'test', host, user, password: pass, port: parseInt(form.port, 10) || 22 }),
        }),
      })
      const data = await res.json()
      if (!data.ok) { setNodeTest({ state: 'err', msg: data.error ?? 'error encolando job' }); return }
      // Poll /api/jobs/detail/:id hasta 45s
      const jobId = data.jobId
      for (let i = 0; i < 45; i++) {
        await new Promise(r => setTimeout(r, 1000))
        const detail = await fetch(`/api/jobs/detail/${encodeURIComponent(jobId)}`).then(r => r.json()).catch(() => null)
        if (!detail?.found) continue
        const job = detail.job
        if (job.status === 'FAILED' || job.status === 'DEAD') {
          setNodeTest({ state: 'err', msg: 'SSH falló — verifica credenciales' }); return
        }
        // _cached=true means the job file is gone (processed); status field is absent for DONE jobs
        const isDone = job.status === 'DONE' || job._cached
        if (isDone) {
          const raw = job.result
          const result = typeof raw === 'string' ? (() => { try { return JSON.parse(raw) } catch { return null } })() : raw
          if (result?.success) {
            setNodeTest({ state: 'ok', msg: result.steps?.[0] ?? 'SSH conectado' })
            if (Array.isArray(result.dirs) && result.dirs.length) setNodeDirs(result.dirs)
          } else if (result) setNodeTest({ state: 'err', msg: result.error ?? 'credenciales incorrectas' })
          else setNodeTest({ state: 'err', msg: 'SSH no respondió correctamente' })
          return
        }
      }
      setNodeTest({ state: 'err', msg: 'timeout — sin respuesta' })
    } catch (e: any) {
      setNodeTest({ state: 'err', msg: e.message ?? 'error de red' })
    }
  }

  function set(field: keyof ProvisionFormData, value: string | boolean) {
    setForm(f => ({ ...f, [field]: value }))
    if (field === 'host') { setDupError(null); setFieldError('host', null) }
  }

  function validateHostFormat(host: string): string | null {
    if (!host.trim()) return 'Host requerido'
    const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/
    const hostname = /^[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?)*$/
    if (!ipv4.test(host) && !hostname.test(host)) return 'Formato inválido (usa IP o hostname válido)'
    if (ipv4.test(host)) {
      const parts = host.split('.').map(Number)
      if (parts.some(p => p > 255)) return 'IP inválida (octeto > 255)'
    }
    return null
  }

  const selectedRole = ROLES.find(r => r.value === form.role) ?? ROLES[0]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validateAll()) return
    const host = form.host.trim()

    const existing = nodes.find(n => n.host === host)
    if (existing) {
      setDupError(`Ya registrado como "${existing.host}"`); return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/api/run-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'NodeProvisionerAgent',
          queue: 'default',
          input: JSON.stringify({
            action: 'install',
            host,
            user: form.user,
            ...(form.password ? { password: form.password } : {}),
            ...(form.keyPath  ? { keyPath:  form.keyPath  } : {}),
            port: parseInt(form.port, 10) || 22,
            role: form.role,
            ...(form.workspacePath ? { workspacePath: form.workspacePath } : {}),
            ...(form.llmUrl    ? { llmUrl:    form.llmUrl }    : {}),
            ...(form.llmModel  ? { llmModel:  form.llmModel }  : {}),
            ...(form.centralUrl ? { centralUrl: form.centralUrl } : {}),
            ...(form.force ? { force: true } : {}),
          }),
        }),
      })
      const data = await res.json()
      if (data.ok && data.jobId) {
        onProvisioned(host, data.jobId)
        return
      }
    } catch { /* ignore */ }
    setSubmitting(false)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">Provision new node</span>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <p style={{ fontSize: 11, color: 'var(--muted)', margin: '0 0 10px', textAlign: 'right' }}>
              <span style={{ color: '#f87171' }}>*</span> Campo requerido
            </p>

            {/* Host */}
            <div className="modal-field">
              <label className="modal-label">Host (IP o hostname) <span style={{ color: '#f87171' }}>*</span></label>
              <input className="modal-input" value={form.host}
                onChange={e => { set('host', e.target.value); setNodeTest({ state: 'idle', msg: '' }); setDupError(null); setFieldError('host', null) }}
                onBlur={e => { const v = e.target.value.trim(); setFieldError('host', validateHostFormat(v)) }}
                placeholder="192.168.1.100"
                style={(dupError || fieldErrors.host) ? { borderColor: '#f87171' } : undefined} />
              {dupError && <span className="field-error">{dupError}</span>}
              {fieldErrors.host && !dupError && <span className="field-error">{fieldErrors.host}</span>}
            </div>

            {/* User + Port */}
            <div className="modal-row">
              <div className="modal-field">
                <label className="modal-label">Usuario SSH <span style={{ color: '#f87171' }}>*</span></label>
                <input className="modal-input" value={form.user}
                  onChange={e => { set('user', e.target.value); setFieldError('user', null) }}
                  onBlur={e => setFieldError('user', !e.target.value.trim() ? 'Usuario requerido' : null)}
                  placeholder="pi"
                  style={fieldErrors.user ? { borderColor: '#f87171' } : undefined} />
                {fieldErrors.user && <span className="field-error">{fieldErrors.user}</span>}
              </div>
              <div className="modal-field">
                <label className="modal-label">Puerto SSH</label>
                <input className="modal-input" value={form.port}
                  onChange={e => { set('port', e.target.value); setFieldError('port', null) }}
                  onBlur={e => setFieldError('port', validatePort(e.target.value))}
                  placeholder="22"
                  style={fieldErrors.port ? { borderColor: '#f87171' } : undefined} />
                {fieldErrors.port && <span className="field-error">{fieldErrors.port}</span>}
              </div>
            </div>

            {/* Password / Key */}
            <div className="modal-field">
              <label className="modal-label">Contraseña SSH <span style={{ color: '#f87171' }}>*</span></label>
              <input className="modal-input" type="password" value={form.password}
                onChange={e => { set('password', e.target.value); setFieldError('password', null) }}
                onBlur={e => { if (!e.target.value.trim() && !form.keyPath.trim()) setFieldError('password', 'Contraseña o llave SSH requerida') }}
                placeholder="••••••••"
                style={fieldErrors.password ? { borderColor: '#f87171' } : undefined} />
              {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
            </div>
            <div className="modal-field">
              <label className="modal-label">Llave SSH <span style={{ color: 'var(--muted)', fontWeight: 400 }}>(alternativa al password)</span></label>
              <input className="modal-input" value={form.keyPath}
                onChange={e => { set('keyPath', e.target.value); setFieldError('password', null) }}
                placeholder="~/.ssh/id_rsa" />
            </div>

            {/* SSH test */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <button type="button" className="node-action-btn node-action-primary"
                disabled={!form.host.trim() || !form.user.trim() || (!form.password.trim() && !form.keyPath.trim()) || nodeTest.state === 'testing'}
                onClick={testNode} style={{ fontSize: 11, padding: '4px 10px' }}>
                {nodeTest.state === 'testing' ? '⟳ Probando SSH…' : 'Probar conexión SSH'}
              </button>
              {nodeTest.state === 'ok'  && <span style={{ fontSize: 11, color: '#4ade80' }}>✓ {nodeTest.msg}</span>}
              {nodeTest.state === 'err' && <span style={{ fontSize: 11, color: '#f87171' }}>✗ {nodeTest.msg}</span>}
            </div>

            {/* Role */}
            <div className="modal-field">
              <label className="modal-label">Rol del nodo <span style={{ color: '#f87171' }}>*</span></label>
              <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                {ROLES.map(r => (
                  <button key={r.value} type="button"
                    className={`run-modal-tab ${form.role === r.value ? 'active' : ''}`}
                    onClick={() => { set('role', r.value); setFieldErrors(prev => { const n = { ...prev }; delete n.llmUrl; delete n.llmModel; return n }) }}>
                    {r.label}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>{selectedRole.desc}</div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {selectedRole.installs.map(a => (
                  <span key={a} style={{ fontSize: 10, padding: '2px 6px', borderRadius: 4, background: 'rgba(99,179,237,0.12)', color: 'var(--accent)', fontFamily: 'var(--mono)' }}>{a}</span>
                ))}
              </div>
            </div>

            {/* Workspace */}
            <div className="modal-field">
              <label className="modal-label">
                Workspace (directorio a indexar)
                {workspaceRequired && <span style={{ color: '#f87171' }}> *</span>}
              </label>
              <input className="modal-input" value={form.workspacePath}
                onChange={e => { set('workspacePath', e.target.value); setFieldError('workspacePath', null) }}
                onBlur={e => setFieldError('workspacePath', workspaceRequired && !e.target.value.trim() ? 'Directorio requerido para este rol' : null)}
                placeholder="/home/pi/files"
                style={fieldErrors.workspacePath ? { borderColor: '#f87171' } : undefined} />
              {fieldErrors.workspacePath && <span className="field-error">{fieldErrors.workspacePath}</span>}
              {nodeDirs.length > 0 && (
                <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  <span style={{ fontSize: 10, color: 'var(--muted)', alignSelf: 'center' }}>Del nodo:</span>
                  {nodeDirs.map(d => (
                    <button key={d} type="button"
                      onClick={() => { set('workspacePath', d); setFieldError('workspacePath', null) }}
                      style={{ fontSize: 10, padding: '2px 8px', borderRadius: 4, border: '1px solid var(--border)', background: form.workspacePath === d ? 'rgba(99,179,237,0.18)' : 'transparent', color: form.workspacePath === d ? 'var(--accent)' : 'var(--muted)', cursor: 'pointer', fontFamily: 'var(--mono)' }}>
                      {d}
                    </button>
                  ))}
                </div>
              )}
              {nodeDirs.length === 0 && nodeTest.state !== 'ok' && (
                <span style={{ fontSize: 10, color: 'var(--muted)', marginTop: 4, display: 'block' }}>
                  Haz el test SSH para ver las carpetas disponibles del nodo
                </span>
              )}
            </div>

            {/* LLM URL */}
            <div className="modal-field">
              <label className="modal-label">
                LAN LLM URL {llmRequired && <span style={{ color: '#f87171' }}>*</span>}
              </label>
              <input className="modal-input" value={form.llmUrl}
                onChange={e => { set('llmUrl', e.target.value); setFieldError('llmUrl', null); setLlmModels([]); setLlmUrlStatus('idle') }}
                onBlur={e => {
                  const v = e.target.value.trim()
                  const err = llmRequired && !v ? 'URL del LLM requerida para rol worker' : validateUrl(v)
                  setFieldError('llmUrl', err)
                  if (v && !err) fetchModels(v)
                }}
                placeholder="http://192.168.1.14:1234"
                style={fieldErrors.llmUrl ? { borderColor: '#f87171' } : llmUrlStatus === 'ok' ? { borderColor: '#4ade80' } : llmUrlStatus === 'err' ? { borderColor: '#f87171' } : undefined} />
              {fieldErrors.llmUrl && <span className="field-error">{fieldErrors.llmUrl}</span>}
              {!fieldErrors.llmUrl && llmUrlStatus === 'loading' && <span style={{ fontSize: 10, color: 'var(--muted)', marginTop: 4, display: 'block' }}>⟳ Conectando al servidor LLM…</span>}
              {!fieldErrors.llmUrl && llmUrlStatus === 'ok'      && <span style={{ fontSize: 10, color: '#4ade80', marginTop: 4, display: 'block' }}>✓ Conectado — {llmUrlMsg}</span>}
              {!fieldErrors.llmUrl && llmUrlStatus === 'err'     && <span style={{ fontSize: 10, color: '#f87171', marginTop: 4, display: 'block' }}>✗ {llmUrlMsg}</span>}
            </div>

            {/* LLM Model — select if models loaded, else input */}
            <div className="modal-field">
              <label className="modal-label">
                Modelo LLM {llmRequired && <span style={{ color: '#f87171' }}>*</span>}
              </label>
              {llmModels.length > 0 ? (
                <select className="modal-input" value={form.llmModel}
                  onChange={e => { set('llmModel', e.target.value); setFieldError('llmModel', null) }}
                  style={fieldErrors.llmModel ? { borderColor: '#f87171' } : undefined}>
                  <option value="">— selecciona un modelo —</option>
                  {llmModels.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              ) : (
                <input className="modal-input" value={form.llmModel}
                  onChange={e => { set('llmModel', e.target.value); setFieldError('llmModel', null) }}
                  onBlur={e => setFieldError('llmModel', llmRequired && !e.target.value.trim() ? 'Modelo requerido para rol worker' : null)}
                  placeholder="google/gemma-4-12b"
                  style={fieldErrors.llmModel ? { borderColor: '#f87171' } : undefined} />
              )}
              {fieldErrors.llmModel && <span className="field-error">{fieldErrors.llmModel}</span>}
            </div>

            {/* Central URL */}
            <div className="modal-field">
              <label className="modal-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                CORTEX Central URL
                <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }} className="info-tip">
                  <Info size={12} style={{ color: 'var(--muted)', cursor: 'default' }} />
                  <span className="info-tip-bubble">
                    URL del servidor CORTEX principal (este servidor).<br />
                    El nodo remoto la usará para enviar heartbeats y resultados de vuelta al hub central.<br />
                    Déjalo vacío si el nodo opera de forma independiente.
                  </span>
                </span>
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="modal-input" value={form.centralUrl}
                  onChange={e => { set('centralUrl', e.target.value); setFieldError('centralUrl', null) }}
                  onBlur={e => setFieldError('centralUrl', validateUrl(e.target.value.trim()))}
                  placeholder="http://192.168.1.19:18083"
                  style={{ flex: 1, ...(fieldErrors.centralUrl ? { borderColor: '#f87171' } : {}) }} />
                <button type="button" onClick={() => { set('centralUrl', serverUrl ?? window.location.origin); setFieldError('centralUrl', null) }}
                  style={{ padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted)', fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap' }}
                  title={serverUrl ?? window.location.origin}>
                  Usar esta
                </button>
              </div>
              {fieldErrors.centralUrl && <span className="field-error">{fieldErrors.centralUrl}</span>}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, cursor: 'pointer', userSelect: 'none' }}>
              <input type="checkbox" checked={form.force} onChange={e => set('force', e.target.checked)}
                style={{ accentColor: 'var(--accent)', width: 14, height: 14 }} />
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                Forzar reinstalación <span style={{ color: '#f87171' }}>(sobreescribe JARs aunque ya estén instalados)</span>
              </span>
            </label>
          </div>
          <div className="modal-footer">
            <button type="button" className="modal-cancel" onClick={onClose}>Cancelar</button>
            <button type="submit" className="modal-submit" disabled={submitting || !!dupError}>
              {submitting ? 'Iniciando…' : 'Provision'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function RunScriptModal({ node, onClose }: { node: NodeInfo; onClose: () => void }) {
  const navigate = useNavigate()
  const { setSelectedJob } = useApp()
  const agents = node.agents ?? []

  // Creds: localStorage takes priority, server-saved key as fallback
  const saved = useMemo(() => loadSshCreds(node.host), [node.host])
  const hasSavedCreds = !!(saved || (node.sshUser && node.sshKeyPath))

  const [script, setScript]   = useState(agents[0] ?? '')
  const [sshUser, setSshUser] = useState(saved?.user ?? node.sshUser ?? '')
  const [sshKey, setSshKey]   = useState(saved?.keyPath ?? node.sshKeyPath ?? '')
  const [sshPass, setSshPass] = useState(saved?.password ?? '')
  const [useKey, setUseKey]   = useState(!!(saved?.keyPath ?? node.sshKeyPath))
  const [running, setRunning] = useState(false)
  const [jobId, setJobId]     = useState<string | null>(null)
  const [showCreds, setShowCreds] = useState(!hasSavedCreds)

  function forgetCreds() {
    localStorage.removeItem(sshCredsKey(node.host))
    setSshUser(''); setSshKey(''); setSshPass('')
    setUseKey(false); setShowCreds(true)
  }

  async function enqueue(user: string, key: string | undefined, pass: string | undefined, scriptName: string) {
    // Persist to localStorage so next open is pre-filled
    localStorage.setItem(sshCredsKey(node.host), JSON.stringify({
      user, ...(key ? { keyPath: key } : { password: pass }),
    }))
    // Persist key path server-side too
    await fetch(`/api/nodes/update/${encodeURIComponent(node.host)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sshUser: user, ...(key ? { sshKeyPath: key } : {}) }),
    }).catch(() => {})
    const res = await fetch('/api/run-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'NodeProvisionerAgent',
        queue: 'default',
        input: JSON.stringify({
          action: 'run',
          host: node.host,
          user,
          scriptName: scriptName.replace(/\.kts$/, ''),
          ...(key ? { keyPath: key } : { password: pass }),
        }),
      }),
    })
    return res.json()
  }

  async function handleRun() {
    if (!script) return
    const user = sshUser || ''
    const key  = useKey ? sshKey : undefined
    const pass = !useKey ? sshPass : undefined
    if (!user || (useKey ? !key : !pass)) return
    setRunning(true)
    try {
      const data = await enqueue(user, key, pass, script)
      if (data.ok) { setJobId(data.jobId); setShowCreds(false) }
      else setShowCreds(true)
    } catch {}
    setRunning(false)
  }

  const canRun = !!(script && sshUser && (useKey ? sshKey : sshPass))

  const credsLabel = saved
    ? `${saved.user} · ${saved.keyPath ? saved.keyPath : '●●●●'}`
    : `${node.sshUser} · ${node.sshKeyPath}`

  return createPortal(
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box node-run-modal">
        <div className="modal-header">
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            Run en <code style={{ color: 'var(--accent)', fontFamily: 'var(--mono)', fontSize: 12 }}>{node.host}</code>
          </span>
          <button className="modal-close" onClick={onClose}><X size={14} /></button>
        </div>

        {jobId ? (
          <div className="node-run-modal-body">
            <div className="run-modal-result ok">
              Job encolado — <code style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>{jobId}</code>
            </div>
          </div>
        ) : (
          <div className="node-run-modal-body">
            <div className="run-modal-field">
              <label className="run-modal-label">Agente</label>
              {agents.length === 0
                ? <span style={{ fontSize: 11, color: 'var(--muted)' }}>Sin agentes registrados</span>
                : <select className="node-run-select" value={script} onChange={e => setScript(e.target.value)} autoFocus>
                    {agents.map(a => <option key={a} value={a}>{a.replace(/\.kts$/, '')}</option>)}
                  </select>
              }
            </div>

            {/* Compact saved-creds row */}
            {hasSavedCreds && !showCreds && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 10, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  SSH: <code style={{ fontFamily: 'var(--mono)' }}>{credsLabel}</code>
                </span>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button style={{ fontSize: 10, background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer' }}
                    onClick={() => setShowCreds(true)}>cambiar</button>
                  <button style={{ fontSize: 10, background: 'none', border: 'none', color: 'var(--danger, #f87171)', cursor: 'pointer' }}
                    onClick={forgetCreds}>olvidar</button>
                </div>
              </div>
            )}

            {/* Full creds form */}
            {showCreds && (
              <>
                <div className="run-modal-field">
                  <label className="run-modal-label">Usuario SSH</label>
                  <input className="modal-input" value={sshUser} onChange={e => setSshUser(e.target.value)} placeholder="pi" />
                </div>
                <div className="run-modal-field">
                  <label className="run-modal-label">Autenticación</label>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                    <button className={`run-modal-tab ${useKey ? 'active' : ''}`} onClick={() => setUseKey(true)}>Clave SSH</button>
                    <button className={`run-modal-tab ${!useKey ? 'active' : ''}`} onClick={() => setUseKey(false)}>Contraseña</button>
                  </div>
                  {useKey
                    ? <input className="modal-input" value={sshKey} onChange={e => setSshKey(e.target.value)} placeholder="~/.ssh/id_rsa" />
                    : <input className="modal-input" type="password" value={sshPass} onChange={e => setSshPass(e.target.value)} placeholder="contraseña SSH" />
                  }
                </div>
              </>
            )}
          </div>
        )}

        <div className="node-run-modal-footer">
          {jobId ? (
            <>
              <button className="node-action-btn" onClick={onClose}>Cerrar</button>
              <button className="node-action-btn node-action-primary"
                onClick={() => {
                  setSelectedJob({ queue: 'default', id: jobId! })
                  onClose()
                  navigate('/jobs')
                }}>
                Ver job →
              </button>
            </>
          ) : (
            <>
              <button className="node-action-btn" onClick={onClose}>Cancelar</button>
              <button className="node-action-btn node-action-primary" onClick={handleRun} disabled={running || !canRun}>
                <Play size={11} style={{ display: 'inline', marginRight: 4 }} />
                {running ? 'Conectando SSH…' : 'Run'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

function nodeEffectiveStatus(node: NodeInfo): 'ready' | 'stale' | 'offline' {
  if (node.status === 'uninstalled') return 'offline'
  const lastSeen = node.lastSeenAt ?? node.registeredAt
  if (!lastSeen) return 'stale'
  const ageMs = Date.now() - new Date(lastSeen).getTime()
  if (ageMs > 10 * 60 * 1000) return 'stale'
  return 'ready'
}

function NodeCard({ node, onProvision: _onProvision }: { node: NodeInfo; onProvision: () => void }) {
  const { refreshNodes } = useApp()
  const effective = nodeEffectiveStatus(node)
  const isReady = effective === 'ready'
  const isOff   = node.status === 'uninstalled'
  const isStale = effective === 'stale'
  const [reconnecting,     setReconnecting]     = useState(false)
  const [reconnectPending, setReconnectPending] = useState(false)
  const [reconnectError,   setReconnectError]   = useState(false)
  const [actioning,        setActioning]        = useState(false)
  const [showRunModal,     setShowRunModal]     = useState(false)
  const [showEditModal,    setShowEditModal]    = useState(false)
  const [confirmDelete,    setConfirmDelete]    = useState(false)

  const busy = reconnecting || reconnectPending || actioning

  useEffect(() => {
    if (reconnectPending && isReady) { setReconnectPending(false); setReconnectError(false) }
  }, [isReady, reconnectPending])

  useEffect(() => {
    if (!reconnectPending) return
    const t = setTimeout(() => { setReconnectPending(false); setReconnectError(true) }, 30_000)
    return () => clearTimeout(t)
  }, [reconnectPending])

  async function handleDelete() {
    setActioning(true)
    await fetch(`/api/nodes/delete/${encodeURIComponent(node.host)}`).catch(() => {})
    setConfirmDelete(false)
    refreshNodes()
    setActioning(false)
  }

  async function handleUninstall() {
    setActioning(true)
    await fetch('/api/run-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'NodeProvisionerAgent', queue: 'default',
        input: JSON.stringify({
          action: 'uninstall',
          host: node.host,
          user: node.sshUser || '',
          ...(node.sshKeyPath ? { keyPath: node.sshKeyPath } : {}),
        }),
      }),
    }).catch(() => {})
    setActioning(false)
  }

  async function handleReconnect() {
    setReconnecting(true)
    setReconnectError(false)
    try {
      const res = await fetch(`/api/nodes/touch/${encodeURIComponent(node.host)}`)
      const data = await res.json()
      if (data.ok) setReconnectPending(true)
      else setReconnectError(true)
    } catch { setReconnectError(true) }
    setReconnecting(false)
  }

  const cardClass = isReady ? 'node-card-ready' : isStale ? 'node-card-stale' : 'node-card-off'
  const chipClass = isReady ? 'chip-green' : isStale ? 'chip-amber' : 'chip-gray'
  const chipLabel = isReady ? '● online' : reconnectPending ? '⟳ esperando heartbeat' : isStale ? '◌ stale' : '○ offline'
  const iconColor = isReady ? '#4ade80' : isStale ? '#fbbf24' : '#475569'

  return (
    <div className={`node-card ${cardClass}`}>
      <div className="node-card-header">
        <div className="node-card-icon" style={{ color: iconColor }}>
          {isReady ? <Wifi size={20} strokeWidth={1.8} /> : <WifiOff size={20} strokeWidth={1.8} />}
        </div>
        <div className="node-card-info">
          <div className="node-card-host">{node.host}</div>
          <div className={`node-card-status-text ${isReady ? 'text-green' : 'text-muted'}`}>
            {isStale ? `last seen ${timeAgo(node.lastSeenAt ?? node.registeredAt)}` : node.status}
          </div>
        </div>
        <span className={`node-status-chip ${chipClass}`}>{chipLabel}</span>
      </div>

      {!isOff && (
        <>
          <div className="node-card-divider" />
          <div className="node-card-body">
            {node.role && node.role !== 'none' && (
              <div className="node-meta-row">
                <Server size={13} />
                <span>Rol: <strong>{node.role}</strong></span>
              </div>
            )}
            {node.workspacePath && (
              <div className="node-meta-row" title={node.workspacePath}>
                <FolderOpen size={13} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {node.workspacePath}
                </span>
              </div>
            )}
            {node.agents.length > 0 && (
              <div style={{ marginTop: 6 }}>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {node.agents.map(a => {
                    const name = a.replace(/\.kts$/, '')
                    const info = AGENT_INFO[name]
                    return (
                      <span key={a} title={info?.desc ?? name} style={{
                        fontSize: 10, padding: '2px 7px', borderRadius: 4,
                        background: 'rgba(99,179,237,0.10)', color: 'var(--accent)',
                        fontFamily: 'var(--mono)', cursor: 'default'
                      }}>
                        {info?.label ?? name}
                      </span>
                    )
                  })}
                </div>
              </div>
            )}
            {node.status !== 'uninstalled' && (
              <div className="node-metrics" style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="node-metrics-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  Hardware
                  {!node.metrics && (
                    <span style={{ fontSize: 10, color: 'var(--accent)', opacity: 0.6, fontFamily: 'var(--mono)', animation: 'pulse 2s ease-in-out infinite' }}>
                      ⟳ aguardando heartbeat
                    </span>
                  )}
                </div>
                <div className="node-metric-row">
                  <span className="node-metric-label">CPU</span>
                  <div className="node-metric-bar">
                    {node.metrics && <div className="node-metric-fill" style={{ width: `${Math.min(100, node.metrics.cpuPercent)}%`, background: node.metrics.cpuPercent > 80 ? 'var(--accent-2)' : 'var(--accent)' }} />}
                  </div>
                  <span className="node-metric-val" style={{ opacity: node.metrics ? 1 : 0.3 }}>{node.metrics ? `${Math.round(node.metrics.cpuPercent)}%` : '—'}</span>
                </div>
                <div className="node-metric-row">
                  <span className="node-metric-label">RAM</span>
                  <div className="node-metric-bar">
                    {node.metrics && <div className="node-metric-fill" style={{ width: `${Math.min(100, node.metrics.ramUsedPercent)}%`, background: node.metrics.ramUsedPercent > 80 ? 'var(--accent-2)' : 'var(--green)' }} />}
                  </div>
                  <span className="node-metric-val" style={{ opacity: node.metrics ? 1 : 0.3 }}>{node.metrics ? `${Math.round(node.metrics.ramUsedPercent)}%` : '—'}</span>
                </div>
                <div className="node-metric-row">
                  <span className="node-metric-label">Disk</span>
                  <div className="node-metric-bar">
                    {node.metrics && <div className="node-metric-fill" style={{ width: `${Math.min(100, node.metrics.diskUsedPercent)}%`, background: node.metrics.diskUsedPercent > 80 ? 'var(--accent-2)' : '#a78bfa' }} />}
                  </div>
                  <span className="node-metric-val" style={{ opacity: node.metrics ? 1 : 0.3 }}>{node.metrics ? `${Math.round(node.metrics.diskUsedPercent)}%` : '—'}</span>
                </div>
                {node.metrics && (
                  <div className="node-metrics-sub">
                    Load: {node.metrics.load1m.toFixed(1)} / {node.metrics.load5m.toFixed(1)} / {node.metrics.load15m.toFixed(1)}
                    {node.metrics.temperatureC > 0 && ` · ${node.metrics.temperatureC}°C`}
                  </div>
                )}
              </div>
            )}
            {node.registeredAt && (
              <div className="node-meta-row" style={{ marginTop: 6 }}>
                <Clock size={13} />
                <span>Visto {timeAgo(node.lastSeenAt ?? node.registeredAt)}</span>
              </div>
            )}
          </div>
        </>
      )}

      {/* Status message — separate from action row */}
      {(reconnectPending || reconnectError) && (
        <div className={`node-card-msg ${reconnectError ? 'node-card-msg-error' : 'node-card-msg-warn'}`}>
          {reconnectError
            ? <><span>✗</span> Sin respuesta — verifica que el nodo esté activo</>
            : <><span>⟳</span> Esperando heartbeat del nodo…</>}
        </div>
      )}

      {confirmDelete ? (
        <div className="node-card-actions node-card-actions-confirm">
          <span className="node-confirm-text">¿Eliminar <strong>{node.host}</strong>?</span>
          <div className="node-confirm-btns">
            <button className="node-action-btn" style={{ flex: 1 }} onClick={() => setConfirmDelete(false)} disabled={busy}>Cancelar</button>
            <button className="node-action-btn node-action-danger" style={{ flex: 1 }} onClick={handleDelete} disabled={busy}>Confirmar</button>
          </div>
        </div>
      ) : (
        <div className="node-card-actions">
          {/* Primary actions — text label */}
          {!isOff && isStale && !reconnectPending && (
            <button className="node-action-btn node-action-primary" onClick={handleReconnect} disabled={busy}>
              <Wifi size={11} />
              {reconnecting ? 'Enviando…' : 'Reconectar'}
            </button>
          )}
          {!isOff && isReady && node.agents.length > 0 && (
            <button className="node-action-btn" onClick={() => setShowRunModal(true)} disabled={busy}>
              <Play size={11} />Run
            </button>
          )}

          {/* Spacer pushes icon actions to the right */}
          <div style={{ flex: 1 }} />

          {/* Secondary icon-only actions */}
          {!isOff && (
            <button className="node-action-btn node-action-icon" title="Editar nodo" onClick={() => setShowEditModal(true)} disabled={busy}>
              <Pencil size={13} />
            </button>
          )}
          {isReady && (
            <button className="node-action-btn node-action-icon node-action-danger" title="Desinstalar koupper del nodo" onClick={handleUninstall} disabled={busy}>
              <Trash2 size={13} />
            </button>
          )}
          <button className="node-action-btn node-action-icon" title="Eliminar del registro" onClick={() => setConfirmDelete(true)} disabled={busy}>
            <X size={13} />
          </button>
        </div>
      )}

      {showRunModal  && <RunScriptModal node={node} onClose={() => setShowRunModal(false)} />}
      {showEditModal && <EditNodeModal  node={node} onClose={() => setShowEditModal(false)} onSaved={refreshNodes} />}
    </div>
  )
}

function EditNodeModal({ node, onClose, onSaved }: {
  node: NodeInfo; onClose: () => void; onSaved: () => void
}) {
  const [form, setForm] = useState({
    host:          node.host ?? '',
    role:          node.role ?? 'monitor',
    workspacePath: node.workspacePath ?? '',
    sshUser:       node.sshUser ?? '',
    sshPassword:   '',
    sshKeyPath:    node.sshKeyPath ?? '',
    llmUrl:        node.llmUrl ?? '',
    llmModel:      node.llmModel ?? '',
    centralUrl:    (node as any).centralUrl ?? '',
    port:          '22',
    force:         false,
  })
  const [serverUrl,     setServerUrl]     = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(d => { if (d.serverUrl) setServerUrl(d.serverUrl) }).catch(() => {})
  }, [])
  const [saving,        setSaving]        = useState(false)
  const [reprovisioning,setReprovisioning]= useState(false)
  const [status,        setStatus]        = useState<'idle'|'saved'|'reprovisioned'|'err'>('idle')
  const [statusMsg,     setStatusMsg]     = useState('')
  const [llmModels,     setLlmModels]     = useState<string[]>([])
  const [llmUrlStatus,  setLlmUrlStatus]  = useState<'idle'|'loading'|'ok'|'err'>('idle')
  const [llmUrlMsg,     setLlmUrlMsg]     = useState('')

  const llmRequired     = form.role === 'worker'
  const workspaceRequired = form.role !== 'monitor'

  function set(k: keyof typeof form, v: string | boolean) { setForm(f => ({ ...f, [k]: v })) }

  function validateUrl(url: string): string | null {
    if (!url) return null
    try { const u = new URL(url); return ['http:','https:'].includes(u.protocol) ? null : 'Debe ser http:// o https://' }
    catch { return 'URL inválida' }
  }

  async function fetchModels(url: string) {
    if (!url || validateUrl(url)) return
    setLlmUrlStatus('loading'); setLlmModels([])
    try {
      const d = await fetch('/api/llm-models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }).then(r => r.json())
      if (d.ok && d.models?.length) { setLlmModels(d.models); setLlmUrlStatus('ok'); setLlmUrlMsg(`${d.models.length} modelos`) }
      else { setLlmUrlStatus('err'); setLlmUrlMsg(d.error ?? 'Sin modelos') }
    } catch (e: any) { setLlmUrlStatus('err'); setLlmUrlMsg(e.message) }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const body: Record<string, string | boolean> = { host: node.host, role: form.role }
    if (form.host.trim() && form.host.trim() !== node.host) body.newHost = form.host.trim()
    const fields = ['workspacePath','sshUser','sshPassword','sshKeyPath','llmUrl','llmModel'] as const
    fields.forEach(k => { if (form[k].trim()) body[k] = form[k].trim() })
    const res = await fetch('/api/nodes/update', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) }).catch(() => null)
    setSaving(false)
    if (!res?.ok) { setStatus('err'); setStatusMsg('Error guardando'); return }
    onSaved(); setStatus('saved'); setTimeout(onClose, 800)
  }

  async function handleReprovision() {
    if (!form.sshPassword.trim() && !form.sshKeyPath.trim()) {
      setStatus('err'); setStatusMsg('Ingresa contraseña o llave SSH para reprovisionar'); return
    }
    setReprovisioning(true); setStatus('idle'); setStatusMsg('Conectando…')
    // Save metadata
    const body: Record<string, string | boolean> = { host: node.host, role: form.role }
    if (form.host.trim() && form.host.trim() !== node.host) body.newHost = form.host.trim()
    const fields = ['workspacePath','sshUser','sshPassword','sshKeyPath','llmUrl','llmModel'] as const
    fields.forEach(k => { if (form[k].trim()) body[k] = form[k].trim() })
    await fetch('/api/nodes/update', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) }).catch(() => null)
    // Enqueue provisioning job
    const host = form.host.trim() || node.host
    const enqueue = await fetch('/api/run-agent', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({
        name: 'NodeProvisionerAgent', queue: 'default',
        input: JSON.stringify({
          action: 'install', host,
          user:     form.sshUser || node.sshUser,
          password: form.sshPassword  || undefined,
          keyPath:  form.sshKeyPath   || undefined,
          port:     parseInt(form.port, 10) || 22,
          role:     form.role,
          workspacePath: form.workspacePath,
          llmUrl:        form.llmUrl,
          llmModel:      form.llmModel,
          centralUrl:    form.centralUrl,
          ...(form.force ? { force: true } : {}),
        }),
      }),
    }).then(r => r.json()).catch(() => null)
    setReprovisioning(false)
    if (!enqueue?.ok) { setStatus('err'); setStatusMsg(enqueue?.error ?? 'Error al encolar'); return }
    onSaved()
    onClose()
  }

  return createPortal(
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-box">
        <div className="modal-header">
          <span className="modal-title">Editar nodo — <code style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--accent)' }}>{node.host}</code></span>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <form onSubmit={handleSave}>
          <div className="modal-body">

            {/* Rol */}
            <div className="modal-field">
              <label className="modal-label">Rol</label>
              <div style={{ display: 'flex', gap: 6 }}>
                {ROLES.map(r => (
                  <button key={r.value} type="button" className={`run-modal-tab ${form.role === r.value ? 'active' : ''}`}
                    onClick={() => set('role', r.value)} title={r.desc}>{r.label}</button>
                ))}
              </div>
              <span style={{ fontSize: 10, color: 'var(--muted)', marginTop: 4, display: 'block' }}>
                {ROLES.find(r => r.value === form.role)?.desc}
              </span>
            </div>

            {/* Host + Puerto */}
            <div className="modal-row">
              <div className="modal-field" style={{ flex: 3 }}>
                <label className="modal-label">IP / Host <span style={{ color: '#f87171' }}>*</span></label>
                <input className="modal-input" value={form.host} onChange={e => set('host', e.target.value)} placeholder="192.168.1.20" />
              </div>
              <div className="modal-field" style={{ flex: 1 }}>
                <label className="modal-label">Puerto</label>
                <input className="modal-input" value={form.port} onChange={e => set('port', e.target.value)} placeholder="22" />
              </div>
            </div>

            {/* SSH */}
            <div style={{ padding: '8px 10px', background: 'rgba(251,191,36,0.07)', border: '1px solid rgba(251,191,36,0.25)', borderRadius: 6, fontSize: 11, color: '#fbbf24', marginBottom: 8 }}>
              ⚠ La contraseña no se almacena. Ingrésala cada vez que quieras reprovisionar.
            </div>
            <div className="modal-row">
              <div className="modal-field">
                <label className="modal-label">Usuario SSH <span style={{ color: '#f87171' }}>*</span></label>
                <input className="modal-input" value={form.sshUser} onChange={e => set('sshUser', e.target.value)} placeholder="pi" />
              </div>
              <div className="modal-field">
                <label className="modal-label">Contraseña SSH <span style={{ color: '#fbbf24' }}>← requerida para reprovisionar</span></label>
                <input className="modal-input" type="password" value={form.sshPassword}
                  onChange={e => set('sshPassword', e.target.value)} placeholder="••••••••" autoComplete="new-password"
                  style={!form.sshPassword.trim() && !form.sshKeyPath.trim() ? { borderColor: 'rgba(251,191,36,0.4)' } : undefined} />
              </div>
            </div>
            <div className="modal-field">
              <label className="modal-label">Llave SSH <span style={{ color: 'var(--muted)', fontWeight: 400 }}>(alternativa al password)</span></label>
              <input className="modal-input" value={form.sshKeyPath} onChange={e => set('sshKeyPath', e.target.value)} placeholder="~/.ssh/id_rsa" />
            </div>

            {/* Workspace */}
            <div className="modal-field">
              <label className="modal-label">
                Workspace{workspaceRequired && <span style={{ color: '#f87171' }}> *</span>}
              </label>
              <input className="modal-input" value={form.workspacePath} onChange={e => set('workspacePath', e.target.value)}
                placeholder="/home/pi/files" />
            </div>

            {/* LLM URL */}
            <div className="modal-field">
              <label className="modal-label">LAN LLM URL{llmRequired && <span style={{ color: '#f87171' }}> *</span>}</label>
              <input className="modal-input" value={form.llmUrl}
                onChange={e => { set('llmUrl', e.target.value); setLlmModels([]); setLlmUrlStatus('idle') }}
                onBlur={e => { if (e.target.value && !validateUrl(e.target.value)) fetchModels(e.target.value) }}
                placeholder="http://192.168.1.14:1234"
                style={llmUrlStatus === 'ok' ? { borderColor: '#4ade80' } : llmUrlStatus === 'err' ? { borderColor: '#f87171' } : undefined} />
              {llmUrlStatus === 'loading' && <span style={{ fontSize: 10, color: 'var(--muted)', marginTop: 4, display: 'block' }}>⟳ Conectando…</span>}
              {llmUrlStatus === 'ok'      && <span style={{ fontSize: 10, color: '#4ade80', marginTop: 4, display: 'block' }}>✓ {llmUrlMsg}</span>}
              {llmUrlStatus === 'err'     && <span style={{ fontSize: 10, color: '#f87171', marginTop: 4, display: 'block' }}>✗ {llmUrlMsg}</span>}
            </div>

            {/* LLM Model */}
            <div className="modal-field">
              <label className="modal-label">Modelo LLM{llmRequired && <span style={{ color: '#f87171' }}> *</span>}</label>
              {llmModels.length > 0
                ? <select className="modal-input" value={form.llmModel} onChange={e => set('llmModel', e.target.value)}>
                    <option value="">— selecciona —</option>
                    {llmModels.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                : <input className="modal-input" value={form.llmModel} onChange={e => set('llmModel', e.target.value)} placeholder="google/gemma-4-12b" />
              }
            </div>

            {/* Central URL */}
            <div className="modal-field">
              <label className="modal-label">CORTEX Central URL</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="modal-input" value={form.centralUrl} onChange={e => set('centralUrl', e.target.value)}
                  placeholder="http://192.168.1.19:18083" style={{ flex: 1 }} />
                <button type="button" onClick={() => set('centralUrl', serverUrl ?? window.location.origin)}
                  style={{ padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted)', fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap' }}
                  title={serverUrl ?? window.location.origin}>
                  Usar esta
                </button>
              </div>
            </div>

            {/* Force */}
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, cursor: 'pointer', userSelect: 'none' }}>
              <input type="checkbox" checked={form.force} onChange={e => set('force', e.target.checked)}
                style={{ accentColor: 'var(--accent)', width: 14, height: 14 }} />
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                Forzar reinstalación <span style={{ color: '#f87171' }}>(sobreescribe JARs y agentes aunque ya estén instalados)</span>
              </span>
            </label>

            {reprovisioning && (
              <div style={{ marginTop: 8, padding: '8px 10px', background: 'rgba(0,242,254,0.05)', border: '1px solid rgba(0,242,254,0.15)', borderRadius: 6, fontSize: 11, color: 'var(--accent)', fontFamily: 'var(--mono)' }}>
                ⟳ {statusMsg}
              </div>
            )}
            {status === 'err'           && <span style={{ fontSize: 11, color: '#f87171', marginTop: 6, display: 'block' }}>✗ {statusMsg}</span>}
            {status === 'reprovisioned' && (
              <div style={{ marginTop: 8, padding: '8px 10px', background: 'rgba(74,222,128,0.07)', border: '1px solid rgba(74,222,128,0.25)', borderRadius: 6, fontSize: 11, color: '#4ade80', fontFamily: 'var(--mono)' }}>
                ✓ {statusMsg}
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="modal-cancel" onClick={onClose}>Cancelar</button>
            <button type="button" className="modal-submit" style={{ marginRight: 6 }}
              disabled={saving || reprovisioning || (!form.sshPassword.trim() && !form.sshKeyPath.trim())}
              title={(!form.sshPassword.trim() && !form.sshKeyPath.trim()) ? 'Ingresa contraseña o llave SSH para activar' : 'Aplica cambios en el nodo vía SSH'}
              onClick={handleReprovision}>
              {reprovisioning ? '⟳ Reproduciendo…' : 'Reprovisionar'}
            </button>
            <button type="submit" className="modal-submit" disabled={saving || reprovisioning}>
              {status === 'saved' ? '✓ Guardado' : saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  )
}

function PendingNodeCard({ host, jobId, onDismiss }: { host: string; jobId: string; onDismiss: () => void }) {
  const navigate = useNavigate()
  const { setSelectedJob, snapshot } = useApp()
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), 20_000)
    return () => clearTimeout(t)
  }, [])
  const job = snapshot?.jobs.find(j => j.id === jobId) ?? null
  const jobStatus = job?.status ?? null
  // If result isn't valid JSON with success:true, treat as failed
  const resultSuccess = job?.result
    ? (() => { try { const r = JSON.parse(job.result); return r?.success === true } catch { return false } })()
    : true
  // Also failed if job disappeared from snapshot after 20s (means it finished but node never appeared)
  const failed = jobStatus === 'FAILED' || jobStatus === 'DEAD' || (jobStatus === 'DONE' && !resultSuccess) || (timedOut && !job)
  const errorMsg = job?.result ? (() => { try { return JSON.parse(job.result)?.error ?? '' } catch { return job.result.slice(0, 120) } })() : (timedOut && !job ? 'Job no encontrado — puede haber fallado' : '')

  return (
    <div className="node-card"
      style={{ borderColor: failed ? 'rgba(255,0,122,0.5)' : 'rgba(0,242,254,0.35)' }}>
      <div className="node-card-header">
        <div className="node-card-icon" style={{ color: failed ? '#ff007a' : '#00f2fe' }}>
          {failed
            ? <WifiOff size={20} strokeWidth={1.8} />
            : <RefreshCw size={20} strokeWidth={1.8} className="spin" />
          }
        </div>
        <div className="node-card-info">
          <div className="node-card-host">{host}</div>
          <div style={{ fontSize: 11, color: failed ? '#ff007a' : '#00f2fe' }}>
            {failed ? (errorMsg || 'Provisioning failed') : 'Provisioning…'}
          </div>
        </div>
        <button
          onClick={onDismiss}
          title="Descartar"
          style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: '2px 4px',
            color: failed ? 'rgba(255,0,122,0.6)' : 'rgba(0,242,254,0.5)',
            fontSize: 16, lineHeight: 1, borderRadius: 4,
            transition: 'color 0.15s',
          }}
          onMouseEnter={e => (e.currentTarget.style.color = failed ? '#ff007a' : '#00f2fe')}
          onMouseLeave={e => (e.currentTarget.style.color = failed ? 'rgba(255,0,122,0.6)' : 'rgba(0,242,254,0.5)')}
        >✕</button>
      </div>
      <div className="node-card-divider" />
      <div className="node-card-actions">
        <button className="node-action-btn node-action-primary"
          onClick={() => {
            setSelectedJob({ queue: 'default', id: jobId })
            navigate('/jobs')
          }}>
          Ver job →
        </button>
      </div>
    </div>
  )
}

export function NodesPage() {
  const { nodes, pendingProvisions, addPendingProvision, removePendingProvision, snapshot } = useApp()
  const online  = nodes.filter(n => n.status === 'ready').length
  const offline = nodes.filter(n => n.status === 'uninstalled').length
  const [provisionOpen, setProvisionOpen] = useState(false)

  // Remove pending card only when the node re-registered AFTER the reprovision started
  useEffect(() => {
    pendingProvisions.forEach(p => {
      const node = nodes.find(n => n.host === p.host)
      if (!node) return
      const registeredAt = node.registeredAt ? new Date(node.registeredAt).getTime() : 0
      if (registeredAt > p.addedAt) removePendingProvision(p.jobId)
    })
  }, [nodes, snapshot])

  function handleProvisioned(host: string, jobId: string) {
    addPendingProvision({ host, jobId, addedAt: Date.now() })
    setProvisionOpen(false)
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">Edge Nodes</h1>
        <div className="page-header-actions">
          <div className="nodes-summary">
            <span className="nodes-online-badge"><span className="dot-green" /> {online} online</span>
            {offline > 0 && <span className="nodes-offline-badge"><span className="dot-gray" /> {offline} offline</span>}
          </div>
        </div>
      </div>
      <p className="page-desc">Remote machines provisioned with koupper — each node runs its own daemon and can execute scripts via SSH.</p>

      {provisionOpen && <ProvisionModal onClose={() => setProvisionOpen(false)} onProvisioned={handleProvisioned} />}

      {nodes.length === 0 && pendingProvisions.length === 0 ? (
        <div className="nodes-empty-page">
          <Server size={48} strokeWidth={1} style={{ color: '#2a3a55' }} />
          <div className="empty-state-title">No edge nodes registered</div>
          <div className="empty-state-sub">
            Use <code>NodeProvisionerAgent</code> or ask CORTEX to provision a node.
          </div>
          <button className="modal-submit" style={{ marginTop: 16 }} onClick={() => setProvisionOpen(true)}>
            + Provision first node
          </button>
        </div>
      ) : (
        <>
          <div className="nodes-grid">
            {nodes.map(node => (
              <NodeCard key={node.host} node={node} onProvision={() => setProvisionOpen(true)} />
            ))}
            {pendingProvisions
              .map(p => <PendingNodeCard key={p.jobId} host={p.host} jobId={p.jobId} onDismiss={() => removePendingProvision(p.jobId)} />)
            }

            {/* Add node card */}
            <div className="node-card node-card-add" onClick={() => setProvisionOpen(true)}
              style={{ cursor: 'pointer' }}>
              <Plus size={28} strokeWidth={1} style={{ color: '#2a3a55' }} />
              <span>Provision new node</span>
              <span className="node-add-sub">via NodeProvisionerAgent</span>
            </div>
          </div>

          {/* Architecture explanation */}
          <div className="nodes-arch-section">
            <div className="nodes-arch-title">How edge nodes work</div>
            <div className="nodes-arch-body">
              <div className="nodes-arch-item">
                <span className="nodes-arch-icon">⬡</span>
                <div>
                  <strong>Provisioning</strong> — Asks CORTEX to run <code>NodeProvisionerAgent</code> with the target IP. The agent connects via SSH, uploads koupper (~300MB) and starts the daemon on port 9998. Once up, the node calls back to CORTEX and appears here as <em>online</em>.
                </div>
              </div>
              <div className="nodes-arch-item">
                <span className="nodes-arch-icon">⚡</span>
                <div>
                  <strong>Remote execution</strong> — Any agent on this machine can dispatch work to a node using the SSH provider: <code>ssh.exec("koupper run FileIndexerAgent.kts")</code>. The script compiles and runs on the node's own JVM — the node doesn't need internet access, just a reachable IP.
                </div>
              </div>
              <div className="nodes-arch-item">
                <span className="nodes-arch-icon">◈</span>
                <div>
                  <strong>Heartbeat</strong> — Each node daemon periodically POSTs to <code>CORTEX_CENTRAL_URL/api/nodes/register</code>. If CORTEX stops seeing heartbeats for more than 10 min the node turns <em>stale</em>. Hit <strong>Reconnect</strong> to restart the daemon over SSH.
                </div>
              </div>
              <div className="nodes-arch-item">
                <span className="nodes-arch-icon">◉</span>
                <div>
                  <strong>Use cases</strong> — Run a <code>FileIndexerAgent</code> on a NAS without moving files. Fan out a batch job across several machines in parallel. Keep a heavy model (Qwen3 35B) running on a LAN server and route inference there automatically via LAN priority.
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
