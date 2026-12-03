import { useEffect, useState } from 'react'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

export default function HiddenArchiveModal() {
  const { lang, openWorkspace } = useVision()
  const vi = lang === 'vi'
  const [step, setStep] = useState(0)

  useEffect(() => {
    const t1 = window.setTimeout(() => setStep(1), 220)
    const t2 = window.setTimeout(() => setStep(2), 520)
    const t3 = window.setTimeout(() => setStep(3), 820)
    return () => {
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.clearTimeout(t3)
    }
  }, [])

  return (
    <WorkspaceDialog
      slug="hidden_archive"
      title={vi ? 'Kho Lưu trữ Ẩn' : 'The Hidden Archive'}
      subtitle={vi ? 'Bí mật phía sau cuốn sách kéo nhô trên kệ gỗ' : 'Found behind the pulled walnut-bound volume on the left bookshelf'}
      darkTerminal
    >
      <div className="ws-dev-log" style={{ minHeight: 220 }}>
        <div className="ws-dev-line is-accent">[!] hidden module detected</div>
        {step >= 1 && <div className="ws-dev-line is-cmd">&gt; requesting archive access...</div>}
        {step >= 2 && <div className="ws-dev-line is-accent">[ OK ] access granted</div>}
        {step >= 3 && (
          <>
            <div className="ws-dev-line" style={{ marginTop: 10 }}>welcome to the hidden archive.</div>
            <div className="ws-dev-line is-muted">crafted by casablanca.</div>
            <div className="ws-dev-line" style={{ marginTop: 12, color: 'var(--accent)' }}>
              {vi
                ? 'Triết lý softlab: công nghệ không nhất thiết phải lạnh lẽo hay chói gắt. Một bàn gỗ óc chó, ánh đèn vàng 2700K, terminal retro và mô hình thị giác máy tính thời gian thực có thể cùng tồn tại thật tĩnh tại.'
                : 'softlab philosophy: technical tools do not need neon glare or cold glass. Warm walnut timber, 2700K desk light, retro monospace terminals, and real-time computer vision belong in the same quiet room.'}
            </div>
            <div className="ws-dev-line is-muted" style={{ marginTop: 8 }}>
              {vi
                ? 'Không gian nhỏ dành cho những tâm trí tò mò — a little space for curious minds.'
                : 'a little space for curious minds.'}
            </div>
          </>
        )}
      </div>
      {step >= 3 && <div className="ws-chip-row">
        <button className="button" onClick={() => openWorkspace('porsche_gallery')}>
          {vi ? 'Kho ảnh 911' : '911 print archive'}
        </button>
        <button className="button" onClick={() => openWorkspace('jersey_display')}>
          {vi ? 'Kho áo đấu' : 'Kit archive'}
        </button>
      </div>}
    </WorkspaceDialog>
  )
}
