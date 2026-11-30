import { ChevronDown, Moon, Sun, Sunrise, Sunset } from 'lucide-react'
import { lightingModes } from '../../../scene/lighting'
import { useVision } from './VisionContext'

const names = {
  en: { auto: 'Auto', morning: 'Morning', day: 'Day', sunset: 'Sunset', night: 'Night' },
  vi: { auto: 'Tự động', morning: 'Buổi sáng', day: 'Ban ngày', sunset: 'Hoàng hôn', night: 'Ban đêm' },
}
const icons = { morning: Sunrise, day: Sun, sunset: Sunset, night: Moon }

export function LightingSelect() {
  const { lighting, daypart, lang, applyLightingPreset } = useVision()
  const Icon = icons[daypart]
  const title = lang === 'vi' ? 'Chế độ ánh sáng' : 'Lighting mode'
  return (
    <label className="lighting-select surface-btn" title={title}>
      <Icon size={15} aria-hidden="true" />
      <span aria-hidden="true" className="lighting-value">
        {names[lang][lighting.preset]}
        {lighting.preset === 'auto' && <span className="lighting-period"> · {names[lang][daypart]}</span>}
      </span>
      <select aria-label={title} value={lighting.preset} onChange={event => {
        const mode = lightingModes.find(value => value === event.currentTarget.value)
        if (mode) applyLightingPreset(mode)
      }}>
        {lightingModes.map(mode => (
          <option value={mode} key={mode}>
            {names[lang][mode]}
          </option>
        ))}
      </select>
      <ChevronDown size={12} aria-hidden="true" />
    </label>
  )
}
