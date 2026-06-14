import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, ChevronLeft, Check, Zap, Cloud, MessageCircle, RefreshCw } from 'lucide-react'

type Step = 'welcome' | 'primary' | 'cloud' | 'telegram' | 'restarting' | 'done'

interface LLMProvider {
  name: string
  url: string
  model: string
  apiKey: string
  enabled: boolean
  priority: number
  role: string
  ctx: number
  noTools: boolean
}

const PRESETS = [
  { label: 'LM Studio (LAN)',  url: 'http://192.168.1.X:1234/v1', model: 'google/gemma-4-12b', apiKey: 'lm-studio' },
  { label: 'Ollama (local)',   url: 'http://localhost:11434/v1',   model: 'gemma3:12b',          apiKey: 'ollama'    },
  { label: 'OpenAI',           url: 'https://api.openai.com/v1',   model: 'gpt-4o',              apiKey: ''          },
  { label: 'Custom',           url: '',                            model: '',                    apiKey: ''          },
]

function StepDots({ current }: { current: number }) {
  const steps = ['primary', 'cloud', 'telegram']
  return (
    <div className="setup-dots">
      {steps.map((_, i) => (
        <span key={i} className={`setup-dot ${i < current ? 'done' : i === current ? 'active' : ''}`} />
      ))}
    </div>
  )
}

export function SetupPage() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>('welcome')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [alreadyConfigured, setAlreadyConfigured] = useState<boolean | null>(null)
  const [currentProviders, setCurrentProviders] = useState<any[]>([])
  const [hasTelegram, setHasTelegram] = useState(false)

  useEffect(() => {
    fetch('/api/setup/status')
      .then(r => r.json())
      .then((s: any) => {
        setAlreadyConfigured(!!s.complete)
        setHasTelegram(!!s.hasTelegram)
      })
      .catch(() => setAlreadyConfigured(false))
    fetch('/api/providers')
      .then(r => r.json())
      .then((d: any) => {
        const providers: LLMProvider[] = d.providers ?? []
        setCurrentProviders(providers)

        // Pre-populate form from existing config
        const nonGroq = providers.filter(p => p.name !== 'GROQ')
        if (nonGroq.length > 0) {
          const p = nonGroq[0]
          setPrimary({ ...p })
          // Detect matching preset
          const idx = p.url?.includes('localhost:11434') ? 1
            : p.name === 'OPENAI' || p.url?.includes('openai.com') ? 2
            : p.url ? 0
            : 3
          setPresetIdx(idx)
        }
        const groq = providers.find(p => p.name === 'GROQ')
        if (groq) {
          setGroqEnabled(!!groq.enabled)
          setGroqKey(groq.apiKey ?? '')
        }
      })
      .catch(() => {})
  }, [])

  const [primary, setPrimary] = useState<LLMProvider>({
    name: 'LAN', url: '', model: '', apiKey: 'lm-studio',
    enabled: true, priority: 1, role: 'general', ctx: 131072, noTools: false,
  })
  const [presetIdx, setPresetIdx] = useState(0)

  const [groqKey, setGroqKey] = useState('')
  const [groqEnabled, setGroqEnabled] = useState(false)

  const [telegramToken, setTelegramToken] = useState('')
  const [telegramChatId, setTelegramChatId] = useState('')
  const [telegramSkip, setTelegramSkip] = useState(true)

  function applyPreset(idx: number) {
    const p = PRESETS[idx]
    setPresetIdx(idx)
    setPrimary(prev => ({
      ...prev,
      name: p.label === 'LM Studio (LAN)' ? 'LAN'
          : p.label === 'Ollama (local)'   ? 'GEMMA'
          : p.label === 'OpenAI'           ? 'OPENAI'
          : 'CUSTOM',
      url:    p.url,
      model:  p.model,
      apiKey: p.apiKey,
      noTools: p.label === 'Ollama (local)',
    }))
  }

  async function saveAndFinish() {
    setSaving(true)
    setError('')
    try {
      const providers: LLMProvider[] = [primary]
      if (groqEnabled && groqKey) {
        providers.push({
          name: 'GROQ', url: 'https://api.groq.com/openai/v1',
          model: 'llama-3.3-70b-versatile', apiKey: groqKey,
          enabled: true, priority: 2, role: 'fast', ctx: 131072, noTools: false,
        })
      }

      const provRes = await fetch('/api/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providers }),
      })
      if (!provRes.ok) throw new Error('Failed to save providers')

      if (!telegramSkip && telegramToken.trim()) {
        await fetch('/api/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: telegramToken.trim(), chatId: telegramChatId.trim() }),
        })
      }

      // Trigger full stack restart — backend responds before killing itself
      const restartRes = await fetch('/api/restart', { method: 'POST' })
      if (restartRes.ok) {
        setStep('restarting')
        pollUntilReady()
      } else {
        setStep('done')
      }
    } catch (e: any) {
      setError(e.message ?? 'Unknown error')
    } finally {
      setSaving(false)
    }
  }

  function pollUntilReady() {
    const deadline = Date.now() + 60_000
    const interval = setInterval(async () => {
      if (Date.now() > deadline) {
        clearInterval(interval)
        setStep('done')
        return
      }
      try {
        const res = await fetch('/api/setup/status')
        if (res.ok) {
          clearInterval(interval)
          navigate('/')
        }
      } catch {
        // server still restarting — keep polling
      }
    }, 2000)
  }

  if (alreadyConfigured === null) return null

  if (alreadyConfigured && step === 'welcome') {
    return (
      <div className="setup-page">
        <div className="setup-orb setup-orb-1" />
        <div className="setup-orb setup-orb-2" />
        <div className="setup-card setup-card-wide">
          <div className="setup-step setup-done">
            <div className="setup-done-ring">✓</div>
            <h2 className="setup-title">CORTEX configurado</h2>
            <p className="setup-subtitle">Configuración activa al momento del inicio.</p>

            <div className="setup-config-section">
              <div className="setup-config-heading">LLM Providers</div>
              {currentProviders.length === 0 && (
                <div className="setup-config-empty">No providers en .env — usando ~/.profile</div>
              )}
              {currentProviders.map((p: any, i: number) => (
                <div key={p.name} className={`setup-config-row ${p.enabled ? '' : 'disabled'}`}>
                  <span className="setup-config-pos">#{i + 1}</span>
                  <span className="setup-config-name">{p.name}</span>
                  <span className="setup-config-model">{p.model || '—'}</span>
                  <span className="setup-config-url">{p.url || '—'}</span>
                  <span className={`setup-config-badge ${p.enabled ? 'on' : 'off'}`}>
                    {p.enabled ? 'enabled' : 'disabled'}
                  </span>
                </div>
              ))}
            </div>

            <div className="setup-config-section">
              <div className="setup-config-heading">Notifications</div>
              <div className="setup-config-row">
                <span className="setup-config-pos" style={{ visibility: 'hidden' }}>#0</span>
                <span className="setup-config-name">Telegram</span>
                <span className="setup-config-model" />
                <span className="setup-config-url" />
                <span className={`setup-config-badge ${hasTelegram ? 'on' : 'off'}`}>
                  {hasTelegram ? 'configured' : 'not configured'}
                </span>
              </div>
            </div>

            <div className="setup-nav" style={{ marginTop: 24 }}>
              <button className="setup-btn-primary" onClick={() => navigate('/')}>
                Ir al Dashboard <ChevronRight size={16} />
              </button>
              <button className="setup-btn-ghost" onClick={() => { setAlreadyConfigured(false); setStep('primary') }}>
                Reconfigurar
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="setup-page">
      <div className="setup-orb setup-orb-1" />
      <div className="setup-orb setup-orb-2" />

      <div className="setup-card">

        {/* WELCOME */}
        {step === 'welcome' && (
          <div className="setup-step">
            <div className="setup-icon-ring">◈</div>
            <h1 className="setup-title">Welcome to CORTEX</h1>
            <p className="setup-subtitle">
              Let's configure your AI infrastructure.<br />
              Takes about 2 minutes.
            </p>
            <div className="setup-feature-list">
              <div className="setup-feature"><Zap size={14} /><span>Local + cloud LLM routing with automatic fallback</span></div>
              <div className="setup-feature"><Cloud size={14} /><span>Optional Groq cloud key for when local is unavailable</span></div>
              <div className="setup-feature"><MessageCircle size={14} /><span>Telegram notifications for agent results</span></div>
            </div>
            <button className="setup-btn-primary" onClick={() => setStep('primary')}>
              Get started <ChevronRight size={16} />
            </button>
            <button className="setup-skip" onClick={() => navigate('/')}>
              Skip — I'll configure manually
            </button>
          </div>
        )}

        {/* STEP 1 — Primary LLM */}
        {step === 'primary' && (
          <div className="setup-step">
            <StepDots current={0} />
            <h2 className="setup-step-title"><Zap size={18} /> Primary LLM</h2>
            <p className="setup-step-desc">The first model CORTEX will try for every request.</p>

            <div className="setup-presets">
              {PRESETS.map((p, i) => (
                <button
                  key={i}
                  className={`setup-preset-btn ${presetIdx === i ? 'active' : ''}`}
                  onClick={() => applyPreset(i)}
                >{p.label}</button>
              ))}
            </div>

            <div className="setup-fields">
              <div className="setup-field">
                <label>URL</label>
                <input className="setup-input" value={primary.url}
                  placeholder="http://192.168.1.8:1234/v1"
                  onChange={e => setPrimary(p => ({ ...p, url: e.target.value }))} />
              </div>
              <div className="setup-field">
                <label>Model</label>
                <input className="setup-input" value={primary.model}
                  placeholder="google/gemma-4-12b"
                  onChange={e => setPrimary(p => ({ ...p, model: e.target.value }))} />
              </div>
              <div className="setup-field">
                <label>API Key</label>
                <input className="setup-input" value={primary.apiKey}
                  placeholder="lm-studio / ollama / sk-..."
                  onChange={e => setPrimary(p => ({ ...p, apiKey: e.target.value }))} />
              </div>
              <label className="setup-checkbox">
                <input type="checkbox" checked={primary.noTools}
                  onChange={e => setPrimary(p => ({ ...p, noTools: e.target.checked }))} />
                This model doesn't support tool calling
              </label>
            </div>

            <div className="setup-nav">
              <button className="setup-btn-ghost" onClick={() => setStep('welcome')}><ChevronLeft size={14} /> Back</button>
              <button className="setup-btn-primary"
                disabled={!primary.url.trim() || !primary.model.trim()}
                onClick={() => setStep('cloud')}>
                Continue <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2 — Cloud fallback */}
        {step === 'cloud' && (
          <div className="setup-step">
            <StepDots current={1} />
            <h2 className="setup-step-title"><Cloud size={18} /> Cloud Fallback</h2>
            <p className="setup-step-desc">
              Optional. Used when local model is unavailable.<br />
              Groq provides a generous free tier.
            </p>

            <label className="setup-checkbox setup-checkbox-big">
              <input type="checkbox" checked={groqEnabled}
                onChange={e => setGroqEnabled(e.target.checked)} />
              Enable Groq as cloud fallback
            </label>

            {groqEnabled && (
              <div className="setup-fields">
                <div className="setup-field">
                  <label>Groq API Key</label>
                  <input className="setup-input" type="password" value={groqKey}
                    placeholder="gsk_..."
                    onChange={e => setGroqKey(e.target.value)} />
                  <span className="setup-hint">Get one free at console.groq.com</span>
                </div>
              </div>
            )}

            <div className="setup-nav">
              <button className="setup-btn-ghost" onClick={() => setStep('primary')}><ChevronLeft size={14} /> Back</button>
              <button className="setup-btn-primary" onClick={() => setStep('telegram')}>
                Continue <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3 — Telegram */}
        {step === 'telegram' && (
          <div className="setup-step">
            <StepDots current={2} />
            <h2 className="setup-step-title"><MessageCircle size={18} /> Telegram Notifications</h2>
            <p className="setup-step-desc">
              Optional. CORTEX sends you job results and alerts via Telegram.
            </p>

            {hasTelegram && telegramSkip && (
              <div className="setup-config-row" style={{ marginBottom: 12 }}>
                <span className="setup-config-badge on" style={{ marginLeft: 0 }}>configured</span>
                <span style={{ fontSize: 12, color: 'var(--muted)', marginLeft: 8 }}>Mantener configuración existente</span>
              </div>
            )}

            <label className="setup-checkbox setup-checkbox-big">
              <input type="checkbox" checked={!telegramSkip}
                onChange={e => setTelegramSkip(!e.target.checked)} />
              {hasTelegram ? 'Cambiar configuración de Telegram' : 'Configurar Telegram'}
            </label>

            {!telegramSkip && (
              <div className="setup-fields">
                <div className="setup-field">
                  <label>Bot Token</label>
                  <input className="setup-input" type="password" value={telegramToken}
                    placeholder="8843683350:AAEx..."
                    onChange={e => setTelegramToken(e.target.value)} />
                  <span className="setup-hint">Create a bot with @BotFather on Telegram</span>
                </div>
                <div className="setup-field">
                  <label>Your Chat ID</label>
                  <input className="setup-input" value={telegramChatId}
                    placeholder="5370651958"
                    onChange={e => setTelegramChatId(e.target.value)} />
                  <span className="setup-hint">Get it from @userinfobot</span>
                </div>
              </div>
            )}

            {error && <div className="setup-error">{error}</div>}

            <div className="setup-nav">
              <button className="setup-btn-ghost" onClick={() => setStep('cloud')}><ChevronLeft size={14} /> Back</button>
              <button className="setup-btn-primary" disabled={saving} onClick={saveAndFinish}>
                {saving
                  ? <><RefreshCw size={14} className="spin" /> Saving…</>
                  : <>Finish setup <Check size={16} /></>}
              </button>
            </div>
          </div>
        )}

        {/* RESTARTING */}
        {step === 'restarting' && (
          <div className="setup-step setup-done">
            <div className="setup-done-ring"><RefreshCw size={28} className="spin" /></div>
            <h2 className="setup-title">Restarting CORTEX…</h2>
            <p className="setup-subtitle">
              Applying your configuration. This takes about 10 seconds.
            </p>
          </div>
        )}

        {/* DONE — fallback if restart endpoint unavailable */}
        {step === 'done' && (
          <div className="setup-step setup-done">
            <div className="setup-done-ring">✓</div>
            <h2 className="setup-title">Configuration saved</h2>
            <p className="setup-subtitle">
              Run the start script to apply the new configuration.
            </p>
            <div className="setup-done-info">
              <code>~/develop/cortex/scripts/cortex-start.sh</code>
            </div>
            <button className="setup-btn-primary" onClick={() => navigate('/')}>
              Go to Dashboard <ChevronRight size={16} />
            </button>
          </div>
        )}

      </div>
    </div>
  )
}
