import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../../../i18n'
import idleUrl from './assets/mj-idle.webp'
import './mj-guide.css'

interface HelpChoice {
  label: string
  answer?: string
  onSelect?: () => void
  disabled?: boolean
}

export function MjGuide({ choices }: { choices: readonly HelpChoice[] }) {
  const { lang } = useI18n()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const title = lang === 'vi' ? 'MJ · Trợ giúp' : 'MJ · Help'

  const close = useCallback(() => {
    setOpen(false)
    setSelected(null)
    trigger.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!open) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    // Dismiss help before the Studio dialog or the focused monitor handles Escape.
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [open, close])

  return (
    <div className="mj-guide">
      <button ref={trigger} type="button" className="mj-guide__trigger" aria-expanded={open}
        aria-controls={panelId} onClick={() => open ? close() : setOpen(true)}>
        <img src={idleUrl} width="26" height="28" alt="" draggable="false" />
        {title}
      </button>
      <section id={panelId} className="mj-guide__panel" aria-label={title} hidden={!open}>
        <div className="mj-guide__head">
          <strong>{title}</strong>
          <button type="button" onClick={close} aria-label={lang === 'vi' ? 'Đóng trợ giúp' : 'Close help'}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {choices.map((choice, index) => (
          <button key={index} type="button" className="mj-guide__choice" disabled={choice.disabled}
            onClick={() => {
              if (choice.answer) setSelected(index)
              else close()
              choice.onSelect?.()
            }}>
            {choice.label}
          </button>
        ))}
        <div role="status" className="mj-guide__answer">{selected !== null && choices[selected]?.answer}</div>
      </section>
    </div>
  )
}
