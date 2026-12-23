'use client'

/**
 * The message box. One box, three jobs: start a mission, change the design or
 * code under review, or wait while the agents work.
 */

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowUp, Loader2, Mic, Plus } from 'lucide-react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { keys, queryClient } from '@/lib/hooks/useProject'
import { missions } from '@/lib/missions'
import { isReviewPhase, isWorking } from '@/lib/pipeline'
import { useDroneStore } from '@/lib/stores/drone-store'
import { openDialog, useUIStore } from '@/lib/stores/ui-store'
import { cn } from '@/lib/utils'
import { ModelPicker } from './ModelPicker'

interface Recognition {
  lang: string
  interimResults: boolean
  start: () => void
  stop: () => void
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
}

/** Browser dictation, where there is one (Chrome and Edge). */
function useDictation(onText: (text: string) => void, lang: string) {
  const [supported, setSupported] = useState(false)
  const [listening, setListening] = useState(false)
  const active = useRef<Recognition | null>(null)
  useEffect(() => {
    setSupported('webkitSpeechRecognition' in window || 'SpeechRecognition' in window)
    return () => active.current?.stop()
  }, [])
  const toggle = () => {
    if (active.current) return active.current.stop()
    const source = window as unknown as Record<string, new () => Recognition>
    const recognition = new (source.SpeechRecognition ?? source.webkitSpeechRecognition)()
    recognition.lang = lang
    recognition.interimResults = false
    recognition.onresult = (event) => onText(Array.from(event.results, (r) => r[0].transcript).join(' '))
    recognition.onend = recognition.onerror = () => { active.current = null; setListening(false) }
    active.current = recognition
    setListening(true)
    recognition.start()
  }
  return { supported, listening, toggle }
}

export function Composer() {
  const router = useRouter()
  const box = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const phase = useDroneStore((s) => s.currentPhase)
  const loading = useDroneStore((s) => s.isLoading)
  const startProject = useDroneStore((s) => s.startProject)
  const requestModification = useDroneStore((s) => s.requestModification)
  const { draft, arabicExamples, enterToSend } = useUIStore()
  const reviewing = isReviewPhase(phase)
  const working = isWorking(phase) && !reviewing
  const busy = loading || sending

  useEffect(() => {
    if (!draft) return
    setText(draft)
    useUIStore.setState({ draft: '' })
    box.current?.focus()
  }, [draft])
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [text])

  const { supported, listening, toggle } = useDictation(
    (heard) => setText((before) => (before ? `${before.trimEnd()} ${heard}` : heard)),
    arabicExamples ? 'ar' : 'en-US',
  )

  const send = async () => {
    const message = text.trim()
    if (!message || busy || working) return
    setSending(true)
    useDroneStore.setState({ error: null })
    if (reviewing) await requestModification(message)
    else {
      await startProject(message)
      void queryClient.invalidateQueries({ queryKey: keys.projects() })
    }
    setSending(false)
    // What was typed stays put if it did not go through.
    if (useDroneStore.getState().error) return
    setText('')
    if (!reviewing) router.push('/dashboard/viewer')
  }

  const placeholder = reviewing
    ? `Ask for changes to the ${phase === 'review_design' ? 'design' : 'mission'}`
    : working ? 'The agents are working…'
      : phase === 'idle' ? 'Describe a drone and its mission' : 'Describe the next mission'

  return (
    <div className="shrink-0 px-3 pb-2">
      <div className="rounded-2xl bg-[#292929] px-1 pb-1.5 pt-1 ring-1 ring-white/[.05] transition-shadow focus-within:ring-white/20">
        <label htmlFor="prompt" className="sr-only">{placeholder}</label>
        <textarea id="prompt" ref={box} rows={2} dir="auto" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            if (enterToSend || e.ctrlKey || e.metaKey) { e.preventDefault(); void send() }
          }}
          className="block w-full resize-none bg-transparent px-3 pb-1 pt-2 text-[13.5px] leading-[1.55] text-white/90 outline-none placeholder:text-white/35" />
        <div className="flex items-center gap-1 px-1.5">
          <Menu.Root>
            <Menu.Trigger className="tool" aria-label="Insert a template" title="Insert a template"><Plus /></Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="start" side="top" sideOffset={8} className="menu w-[240px]">
                {missions.map((m) => (
                  <Menu.Item key={m.name} onSelect={() => useUIStore.setState({ draft: arabicExamples ? m.arabic : m.text })}
                    className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs text-white/85 outline-none data-[highlighted]:bg-white/[.08]">
                    <span dir="auto" className="block">{arabicExamples ? m.ar : m.name}</span>
                  </Menu.Item>
                ))}
                <Menu.Separator className="my-1 h-px bg-white/[.08]" />
                <Menu.Item onSelect={() => openDialog('templates')} className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs text-white/60 outline-none data-[highlighted]:bg-white/[.08]">Browse templates…</Menu.Item>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
          <div className="min-w-0 flex-1" />
          <ModelPicker />
          {supported && (
            <button type="button" className={cn('tool', listening && 'text-red-400')} aria-pressed={listening} onClick={toggle}
              aria-label={listening ? 'Stop dictation' : 'Dictate'} title={listening ? 'Stop dictation' : 'Dictate (your browser’s speech service)'}><Mic /></button>
          )}
          <button type="button" onClick={() => void send()} disabled={!text.trim() || busy || working} aria-label={reviewing ? 'Send changes' : 'Start mission'}
            className="focus-ring ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black transition-colors hover:bg-white/85 disabled:bg-white/25 disabled:text-black/60">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <ArrowUp size={16} strokeWidth={2.4} />}
          </button>
        </div>
      </div>
    </div>
  )
}
