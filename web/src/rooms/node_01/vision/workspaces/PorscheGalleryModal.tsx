import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { porschePoster } from '../../../../scene/artwork'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

const FRAMES = [
  {
    variant: 0 as const,
    code: 'PLATE 01 · ARCHIVE-911-RS',
    title: { en: 'Porsche 911 — Rear Three-Quarter Studio Profile', vi: 'Porsche 911 — Góc ba phần tư sau Studio' },
    caption: {
      en: 'Neutral stone-silver lacquer under soft warm directional lighting. Wide haunches and swan-neck wing silhouettes.',
      vi: 'Tông sơn bạc ấm trung tính dưới ánh sáng định hướng dịu. Hông sau mở rộng và cánh gió cổ thiên nga đặc trưng.',
    },
    specs: 'Flat-6 · Rear-Engine · Silver Stone / Espresso Trim',
  },
  {
    variant: 1 as const,
    code: 'PLATE 02 · ARCHIVE-911-MONO',
    title: { en: 'Porsche 911 — Architectural Side Study', vi: 'Porsche 911 — Nghiên cứu hình khối ngang' },
    caption: {
      en: 'Minimalist monochrome drafting study celebrating timeless 911 roofline geometry and clean proportion balance.',
      vi: 'Bản vẽ đơn sắc tối giản tôn vinh đường mái 911 kinh điển và tỷ lệ cân đối Japandi.',
    },
    specs: '2450mm Wheelbase Concept · Warm Grain Ink on Cream Stock',
  },
]

export default function PorscheGalleryModal() {
  const { lang } = useVision()
  const vi = lang === 'vi'
  const [index, setIndex] = useState(0)
  const [dataUrls, setDataUrls] = useState<string[]>([])

  useEffect(() => {
    const t0 = porschePoster(0)
    const t1 = porschePoster(1)
    const urls = [t0, t1].map(tex => {
      const img = tex.image as HTMLCanvasElement | undefined
      return img && 'toDataURL' in img ? img.toDataURL('image/png') : ''
    })
    setDataUrls(urls)
    return () => {
      t0.dispose()
      t1.dispose()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setIndex(i => (i + FRAMES.length - 1) % FRAMES.length)
      if (e.key === 'ArrowRight') setIndex(i => (i + 1) % FRAMES.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const frame = FRAMES[index]

  return (
    <WorkspaceDialog
      slug="porsche_gallery"
      title={vi ? 'Bộ sưu tập ảnh Porsche 911' : 'Porsche 911 Photography Gallery'}
      subtitle={vi ? 'Ấn phẩm tối giản trung tính treo trên tường phải' : 'Neutral automotive study prints framed on the studio wall'}
      wide
    >
      <div className="ws-split" style={{ gridTemplateColumns: 'minmax(0, 1fr) 260px' }}>
        <div className="ws-card" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 320 }}>
          {dataUrls[index] && (
            <img
              src={dataUrls[index]}
              alt={frame.title[lang]}
              style={{
                maxHeight: '52dvh',
                maxWidth: '100%',
                borderRadius: 6,
                border: '8px solid #f2eadc',
                boxShadow: '0 10px 28px rgb(0 0 0 / 0.45)',
              }}
            />
          )}
        </div>

        <aside className="ws-card" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="ws-path">{frame.code}</span>
            <h3>{frame.title[lang]}</h3>
            <p className="ws-muted" style={{ margin: 0 }}>{frame.caption[lang]}</p>
            <div className="ws-kv">
              <span className="ws-kv-k">{vi ? 'Ghi chú' : 'Study'}</span>
              <span className="ws-kv-v">{frame.specs}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
            <button
              type="button"
              className="button"
              onClick={() => setIndex(i => (i + FRAMES.length - 1) % FRAMES.length)}
              aria-label={vi ? 'Ảnh trước' : 'Previous plate'}
            >
              <ChevronLeft size={15} aria-hidden="true" />
              <span>{vi ? 'Trước' : 'Prev'}</span>
            </button>
            <span className="ws-muted">{index + 1} / {FRAMES.length}</span>
            <button
              type="button"
              className="button"
              onClick={() => setIndex(i => (i + 1) % FRAMES.length)}
              aria-label={vi ? 'Ảnh tiếp' : 'Next plate'}
            >
              <span>{vi ? 'Tiếp' : 'Next'}</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        </aside>
      </div>
    </WorkspaceDialog>
  )
}
