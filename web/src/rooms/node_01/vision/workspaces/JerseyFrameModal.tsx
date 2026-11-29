import { useEffect, useState } from 'react'
import { brunoJerseyPoster } from '../../../../scene/artwork'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

export default function JerseyFrameModal() {
  const { lang } = useVision()
  const vi = lang === 'vi'
  const [dataUrl, setDataUrl] = useState('')

  useEffect(() => {
    const tex = brunoJerseyPoster()
    const canvas = tex.image as HTMLCanvasElement | undefined
    if (canvas && 'toDataURL' in canvas) {
      setDataUrl(canvas.toDataURL('image/png'))
    }
    return () => tex.dispose()
  }, [])

  return (
    <WorkspaceDialog
      slug="wall / bruno_8_jersey"
      title={vi ? 'Áo Đấu Manchester United — Bruno #8' : 'Manchester United — Bruno #8 Framed Kit'}
      subtitle={vi ? 'Khung trưng bày áo số 8 B. Fernandes treo phía sau màn hình chính' : 'Shadowbox match kit display mounted on the studio wall behind the monitor'}
    >
      <div className="ws-split" style={{ gridTemplateColumns: 'minmax(0, 1fr) 240px' }}>
        <div className="ws-card" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 300 }}>
          {dataUrl && (
            <img
              src={dataUrl}
              alt="Manchester United Bruno Fernandes #8 jersey shadowbox frame"
              style={{
                maxHeight: '54dvh',
                maxWidth: '100%',
                borderRadius: 6,
                border: '8px solid #3b2e26',
                boxShadow: '0 10px 28px rgb(0 0 0 / 0.45)',
              }}
            />
          )}
        </div>

        <aside className="ws-card">
          <span className="ws-path">OLD TRAFFORD · CAPTAIN</span>
          <h3>B. FERNANDES · #8</h3>
          <div className="ws-kv-list">
            <div className="ws-kv">
              <span className="ws-kv-k">{vi ? 'Câu lạc bộ' : 'Club'}</span>
              <span className="ws-kv-v">Manchester United</span>
            </div>
            <div className="ws-kv">
              <span className="ws-kv-k">{vi ? 'Tên in áo' : 'Shirt Name'}</span>
              <span className="ws-kv-v">B. FERNANDES</span>
            </div>
            <div className="ws-kv">
              <span className="ws-kv-k">{vi ? 'Số áo' : 'Squad Number'}</span>
              <span className="ws-kv-v">#8</span>
            </div>
          </div>
          <p className="ws-muted" style={{ margin: '6px 0 0' }}>
            {vi
              ? 'Trưng bày trong khung hộp espresso tối giản cùng bảng tên đồng ấm.'
              : 'Framed in a matte espresso shadowbox with warm brass nameplate.'}
          </p>
        </aside>
      </div>
    </WorkspaceDialog>
  )
}
