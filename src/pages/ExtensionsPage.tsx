import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Newspaper, Moon, Trash2, MessageCircle, Zap, AlertTriangle, Check, Loader, ArrowRight, ChevronDown } from 'lucide-react'

interface ExtensionConfig {
  time?: string
  RSS_FEEDS?: string
  SUMMARIZER_LANG?: string
  SUMMARIZER_MAX?: string
  NOTIFY_MAX_ARTICLES?: string
  CLEANUP_DAYS?: string
  [key: string]: string | undefined
}

interface Extension {
  id: string
  name: string
  description: string
  icon: string
  enabled: boolean
  config: ExtensionConfig
  agentsList: string[]
  requires: string[]
  missingRequirements: string[]
}

interface ExtensionsData {
  extensions: Extension[]
  hasTelegram: boolean
  hasLlm: boolean
}

const ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  newspaper: Newspaper,
  moon:      Moon,
  trash:     Trash2,
}

const LANG_OPTIONS = [
  { value: 'es', label: 'Español' },
  { value: 'en', label: 'English' },
]

function RequirementBadge({ req, met }: { req: string; met: boolean }) {
  const labels: Record<string, string> = { telegram: 'Telegram', llm: 'LLM' }
  return (
    <span className={`ext-req-badge ${met ? 'met' : 'missing'}`}>
      {met ? <Check size={10} /> : <AlertTriangle size={10} />}
      {labels[req] ?? req}
    </span>
  )
}

function AgentChip({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button className="ext-agent-chip" onClick={onClick} title={`Ver ${name} en Agents`}>
      {name}
    </button>
  )
}

function AgentPipeline({ agents, onAgentClick }: { agents: string[]; onAgentClick: (n: string) => void }) {
  if (agents.length === 0) return null
  return (
    <div className="ext-pipeline">
      <span className="ext-pipeline-label">Agentes</span>
      <div className="ext-pipeline-flow">
        {agents.map((a, i) => (
          <span key={a} className="ext-pipeline-step">
            <AgentChip name={a} onClick={() => onAgentClick(a)} />
            {i < agents.length - 1 && <ArrowRight size={11} className="ext-pipeline-arrow" />}
          </span>
        ))}
      </div>
    </div>
  )
}

function DigestConfig({ config, onChange }: { config: ExtensionConfig; onChange: (c: ExtensionConfig) => void }) {
  return (
    <div className="ext-config-fields">
      <div className="ext-config-row-2">
        <div className="ext-config-field">
          <label>Horario</label>
          <input
            type="time"
            className="ext-input"
            value={config.time ?? '08:00'}
            onChange={e => onChange({ ...config, time: e.target.value })}
          />
          <span className="ext-hint">Hora de ejecución diaria</span>
        </div>
        <div className="ext-config-field">
          <label>Artículos en el mensaje</label>
          <input
            type="number"
            className="ext-input"
            min={1} max={20}
            value={config.NOTIFY_MAX_ARTICLES ?? '5'}
            onChange={e => onChange({ ...config, NOTIFY_MAX_ARTICLES: e.target.value })}
          />
          <span className="ext-hint">Cuántos llegan a Telegram</span>
        </div>
      </div>
      <div className="ext-config-field">
        <label>Feeds RSS <span className="ext-required">*</span></label>
        <textarea
          className="ext-input ext-textarea"
          placeholder={'https://feeds.ejemplo.com/rss\nhttps://otra-fuente.com/feed'}
          value={config.RSS_FEEDS ?? ''}
          onChange={e => onChange({ ...config, RSS_FEEDS: e.target.value })}
          rows={3}
        />
        <span className="ext-hint">Una URL por línea o separadas por coma</span>
      </div>
      <div className="ext-config-field">
        <label>Idioma del resumen</label>
        <select
          className="ext-input ext-select"
          value={config.SUMMARIZER_LANG ?? 'es'}
          onChange={e => onChange({ ...config, SUMMARIZER_LANG: e.target.value })}
        >
          {LANG_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  )
}

function CleanerConfig({ config, onChange }: { config: ExtensionConfig; onChange: (c: ExtensionConfig) => void }) {
  return (
    <div className="ext-config-fields">
      <div className="ext-config-row-2">
        <div className="ext-config-field">
          <label>Horario</label>
          <input
            type="time"
            className="ext-input"
            value={config.time ?? '03:00'}
            onChange={e => onChange({ ...config, time: e.target.value })}
          />
          <span className="ext-hint">Recomendado: madrugada</span>
        </div>
        <div className="ext-config-field">
          <label>Días de retención</label>
          <input
            type="number"
            className="ext-input"
            min={1} max={90}
            value={config.CLEANUP_DAYS ?? '7'}
            onChange={e => onChange({ ...config, CLEANUP_DAYS: e.target.value })}
          />
          <span className="ext-hint">Borra artefactos más viejos que N días</span>
        </div>
      </div>
    </div>
  )
}

function ExtensionCard({
  ext,
  hasTelegram,
  hasLlm,
  onSave,
  onAgentClick,
}: {
  ext: Extension
  hasTelegram: boolean
  hasLlm: boolean
  onSave: (id: string, enabled: boolean, config: ExtensionConfig) => Promise<void>
  onAgentClick: (name: string) => void
}) {
  const [open, setOpen] = useState(() => {
    const v = localStorage.getItem(`ext-open-${ext.id}`)
    return v === null ? false : v === 'true'
  })

  function toggleOpen() {
    setOpen(prev => {
      const next = !prev
      localStorage.setItem(`ext-open-${ext.id}`, String(next))
      return next
    })
  }
  const [enabled, setEnabled] = useState(ext.enabled)
  const [config, setConfig]   = useState<ExtensionConfig>(ext.config)
  const [saving, setSaving]   = useState(false)
  const [saved, setSaved]     = useState(false)
  const [dirty, setDirty]     = useState(false)

  const Icon = ICONS[ext.icon] ?? Newspaper

  const metReqs = ext.requires.map(r => ({
    req: r,
    met: r === 'telegram' ? hasTelegram : r === 'llm' ? hasLlm : true,
  }))
  const canEnable = metReqs.every(r => r.met)

  function handleToggle() {
    setEnabled(v => !v)
    setDirty(true)
  }

  function handleConfigChange(c: ExtensionConfig) {
    setConfig(c)
    setDirty(true)
  }

  async function handleSave() {
    setSaving(true)
    setSaved(false)
    try {
      await onSave(ext.id, enabled, config)
      setDirty(false)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`ext-card ${enabled ? 'ext-card-on' : ''}`}>
      {/* Header — click to fold/unfold */}
      <div className="ext-card-header" onClick={toggleOpen}>
        <div className="ext-card-icon-wrap">
          <Icon size={20} strokeWidth={1.8} />
        </div>

        <div className="ext-card-info">
          <div className="ext-card-name">{ext.name}</div>
          <div className="ext-card-desc">{ext.description}</div>

          <AgentPipeline agents={ext.agentsList} onAgentClick={onAgentClick} />

          {ext.requires.length > 0 && (
            <div className="ext-req-badges">
              {metReqs.map(({ req, met }) => (
                <RequirementBadge key={req} req={req} met={met} />
              ))}
            </div>
          )}
        </div>

        <div className="ext-card-toggle-wrap" onClick={e => e.stopPropagation()}>
          <span className="ext-toggle-label">{enabled ? 'Activa' : 'Inactiva'}</span>
          <button
            className={`ext-toggle ${enabled ? 'ext-toggle-on' : ''}`}
            disabled={!canEnable && !enabled}
            title={!canEnable && !enabled ? 'Configura los requisitos primero en Setup' : undefined}
            onClick={handleToggle}
          >
            <span className="ext-toggle-knob" />
          </button>
        </div>

        <ChevronDown
          size={15}
          className={`ext-card-chevron ${open ? 'ext-card-chevron-open' : ''}`}
        />
      </div>

      {/* Config form */}
      <div className={`ext-card-body${open ? '' : ' ext-card-body-collapsed'}`} onClick={e => e.stopPropagation()}>
        {!canEnable && (
          <div className="ext-warning">
            <AlertTriangle size={14} />
            <span>
              Configura {metReqs.filter(r => !r.met).map(r => r.req === 'telegram' ? 'Telegram' : 'un LLM').join(' y ')} primero en <a href="/setup">Setup</a>.
            </span>
          </div>
        )}

        {(ext.id === 'morning-digest' || ext.id === 'evening-digest') && (
          <DigestConfig config={config} onChange={handleConfigChange} />
        )}
        {ext.id === 'nightly-cleanup' && (
          <CleanerConfig config={config} onChange={handleConfigChange} />
        )}

        <div className="ext-card-footer">
          <button
            className="ext-save-btn"
            disabled={saving || !dirty}
            onClick={handleSave}
          >
            {saving
              ? <><Loader size={13} className="spin" /> Guardando…</>
              : saved
              ? <><Check size={13} /> Guardado</>
              : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ExtensionsPage() {
  const navigate = useNavigate()
  const [data, setData]       = useState<ExtensionsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')

  const load = useCallback(() => {
    setLoading(true)
    fetch('/api/extensions')
      .then(r => r.json())
      .then((d: ExtensionsData) => { setData(d); setLoading(false) })
      .catch(e => { setError(e.message); setLoading(false) })
  }, [])

  useEffect(() => { load() }, [load])

  async function handleSave(id: string, enabled: boolean, config: ExtensionConfig) {
    const res = await fetch('/api/extensions/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, enabled, config }),
    })
    const d = await res.json()
    if (!d.ok) throw new Error(d.error ?? 'Error al guardar')
    load()
  }

  function handleAgentClick(name: string) {
    navigate(`/agents?open=${encodeURIComponent(name)}`)
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">Extensions</h1>
      </div>
      <p className="page-desc">
        Activa y configura las funciones automáticas de CORTEX. Los cambios de horario se aplican en el siguiente ciclo de HeartbeatAgent (máx. 60 seg).
      </p>

      {loading && (
        <div className="ext-loading">
          <Loader size={18} className="spin" /> Cargando extensiones…
        </div>
      )}

      {error && (
        <div className="ext-error">
          <AlertTriangle size={14} /> {error}
        </div>
      )}

      {data && !loading && (
        <>
          {(!data.hasTelegram || !data.hasLlm) && (
            <div className="ext-global-warning">
              <AlertTriangle size={15} />
              <div>
                <strong>Configuración incompleta.</strong>{' '}
                {!data.hasLlm && 'No hay ningún LLM configurado. '}
                {!data.hasTelegram && 'Telegram no está configurado. '}
                <a href="/setup">Ir a Setup →</a>
              </div>
            </div>
          )}

          <div className="ext-section">
            <div className="ext-section-label">
              <Newspaper size={13} /> Digest de noticias
            </div>
            {data.extensions.filter(e => e.id.includes('digest')).map(ext => (
              <ExtensionCard key={ext.id} ext={ext}
                hasTelegram={data.hasTelegram} hasLlm={data.hasLlm}
                onSave={handleSave} onAgentClick={handleAgentClick} />
            ))}
          </div>

          <div className="ext-section">
            <div className="ext-section-label">
              <Zap size={13} /> Mantenimiento
            </div>
            {data.extensions.filter(e => !e.id.includes('digest')).map(ext => (
              <ExtensionCard key={ext.id} ext={ext}
                hasTelegram={data.hasTelegram} hasLlm={data.hasLlm}
                onSave={handleSave} onAgentClick={handleAgentClick} />
            ))}
          </div>

          <div className="ext-footer-note">
            <MessageCircle size={12} />
            Los cambios de variables de entorno (feeds, idioma) requieren reiniciar CORTEX para aplicarse a jobs ya en cola.
          </div>
        </>
      )}
    </div>
  )
}
