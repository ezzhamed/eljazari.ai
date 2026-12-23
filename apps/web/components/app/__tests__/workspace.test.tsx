/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type LLMProvider, type LLMSettings } from '@/lib/api'
import { useStageStatuses } from '@/lib/hooks/useStageStatuses'
import { useDroneStore } from '@/lib/stores/drone-store'
import { DEFAULT_TABS, useUIStore } from '@/lib/stores/ui-store'
import { ModelSettings } from '../ModelSettings'
import { providerReady, shortModel } from '../ModelPicker'
import { navItemFor } from '../nav'

const provider = (id: LLMProvider['id'], extra: Partial<LLMProvider> = {}): LLMProvider => ({
  id, label: id, local: false, needs_key: true, keys_url: '', key_source: 'none', key_last4: null,
  default_models: { design: 'd', code: 'c', eval: 'e' }, models: { design: 'd', code: 'c', eval: 'e' }, ...extra,
})
const settings: LLMSettings = {
  active_provider: 'ollama', active_models: {}, source: 'environment', ready: true, custom_base_url: '', custom_url_allowed: true,
  providers: [
    provider('ollama', { local: true, needs_key: false }),
    provider('anthropic', { key_source: 'own', key_last4: '1234' }),
    provider('openai'),
    provider('custom', { needs_key: false, models: {}, default_models: {} }),
  ],
}

beforeEach(() => {
  window.localStorage.clear()
  useUIStore.setState({ tabs: DEFAULT_TABS })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('model settings', () => {
  const open = () => {
    vi.spyOn(api, 'getLLMSettings').mockResolvedValue(settings)
    render(<QueryClientProvider client={new QueryClient()}><ModelSettings /></QueryClientProvider>)
  }

  it('sends a typed key once and then clears the field', async () => {
    const save = vi.spyOn(api, 'saveLLMSettings').mockResolvedValue({ ...settings, active_provider: 'openai', source: 'user' })
    open()
    fireEvent.click(await screen.findByRole('radio', { name: /openai/ }))
    const key = screen.getByLabelText('API key') as HTMLInputElement
    fireEvent.change(key, { target: { value: ' test-key ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use openai' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0][0]).toEqual({ provider: 'openai', models: { design: 'd', code: 'c', eval: 'e' }, api_key: 'test-key' })
    await waitFor(() => expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe(''))
  })

  it('never carries a typed key over to another provider', async () => {
    open()
    fireEvent.click(await screen.findByRole('radio', { name: /openai/ }))
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'test-key' } })
    fireEvent.click(screen.getByRole('radio', { name: /anthropic/ }))
    const key = screen.getByLabelText('API key') as HTMLInputElement
    expect(key.value).toBe('')
    expect(key.placeholder).toContain('1234')
  })

  it('needs a key before a hosted provider can be used', async () => {
    open()
    fireEvent.click(await screen.findByRole('radio', { name: /openai/ }))
    expect((screen.getByRole('button', { name: 'Use openai' }) as HTMLButtonElement).disabled).toBe(true)
    const [ollama, anthropic, openai, custom] = settings.providers
    expect([ollama, anthropic, openai, custom].map((p) => providerReady(p, settings))).toEqual([true, true, false, false])
  })

  it('shortens a routed model name', () => {
    expect(shortModel('vendor/model-1')).toBe('model-1')
    expect(shortModel(undefined)).toBe('No model')
  })
})

describe('tabs', () => {
  it('opens a tab once, closes it, and survives a reload', () => {
    const { openTab, closeTab, loadPreferences } = useUIStore.getState()
    openTab('/dashboard/code')
    openTab('/dashboard/code')
    closeTab('/dashboard/design')
    useUIStore.setState({ tabs: DEFAULT_TABS })
    loadPreferences()
    expect(useUIStore.getState().tabs).toEqual(['/dashboard', '/dashboard/viewer', '/dashboard/code'])
  })

  it('falls back to the default tabs when the saved list is unreadable', () => {
    window.localStorage.setItem('dp_tabs', '{')
    useUIStore.getState().loadPreferences()
    expect(useUIStore.getState().tabs).toEqual(DEFAULT_TABS)
  })

  it('finds the tab of a path', () => {
    expect(navItemFor('/dashboard')?.label).toBe('Summary')
    expect(navItemFor('/dashboard/viewer/x')?.label).toBe('CAD Explorer')
  })
})

describe('stages of a finished run', () => {
  const statusesWhen = (status: string) => {
    useDroneStore.setState({ currentPhase: 'complete', performanceReport: { validation: { status } } as never })
    const { result, unmount } = renderHook(() => useStageStatuses())
    unmount()
    useDroneStore.setState({ currentPhase: 'idle', performanceReport: null })
    return result.current
  }

  it('does not tick the simulation when nothing flew', () => {
    expect(statusesWhen('blocked')).toMatchObject({ safety_check: 'done', simulation: 'error', monitoring: 'pending' })
    expect(statusesWhen('passed')).toMatchObject({ simulation: 'done', monitoring: 'done' })
  })
})
