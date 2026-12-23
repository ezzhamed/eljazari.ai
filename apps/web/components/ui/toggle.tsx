import { cn } from '@/lib/utils'

/** A labelled on/off switch. */
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-[inherit]">{label}</span>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
        className={cn('focus-ring h-[18px] w-8 shrink-0 rounded-full p-0.5 transition-colors', checked ? 'bg-white' : 'bg-white/15')}>
        <span className={cn('block h-3.5 w-3.5 rounded-full transition-transform', checked ? 'translate-x-3.5 bg-[#15171b]' : 'bg-white/70')} />
      </button>
    </label>
  )
}
