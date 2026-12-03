import { useEffect, useId, useRef, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useVision } from '../VisionContext'

interface WorkspaceDialogProps {
  slug: string
  title: string
  subtitle?: string
  wide?: boolean
  darkTerminal?: boolean
  headerExtra?: ReactNode
  footer?: ReactNode
  children: ReactNode
}

export function WorkspaceDialog({
  slug,
  title,
  subtitle,
  wide = false,
  darkTerminal = false,
  headerExtra,
  footer,
  children,
}: WorkspaceDialogProps) {
  const { lang, closeWorkspace } = useVision()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className={`camera-dialog ws-dialog ${wide ? 'ws-wide' : ''} ${darkTerminal ? 'ws-terminal-shell' : ''}`}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={closeWorkspace}
      onCancel={e => {
        e.preventDefault()
        closeWorkspace()
      }}
      onClick={e => {
        if (e.target === dialogRef.current) closeWorkspace()
      }}
    >
      <div className="ws-shell">
        <header className="ws-head">
          <div className="ws-head-left">
            <span className="ws-path">&gt;_ node_01 / {slug}</span>
            <h1 id={titleId} className="ws-title">{title}</h1>
            {subtitle && <p className="ws-subtitle">{subtitle}</p>}
          </div>
          <div className="ws-head-actions">
            {headerExtra}
            <button
              type="button"
              className="button ws-back-btn"
              onClick={closeWorkspace}
              autoFocus
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{lang === 'vi' ? 'Về phòng' : 'Back to room'}</span>
            </button>
          </div>
        </header>
        <div className="ws-body">{children}</div>
        {footer && <footer className="ws-foot">{footer}</footer>}
      </div>
    </dialog>
  )
}
