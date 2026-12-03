import { LightingSelect } from '../LightingSelect'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'

export default function LightingModal() {
  const { lang, lighting, setLighting } = useVision()
  const vi = lang === 'vi'

  return (
    <WorkspaceDialog
      slug="desk_lighting"
      title={vi ? 'Điều khiển Ánh sáng Phòng' : 'Room Lighting Controls'}
      subtitle={vi ? 'Cập nhật ánh sáng 3D tức thì mà không làm đổi góc camera' : 'Adjust studio mood & desk lights live without shifting camera'}
    >
      <div className="ws-grid">
        <div className="ws-card">
          <h4>{vi ? 'Ánh sáng trong phòng' : 'Room lighting'}</h4>
          <LightingSelect />
          <p className="ws-muted" style={{ margin: 0 }}>
            {vi ? 'Chế độ tự động dùng giờ địa phương trên thiết bị.' : 'Auto follows the local time on your device.'}
          </p>
        </div>

        <div className="ws-card">
          <h4>{vi ? 'Công tắc đèn bàn' : 'Individual Fixtures'}</h4>
          <div className="ws-chip-row">
            <button
              type="button"
              className="ws-chip"
              aria-pressed={lighting.lightBarOn}
              onClick={() => setLighting({ lightBarOn: !lighting.lightBarOn })}
            >
              {vi ? 'Đèn thanh Monitor: ' : 'Monitor Light Bar: '}
              {lighting.lightBarOn ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className="ws-chip"
              aria-pressed={lighting.deskLampOn}
              onClick={() => setLighting({ deskLampOn: !lighting.deskLampOn })}
            >
              {vi ? 'Đèn bàn ấm: ' : 'Desk Lamp: '}
              {lighting.deskLampOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      </div>

      <div className="ws-card">
        <div className="ws-range-row">
          <div className="ws-range-label">
            <label htmlFor="lighting-brightness">{vi ? 'Cường độ sáng tổng thể' : 'Room Brightness'}</label>
            <span>{Math.round(lighting.brightness * 100)}%</span>
          </div>
          <input
            id="lighting-brightness"
            type="range"
            className="ws-slider"
            min={0.4}
            max={1.35}
            step={0.05}
            value={lighting.brightness}
            onChange={e => setLighting({ brightness: Number(e.target.value) })}
          />
        </div>

        <div className="ws-range-row">
          <div className="ws-range-label">
            <label htmlFor="lighting-warmth">{vi ? 'Nhiệt độ màu ấm (4200K → 2700K)' : 'Warm Color Temperature (4200K → 2700K)'}</label>
            <span>{Math.round(4200 - lighting.warmth * 1500)} K</span>
          </div>
          <input
            id="lighting-warmth"
            type="range"
            className="ws-slider"
            min={0}
            max={1}
            step={0.05}
            value={lighting.warmth}
            onChange={e => setLighting({ warmth: Number(e.target.value) })}
          />
        </div>
      </div>
    </WorkspaceDialog>
  )
}
