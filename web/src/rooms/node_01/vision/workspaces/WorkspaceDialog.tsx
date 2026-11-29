import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { useVision } from '../VisionContext'

interface WorkspaceDialogProps {
  slug: string
  title: string
  subtitle?: string
  wide?: boolean
  darkTerminal?: boolean
  children: ReactNode
}

export function WorkspaceDialog({
  slug,
  title,
  subtitle,
  wide = false,
  darkTerminal = false,
  children,
}: WorkspaceDialogProps) {
  const { lang, closeWorkspace } = useVision()
  const dialogRef = useRef<HTMLDialogElement>(null)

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
            <span className="ws-path">&gt; node_01 / {slug}</span>
            <h2 className="ws-title">{title}</h2>
            {subtitle && <p className="ws-subtitle">{subtitle}</p>}
          </div>
          <div className="ws-head-actions">
            <button type="button" className="button" onClick={closeWorkspace}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{lang === 'vi' ? 'Quay lại phòng' : 'Back to room'}</span>
            </button>
            <button
              type="button"
              className="button icon"
              onClick={closeWorkspace}
              aria-label={lang === 'vi' ? 'Đóng' : 'Close'}
              title={lang === 'vi' ? 'Đóng' : 'Close'}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>
        <div className="ws-body">{children}</div>
      </div>
    </dialog>
  )
}
