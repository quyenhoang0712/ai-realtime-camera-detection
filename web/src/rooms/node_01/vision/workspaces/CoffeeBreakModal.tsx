import { Coffee } from 'lucide-react'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

export default function CoffeeBreakModal() {
  const { lang, decorativePaused, setDecorativePaused } = useVision()
  const vi = lang === 'vi'

  return (
    <WorkspaceDialog
      slug="coffee_break"
      title={vi ? 'Giờ giải lao nhẹ' : 'Coffee Break'}
      subtitle={vi ? 'Một khoảnh khắc chậm lại giữa không gian nghiên cứu' : 'A quiet pause in the workspace'}
    >
      <div className="ws-card" style={{ gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Coffee size={18} color="var(--text-secondary)" aria-hidden="true" />
          <span className="ws-path">ceramic mug · warm roast</span>
        </div>

        <div className="ws-formula" style={{ lineHeight: 1.7 }}>
          <div>&gt; coffee break.</div>
          <div>&gt; even machines need a little pause.</div>
        </div>

        {vi && (
          <p className="ws-muted" style={{ margin: 0 }}>
            Ngay cả máy móc cũng cần một khoảng lặng nhỏ để thở trước vòng suy luận tiếp theo.
          </p>
        )}

        <div className="ws-chip-row">
          <button
            type="button"
            className="ws-chip"
            aria-pressed={decorativePaused}
            onClick={() => setDecorativePaused(!decorativePaused)}
          >
            {decorativePaused
              ? (vi ? 'Tiếp tục chuyển động hơi ấm' : 'Resume decorative animations')
              : (vi ? 'Tạm dừng chuyển động hơi ấm' : 'Pause decorative animations')}
          </button>
        </div>
      </div>
    </WorkspaceDialog>
  )
}
