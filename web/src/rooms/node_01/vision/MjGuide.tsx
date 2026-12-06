import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowUpLeft, X } from 'lucide-react'
import { useI18n } from '../../../i18n'
import idleUrl from './assets/mj-idle.webp'
import workingUrl from './assets/mj-working.webp'
import './mj-guide.css'

export const MJ_GREETING_SESSION_KEY = 'softlab.mj.greeted'

export interface MjAction {
  label: string
  variant?: 'primary' | 'secondary'
  disabled?: boolean
  onSelect: () => void
}

export interface MjGuideProps {
  context: 'terminal' | 'room' | 'studio'
  message: string
  actions?: readonly MjAction[]
  open: boolean
  onOpenChange: (open: boolean) => void
  enterAnimated?: boolean
  working?: boolean
  pointingToMonitor?: boolean
  compact?: boolean
}

export function hasMjGreetedThisSession(): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(MJ_GREETING_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

export function markMjGreetedThisSession(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(MJ_GREETING_SESSION_KEY, '1')
    }
  } catch {
    // Ignore restricted storage contexts.
  }
}

export function MjGuide({
  context,
  message,
  actions = [],
  open,
  onOpenChange,
  enterAnimated = false,
  working = false,
  pointingToMonitor = false,
  compact = false,
}: MjGuideProps) {
  const { lang } = useI18n()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const bubbleId = useId()
  const [entering, setEntering] = useState(enterAnimated)

  useEffect(() => {
    if (!enterAnimated) {
      setEntering(false)
      return
    }
    setEntering(true)
    const timer = window.setTimeout(() => setEntering(false), 1550)
    return () => window.clearTimeout(timer)
  }, [enterAnimated])

  const dismiss = useCallback(() => {
    onOpenChange(false)
    triggerRef.current?.focus({ preventScroll: true })
  }, [onOpenChange])

  useEffect(() => {
    if (!open || compact) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      dismiss()
    }
    // Dismiss MJ's guide before Studio dialog or Terminal handlers process Escape.
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [open, compact, dismiss])

  const classes = [
    'mj-guide',
    `mj-guide--${context}`,
    entering ? 'is-entering' : '',
    working ? 'is-working' : '',
    pointingToMonitor ? 'is-pointing' : '',
    compact ? 'is-compact' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const spriteAlt = lang === 'vi' ? 'Nhân vật MJ' : 'MJ character'
  const toggleLabel = lang === 'vi'
    ? (open ? 'Ẩn hướng dẫn của MJ' : 'Mở hướng dẫn của MJ')
    : (open ? 'Hide MJ guide' : 'Open MJ guide')
  const closeLabel = lang === 'vi' ? 'Đóng hướng dẫn' : 'Close guide'

  return (
    <aside className={classes} aria-label="MJ">
      {open && !compact && (
        <section id={bubbleId} className="mj-guide__bubble" aria-label={spriteAlt}>
          <div className="mj-guide__row">
            <p className="mj-guide__text" role="status" aria-live="polite">
              {pointingToMonitor && (
                <ArrowUpLeft className="mj-guide__pointer" size={14} strokeWidth={2} aria-hidden="true" />
              )}
              <span>{message}</span>
            </p>
            <button
              type="button"
              className="mj-guide__close"
              onClick={dismiss}
              aria-label={closeLabel}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          {actions.length > 0 && (
            <div className="mj-guide__actions">
              {actions.map((action, index) => (
                <button
                  key={index}
                  type="button"
                  className={`mj-guide__action ${action.variant === 'primary' ? 'is-primary' : 'is-secondary'}`}
                  disabled={action.disabled}
                  onClick={action.onSelect}
                >
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <button
        ref={triggerRef}
        type="button"
        className="mj-guide__avatar"
        aria-label={toggleLabel}
        aria-expanded={open && !compact}
        aria-controls={open && !compact ? bubbleId : undefined}
        onClick={() => onOpenChange(!open)}
      >
        {working ? (
          <span
            className="mj-guide__sprite mj-guide__sprite--working"
            style={{ backgroundImage: `url(${workingUrl})` }}
            role="img"
            aria-label={lang === 'vi' ? 'MJ đang gõ laptop khởi động nhận diện' : 'MJ typing on laptop while tracking starts'}
          />
        ) : (
          <img
            src={idleUrl}
            className="mj-guide__sprite mj-guide__sprite--idle"
            width={52}
            height={56}
            alt={spriteAlt}
            draggable={false}
          />
        )}
      </button>
    </aside>
  )
}
