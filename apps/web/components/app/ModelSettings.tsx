'use client'

/** Provider, API key and models. Keys go to the API once and never come back. */

import { useId, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, ExternalLink, Loader2, Trash2 } from 'lucide-react'
import { api, type LLMModels, type LLMProbe, type LLMProvider, type LLMProviderId, type LLMRole, type LLMSettings } from '@/lib/api'
import { keys, useLLMSettings, useSaveLLMSettings } from '@/lib/hooks/useProject'
import { cn } from '@/lib/utils'
import { providerReady } from './ModelPicker'

const ROLES: { id: LLMRole; label: string; hint: string }[] = [
  { id: 'design', label: 'Design', hint: 'Sizes the aircraft' },
  { id: 'code', label: 'Mission', hint: 'Plans the flight' },
  { id: 'eval', label: 'Analysis', hint: 'Reads the results; a smaller model is enough' },
]
const field = 'focus-ring h-9 w-full rounded-lg border border-white/10 bg-black/25 px-3 text-[13px] text-white placeholder:text-white/30 disabled:opacity-50'
const quiet = 'focus-ring inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs text-white/80 hover:bg-white/[.07] disabled:opacity-40'
/** fetchAPI prefixes "[422] ", which means nothing here. */
const plain = (error: Error) => error.message.replace(/^\[\d+\]\s*/, '')

function ProviderForm({ provider, settings }: { provider: LLMProvider; settings: LLMSettings }) {
  const id = useId()
  const qc = useQueryClient()
  const [key, setKey] = useState('')
  const [baseUrl, setBaseUrl] = useState(settings.custom_base_url)
  const [models, setModels] = useState<LLMModels>(provider.models)
  const save = useSaveLLMSettings()
  const isCustom = provider.id === 'custom'
  const active = settings.active_provider === provider.id && settings.source === 'user'

  const probe = (): LLMProbe => ({
    provider: provider.id,
    ...(key.trim() && { api_key: key.trim() }),
    ...(isCustom && baseUrl.trim() && { base_url: baseUrl.trim() }),
    ...(models.design?.trim() && { model: models.design.trim() }),
  })
  const list = useMutation({ mutationFn: () => api.listLLMModels(probe()) })
  const test = useMutation({ mutationFn: () => api.testLLM(probe()) })
  const remove = useMutation({
    mutationFn: () => api.deleteLLMKey(provider.id),
    onSuccess: (next) => qc.setQueryData(keys.llm(), next),
  })
  const hasKey = provider.key_source !== 'none' || Boolean(key.trim())
  const reachable = isCustom ? Boolean(baseUrl.trim()) : hasKey || !provider.needs_key

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate({
      provider: provider.id,
      models: Object.fromEntries(ROLES.map(({ id: role }) => [role, models[role]?.trim() ?? ''])) as LLMModels,
      ...(key.trim() && { api_key: key.trim() }),
      ...(isCustom && { base_url: baseUrl.trim() }),
    }, { onSuccess: () => setKey('') })
  }
  const error = save.error ?? list.error ?? remove.error ?? test.error
  const outcome = error ? { ok: false, text: plain(error) }
    : test.data ? { ok: test.data.ok, text: test.data.ok ? `${test.data.model} answered` : test.data.message }
      : save.isSuccess ? { ok: true, text: `Saved. The next run uses ${provider.label}.` } : null

  return (
    <form onSubmit={submit} className="min-w-0 space-y-4">
      {isCustom && (
        <div>
          <label htmlFor={`${id}-url`} className="mb-1.5 block text-xs text-white/70">Server address</label>
          <input id={`${id}-url`} className={field} type="url" value={baseUrl} disabled={!settings.custom_url_allowed}
            onChange={(e) => setBaseUrl(e.target.value)} placeholder="http://localhost:1234/v1" spellCheck={false} />
          <p className="mt-1.5 text-2xs text-white/40">
            {settings.custom_url_allowed ? 'Any server with an OpenAI-compatible API, such as vLLM or LM Studio.' : 'On this deployment the address is set by the operator.'}
          </p>
        </div>
      )}
      {(provider.needs_key || isCustom) && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <label htmlFor={`${id}-key`} className="text-white/70">API key{isCustom && ' (if the server asks for one)'}</label>
            {provider.keys_url && (
              <a href={provider.keys_url} target="_blank" rel="noreferrer noopener" className="focus-ring inline-flex items-center gap-1 rounded text-link hover:underline">Get a key<ExternalLink size={11} /></a>
            )}
          </div>
          <div className="flex gap-1">
            <input id={`${id}-key`} className={field} type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true"
              placeholder={provider.key_source === 'own' ? `Saved, ending in ${provider.key_last4 ?? '····'}` : provider.key_source === 'server' ? 'Set on the server' : 'Paste your key'} />
            {provider.key_source === 'own' && (
              <button type="button" className={cn(quiet, 'px-2.5')} aria-label="Remove saved key" title="Remove saved key" disabled={remove.isPending} onClick={() => remove.mutate()}>
                {remove.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              </button>
            )}
          </div>
          <p className="mt-1.5 text-2xs text-white/40">Stored encrypted on the API server and never shown again.</p>
        </div>
      )}
      <fieldset className="space-y-2.5">
        <legend className="mb-1.5 flex w-full items-center justify-between text-xs text-white/70">Models
          <button type="button" disabled={!reachable || list.isPending} onClick={() => list.mutate()} className="focus-ring rounded text-link hover:underline disabled:opacity-40">
            {list.isPending ? 'Loading…' : list.data ? `${list.data.models.length} available` : 'Show available'}
          </button>
        </legend>
        {ROLES.map((role) => (
          <label key={role.id} className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-2 text-xs text-white/70">
            <span title={role.hint}>{role.label}</span>
            <input className={cn(field, 'font-mono text-xs')} list={`${id}-models`} value={models[role.id] ?? ''} spellCheck={false}
              onChange={(e) => setModels({ ...models, [role.id]: e.target.value })} placeholder={provider.default_models[role.id] ?? 'Model name'} />
          </label>
        ))}
        <datalist id={`${id}-models`}>{list.data?.models.map((model) => <option key={model} value={model} />)}</datalist>
      </fieldset>
      {!provider.local && (
        <p className="rounded-lg bg-white/[.04] px-3 py-2 text-2xs leading-4 text-white/55">
          Your mission text and the design data go to {isCustom ? 'this server' : provider.label}, and it may charge you for them. With Ollama they stay on the API server.
        </p>
      )}
      <p role="status" className={cn('flex min-h-5 items-start gap-1.5 text-xs leading-5', outcome?.ok ? 'text-success' : 'text-red-300')}>
        {outcome && <>{outcome.ok ? <Check size={14} className="mt-[3px] shrink-0" /> : <CircleAlert size={14} className="mt-[3px] shrink-0" />}<span className="min-w-0 break-words">{outcome.text}</span></>}
      </p>
      <div className="flex items-center justify-end gap-1.5">
        <button type="button" className={quiet} disabled={!reachable || test.isPending} onClick={() => { save.reset(); if (list.error) list.reset(); test.mutate() }}>
          {test.isPending && <Loader2 size={13} className="animate-spin" />}{test.isPending ? 'Testing…' : 'Test'}
        </button>
        <button type="submit" disabled={!reachable || save.isPending}
          className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-4 text-xs font-semibold text-black hover:bg-white/85 disabled:opacity-40">
          {save.isPending && <Loader2 size={13} className="animate-spin" />}{active ? 'Save' : `Use ${provider.label}`}
        </button>
      </div>
    </form>
  )
}

export function ModelSettings() {
  const { data: settings, isPending, error, refetch } = useLLMSettings()
  const reset = useSaveLLMSettings()
  const [picked, setPicked] = useState<LLMProviderId | null>(null)
  const [resets, setResets] = useState(0)
  if (isPending) return <p className="py-8 text-center text-muted-foreground">Loading…</p>
  if (!settings) {
    return (
      <div className="space-y-3 py-6 text-center text-muted-foreground">
        <p>{error ? plain(error) : 'The model settings could not be loaded.'}</p>
        <button type="button" className={quiet} onClick={() => void refetch()}>Try again</button>
      </div>
    )
  }
  const current = picked ?? settings.active_provider
  const provider = settings.providers.find((p) => p.id === current) ?? settings.providers[0]
  return (
    <div className="grid gap-5 sm:grid-cols-[168px_minmax(0,1fr)]">
      <div>
        <div role="radiogroup" aria-label="Provider" className="flex flex-wrap gap-1 sm:flex-col sm:flex-nowrap">
          {settings.providers.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === provider.id} onClick={() => setPicked(p.id)}
              className="focus-ring flex items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-white/70 hover:bg-white/[.05] aria-checked:bg-white/[.09] aria-checked:text-white">
              <span className="flex-1">{p.label}</span>
              {p.id === settings.active_provider ? <Check size={14} aria-label="In use" />
                : p.needs_key && providerReady(p, settings) ? <span className="h-1.5 w-1.5 rounded-full bg-success" role="img" aria-label="Key saved" /> : null}
            </button>
          ))}
        </div>
        {settings.source === 'user' && (
          <button type="button" className="focus-ring mt-3 rounded px-3 text-2xs text-white/45 hover:text-white/80" disabled={reset.isPending}
            onClick={() => reset.mutate({ provider: null }, { onSuccess: () => { setPicked(null); setResets(resets + 1) } })}>
            Back to the server’s default
          </button>
        )}
      </div>
      {/* Remounted per provider, so a key typed for one never lands in another. */}
      <ProviderForm key={`${provider.id}${resets}`} provider={provider} settings={settings} />
    </div>
  )
}
