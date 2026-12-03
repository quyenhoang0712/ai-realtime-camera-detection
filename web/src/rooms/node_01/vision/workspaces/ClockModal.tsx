import { useEffect, useState } from 'react'
import { Clock as ClockIcon } from 'lucide-react'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

export default function ClockModal() {
  const { lang, clock24h, setClock24h } = useVision()
  const vi = lang === 'vi'
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const locale = vi ? 'vi-VN' : 'en-US'
  const timeText = now.toLocaleTimeString(locale, {
    hour12: !clock24h,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const dateText = now.toLocaleDateString(locale, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local'

  return (
    <WorkspaceDialog
      slug="desk_clock / time"
      title={vi ? 'Đồng hồ Thời gian thực' : 'Real-Time Desk Clock'}
      subtitle={vi ? 'Đồng bộ trực tiếp với mặt đồng hồ trên bàn 3D' : 'Synced live with the retro flip clock texture in the 3D workspace'}
    >
      <div className="ws-card" style={{ alignItems: 'flex-start', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ClockIcon size={16} color="var(--success)" aria-hidden="true" />
          <span className="ws-path">{tz}</span>
        </div>

        <div className="ws-clock-readout">{timeText}</div>
        <div style={{ fontSize: '0.88rem', color: 'var(--accent)' }}>{dateText}</div>

        <div className="ws-chip-row" style={{ marginTop: 4 }}>
          <button type="button" className="ws-chip" aria-pressed={clock24h} onClick={() => setClock24h(true)}>
            {vi ? 'Định dạng 24h' : '24-hour'}
          </button>
          <button type="button" className="ws-chip" aria-pressed={!clock24h} onClick={() => setClock24h(false)}>
            {vi ? 'Định dạng 12h' : '12-hour (AM/PM)'}
          </button>
        </div>
      </div>
    </WorkspaceDialog>
  )
}
