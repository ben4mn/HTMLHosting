import { Check, ChevronDown, Copy, TriangleAlert, X } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { SlugState } from './hooks.ts'
import { DURATIONS } from './lib.ts'
import type { Duration } from './types.ts'

export function Mark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#fff" />
      <path d="M19.5 6 12.5 20M8 25.5h16" stroke="var(--band)" strokeWidth="3.2" strokeLinecap="round" fill="none" />
    </svg>
  )
}

/** Must run inside a tap. The textarea fallback sits in the open dialog, since the rest is inert. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const before = document.activeElement
    const area = document.createElement('textarea')
    area.value = text
    area.readOnly = true
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
    ;(before?.closest('dialog') ?? document.body).append(area)
    area.focus()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    area.remove()
    if (before instanceof HTMLElement) before.focus()
    return ok
  }
}

export function CopyButton({ text, label, showLabel = false, className, buttonRef }: {
  text: string
  label: string
  showLabel?: boolean
  className: string
  buttonRef?: RefObject<HTMLButtonElement | null>
}) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [state])
  const Icon = state === 'done' ? Check : state === 'failed' ? X : Copy
  const words = state === 'done' ? 'Copied' : state === 'failed' ? "Couldn't copy" : label
  return (
    <button
      ref={buttonRef}
      type="button"
      className={className}
      aria-label={showLabel ? undefined : label}
      title={showLabel ? undefined : label}
      onClick={async () => setState((await copyText(text)) ? 'done' : 'failed')}
    >
      <Icon className={`size-5 ${state === 'done' && !showLabel ? 'text-ok' : ''}`} aria-hidden="true" />
      {showLabel && words}
      <span className="sr-only" role="status">{state === 'idle' ? '' : words}</span>
    </button>
  )
}

export function Dialog({ label, className, onClose, children, role }: {
  label: string
  className: string
  onClose: () => void
  children: ReactNode
  role?: 'alertdialog'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.showModal()
    el.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => el.close()
  }, [])
  const pressedBackdrop = useRef(false)
  return (
    <dialog
      ref={ref}
      role={role}
      aria-label={label}
      className={className}
      onKeyDown={(e) => {
        // Handled here because the browser closes a dialog by force on a second Escape.
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
      onCancel={(e) => {
        // A file picker inside the dialog also fires a cancel event that bubbles here.
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
      onClose={(e) => {
        // The browser closed it itself (a repeated back gesture). Keep it if the app still wants it open.
        if (e.target === e.currentTarget && !e.currentTarget.open) {
          e.currentTarget.showModal()
          onClose()
        }
      }}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget && outside(e.currentTarget, e.clientX, e.clientY)
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onClose()
        pressedBackdrop.current = false
      }}
    >
      {children}
    </dialog>
  )
}

function outside(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect()
  return x < r.left || x > r.right || y < r.top || y > r.bottom
}

export function Confirm({ title, children, action, danger = false, busy = false, error, onConfirm, onCancel }: {
  title: string
  children: ReactNode
  action: string
  danger?: boolean
  busy?: boolean
  error?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Dialog label={title} className="confirm" role="alertdialog" onClose={onCancel}>
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-2 text-muted">{children}</div>
      {error && <ErrorNote className="mt-3">{error}</ErrorNote>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn btn-line" data-autofocus onClick={onCancel}>Cancel</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-main'}`} disabled={busy} onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Dialog>
  )
}

export function ErrorNote({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={`flex items-start gap-2 font-semibold text-danger ${className}`}>
      <TriangleAlert className="mt-0.5 size-5 flex-none" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

export function Field({ label, hint, children }: {
  label: string
  hint?: ReactNode
  children: (ids: { id: string; 'aria-describedby': string | undefined }) => ReactNode
}) {
  const id = useId()
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block font-semibold">{label}</label>
      {children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && <div id={`${id}-hint`} className="mt-1.5 text-[0.9375rem] text-muted">{hint}</div>}
    </div>
  )
}

export function DurationPills({ legend, value, onChange }: {
  legend: string
  value: Duration
  onChange: (d: Duration) => void
}) {
  const name = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {DURATIONS.map((d) => (
          <label
            key={d.value}
            className="flex min-h-11 cursor-pointer items-center rounded-full border-[1.5px] border-line px-3.5 hover:bg-fill has-checked:border-(--btn) has-checked:bg-(--btn) has-checked:font-semibold has-checked:text-(--btn-ink) has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-link"
          >
            <input
              type="radio" name={name} className="sr-only" checked={value === d.value}
              onChange={() => onChange(d.value)}
            />
            {d.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Select({ children, ...props }: React.ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select className="field" {...props}>{children}</select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-muted" aria-hidden="true" />
    </div>
  )
}

export function StorageSwitch({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <input
        type="checkbox" role="switch" id={id} className="switch" checked={checked}
        aria-describedby={`${id}-hint`} onChange={(e) => onChange(e.target.checked)}
      />
      <div className="min-w-0 pt-0.5">
        <label htmlFor={id} className="font-semibold">Let this page use browser storage</label>
        <p id={`${id}-hint`} className="mt-0.5 text-[0.9375rem] text-muted">
          Only for code you trust. It can also act as you on this site.
        </p>
      </div>
    </div>
  )
}

/** Passwords here are made to be handed out, so they stay readable. */
export const passwordProps = {
  type: 'text',
  autoComplete: 'off',
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
  maxLength: 72,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
} as const

export const slugProps = {
  type: 'text',
  autoComplete: 'off',
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
  enterKeyHint: 'done',
  'data-1p-ignore': true,
} as const

export function slugWords(state: SlugState, reason: string): string {
  if (state === 'checking') return 'Checking…'
  if (state === 'free') return 'Available'
  if (state === 'taken') return reason ? `Not available: ${reason.replace(/\.$/, '').toLowerCase()}` : 'Not available'
  if (state === 'unknown') return "Couldn't check this name. You can still try it."
  return ''
}

export function Progress({ value, label, onCancel }: { value: number; label: string; onCancel: () => void }) {
  const percent = Math.round(value * 100)
  const words = percent >= 100 ? 'Finishing…' : label
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex justify-between gap-3 font-semibold">
          <span role="status">{words}</span>
          <span className="tabular-nums">{percent}%</span>
        </div>
        <div
          role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
          className="h-2 overflow-hidden rounded-full bg-fill-strong"
        >
          <div className="h-full origin-left bg-(--btn) transition-transform" style={{ transform: `scaleX(${value})` }} />
        </div>
      </div>
      <button type="button" className="btn btn-line" onClick={onCancel}>Cancel</button>
    </div>
  )
}

export function FilePick({ inputRef, onFile }: {
  inputRef: RefObject<HTMLInputElement | null>
  onFile: (file: File) => void
}) {
  return (
    <input
      ref={inputRef} type="file" accept=".html,.htm,.zip,text/html,application/zip" hidden
      onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) onFile(file)
      }}
    />
  )
}
