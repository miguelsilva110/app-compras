import { useEffect, useState, type FormEvent } from 'react'
import { UnauthorizedError, api } from '../api'

type Provider = 'gemini' | 'anthropic' | 'openai'
type AiState = {
  available: boolean
  provider: Provider | null
  model: string | null
  hasKey: boolean
  defaults: Record<Provider, string>
}

const LABELS: Record<Provider, string> = { gemini: 'Gemini (Google)', anthropic: 'Claude (Anthropic)', openai: 'GPT (OpenAI)' }
const KEY_HELP: Record<Provider, string> = {
  gemini: 'Chave grátis em aistudio.google.com. No plano grátis, a Google pode usar os dados para treino.',
  anthropic: 'Chave da API em console.anthropic.com. A subscrição Claude Pro não serve, a API é faturada à parte.',
  openai: 'Chave da API em platform.openai.com. A subscrição ChatGPT Plus não serve, a API é faturada à parte.',
}

const MODEL_OPTIONS: Record<Provider, string[]> = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
  anthropic: ['claude-sonnet-4-5'],
  openai: ['gpt-4.1-mini'],
}
const CUSTOM = '__custom__'
const optionsFor = (provider: Provider, defaults: Record<Provider, string>) => Array.from(new Set([defaults[provider], ...MODEL_OPTIONS[provider]]))

export function AiSettings({ onSignedOut }: { onSignedOut: () => void }) {
  const [state, setState] = useState<AiState | null>(null)
  const [provider, setProvider] = useState<Provider>('gemini')
  const [model, setModel] = useState('')
  const [custom, setCustom] = useState(false)
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = () =>
    api
      .get<AiState>('/api/ai')
      .then((next) => {
        setState(next)
        const current = next.provider ?? 'gemini'
        if (next.provider) setProvider(next.provider)
        const saved = next.model ?? next.defaults[current]
        setModel(saved)
        setCustom(!optionsFor(current, next.defaults).includes(saved))
      })
      .catch((e: unknown) => {
        if (e instanceof UnauthorizedError) onSignedOut()
      })

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await action()
      setApiKey('')
      setMessage(done)
      await load()
    } catch (e) {
      if (e instanceof UnauthorizedError) onSignedOut()
      else setError(e instanceof Error ? e.message : 'Ocorreu um erro. Tente novamente.')
    } finally {
      setBusy(false)
    }
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    const body: Record<string, string> = { provider, model: model.trim() }
    if (apiKey.trim()) body.apiKey = apiKey.trim()
    void run(() => api.send('PUT', '/api/ai', body), 'IA guardada')
  }

  if (!state) return null

  return (
    <>
      <h2>IA (opcional)</h2>
      {!state.available ? (
        <p className="muted">A IA não está ativa neste servidor. Falta definir AI_KEY_SECRET (ver README).</p>
      ) : (
        <form className="form" onSubmit={save}>
          <p className="muted">
            Lê fotos de rótulos e etiquetas para preencher ofertas. A chave fica cifrada no servidor e a foto é enviada ao fornecedor que escolher.
          </p>
          <div className="field">
            <label htmlFor="ai-provider">Fornecedor</label>
            <select
              id="ai-provider"
              value={provider}
              onChange={(event) => {
                const next = event.target.value as Provider
                setProvider(next)
                setModel(state.defaults[next])
                setCustom(false)
              }}
            >
              {(Object.keys(LABELS) as Provider[]).map((key) => (
                <option key={key} value={key}>
                  {LABELS[key]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ai-model">Modelo</label>
            <select
              id="ai-model"
              value={custom ? CUSTOM : model}
              onChange={(event) => {
                if (event.target.value === CUSTOM) {
                  setCustom(true)
                  setModel('')
                } else {
                  setCustom(false)
                  setModel(event.target.value)
                }
              }}
            >
              {optionsFor(provider, state.defaults).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              <option value={CUSTOM}>Outro…</option>
            </select>
            {custom && (
              <input
                aria-label="Nome do modelo"
                value={model}
                maxLength={80}
                placeholder={state.defaults[provider]}
                autoComplete="off"
                onChange={(event) => setModel(event.target.value)}
              />
            )}
          </div>
          <div className="field">
            <label htmlFor="ai-key">Chave da API</label>
            <input
              id="ai-key"
              type="password"
              value={apiKey}
              autoComplete="off"
              placeholder={state.hasKey ? 'Guardada (deixe vazio para manter)' : 'Cole a chave'}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <p className="muted hint">{KEY_HELP[provider]}</p>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="success" role="status">
              {message}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button primary" disabled={busy || (!state.hasKey && !apiKey.trim())}>
              Guardar
            </button>
            {state.hasKey && (
              <button type="button" className="button" disabled={busy} onClick={() => void run(() => api.send('DELETE', '/api/ai'), 'IA desligada')}>
                Remover chave
              </button>
            )}
          </div>
        </form>
      )}
    </>
  )
}
