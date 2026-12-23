'use client'

/** The composer's model button: which provider and model the next run uses. */

import * as Menu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, Cloud, HardDrive, Loader2, Settings2, Sparkles, TriangleAlert } from 'lucide-react'
import type { LLMProvider, LLMSettings } from '@/lib/api'
import { useLLMSettings, useSaveLLMSettings } from '@/lib/hooks/useProject'
import { useDroneStore } from '@/lib/stores/drone-store'
import { openDialog } from '@/lib/stores/ui-store'

export function providerReady(provider: LLMProvider, settings: LLMSettings): boolean {
  if (provider.id === 'custom') return Boolean(settings.custom_base_url && provider.models.design)
  return !provider.needs_key || provider.key_source !== 'none'
}

/** "anthropic/claude-opus-5.6" is shown by its last part. */
export function shortModel(model?: string): string {
  return model?.split('/').pop() || 'No model'
}

export function ModelPicker() {
  const { data: settings, isError, isPending } = useLLMSettings()
  const save = useSaveLLMSettings()
  const active = settings?.providers.find((p) => p.id === settings.active_provider)
  const warn = isError || (settings && !settings.ready)

  const choose = (provider: LLMProvider) => {
    if (!settings || provider.id === settings.active_provider) return
    if (!providerReady(provider, settings)) return openDialog('models')
    save.mutate({ provider: provider.id }, {
      onError: (error) => useDroneStore.setState({ error: `The model was not changed. ${error.message}` }),
    })
  }

  return (
    <Menu.Root>
      <Menu.Trigger className="focus-ring flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-2 text-xs text-white/85 hover:bg-white/[.07]" aria-label="Model">
        {isPending || save.isPending ? <Loader2 size={13} className="animate-spin text-white/50" />
          : warn ? <TriangleAlert size={13} className="text-warning" /> : <Sparkles size={13} />}
        <span className="truncate font-medium">{isError ? 'Models offline' : settings ? shortModel(settings.active_models.design) : 'Model'}</span>
        {active && <span className="hidden min-w-0 shrink-[4] truncate text-white/40 sm:inline">{active.label}</span>}
        <ChevronDown size={12} className="shrink-0 text-white/40" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" side="top" sideOffset={8} className="menu w-[290px]">
          <Menu.Label className="px-2.5 pb-1.5 pt-1 text-2xs text-white/40">Used from the next run on</Menu.Label>
          {isError && <p className="px-2.5 pb-2 text-xs leading-5 text-white/60">The API server is not reachable, so its models cannot be listed.</p>}
          {settings?.providers.map((provider) => {
            const ready = providerReady(provider, settings)
            return (
              <Menu.Item key={provider.id} onSelect={() => choose(provider)}
                className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-white/[.08]">
                {provider.local ? <HardDrive size={14} className="text-white/45" /> : <Cloud size={14} className="text-white/45" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-white/90">{provider.label}</span>
                  <span className="block truncate font-mono text-2xs text-white/40">{ready ? shortModel(provider.models.design) : provider.id === 'custom' ? 'Needs an address' : 'Needs an API key'}</span>
                </span>
                {provider.id === settings.active_provider && <Check size={14} />}
              </Menu.Item>
            )
          })}
          <Menu.Separator className="my-1 h-px bg-white/[.08]" />
          <Menu.Item onSelect={() => openDialog('models')} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-xs text-white/85 outline-none data-[highlighted]:bg-white/[.08]">
            <Settings2 size={14} className="text-white/45" />Models and API keys…
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
