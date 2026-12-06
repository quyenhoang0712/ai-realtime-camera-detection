import { usePublicControls } from '../../../config/publicControls'
import { useRef, type KeyboardEvent } from 'react'
import { Focus, Maximize2, Minimize2 } from 'lucide-react'
import { VisionBridge, type MonitorTab, type VisionContextValue } from './VisionContext'
import { CameraTab } from './tabs/CameraTab'
import { PipelineTab } from './tabs/PipelineTab'
import { TrackingTab } from './tabs/TrackingTab'
import { SystemTab } from './tabs/SystemTab'

const TAB_IDS: readonly MonitorTab[] = ['camera', 'pipeline', 'tracking', 'system']

function MonitorContent({
  value,
  onHoverChange,
}: {
  value: VisionContextValue
  onHoverChange?: (hovered: boolean) => void
}) {
  const { t, activeTab, setActiveTab, focused, focusMonitor, unfocusMonitor, setExpanded } = value
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  const { controls } = usePublicControls()
  if (controls.vision_workspace === false) return <div className="monitor-os"><p>Vision Studio · {value.lang === 'vi' ? 'ngoại tuyến' : 'offline'}</p></div>

  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index
    if (e.key === 'ArrowRight') next = (index + 1) % TAB_IDS.length
    else if (e.key === 'ArrowLeft') next = (index - 1 + TAB_IDS.length) % TAB_IDS.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = TAB_IDS.length - 1
    else return
    e.preventDefault()
    setActiveTab(TAB_IDS[next])
    tabRefs.current[next]?.focus()
  }

  return (
    <div
      className="monitor-os"
      onPointerDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
    >
      <header className="os-header">
        <span className="os-title">&gt;_ softlab / vision studio</span>
        <div className="os-head-actions">
          <button
            type="button"
            className="os-icon-btn"
            onClick={focused ? unfocusMonitor : focusMonitor}
            title={focused ? t.room.returnToRoom : t.room.focusMonitor}
            aria-label={focused ? t.room.returnToRoom : t.room.focusMonitor}
          >
            {focused ? <Minimize2 size={11} aria-hidden="true" /> : <Focus size={11} aria-hidden="true" />}
            <span>{focused ? t.monitor.room : t.monitor.focus}</span>
          </button>
          <button
            type="button"
            className="os-icon-btn"
            onClick={() => setExpanded(true)}
            title={t.room.openWorkspace}
            aria-label={t.room.openWorkspace}
          >
            <Maximize2 size={11} aria-hidden="true" />
            <span>{t.monitor.expand}</span>
          </button>
        </div>
      </header>

      <div className="os-tablist" role="tablist" aria-label="Vision Studio sections">
        {TAB_IDS.map((tabId, index) => {
          const selected = activeTab === tabId
          return (
            <button
              key={tabId}
              ref={el => { tabRefs.current[index] = el }}
              type="button"
              role="tab"
              id={`monitor-tab-${tabId}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className="os-tab"
              onClick={() => setActiveTab(tabId)}
              onKeyDown={e => onTabKeyDown(e, index)}
            >
              {t.monitor.tabs[tabId]}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`monitor-tab-${activeTab}`}
        className="os-tabpanel"
      >
        {activeTab === 'camera' && <CameraTab />}
        {activeTab === 'pipeline' && <PipelineTab />}
        {activeTab === 'tracking' && <TrackingTab />}
        {activeTab === 'system' && <SystemTab />}
      </div>
    </div>
  )
}

export function MonitorOS({
  vision,
  onHoverChange,
}: {
  vision: VisionContextValue
  onHoverChange?: (hovered: boolean) => void
}) {
  return (
    <VisionBridge value={vision}>
      <MonitorContent value={vision} onHoverChange={onHoverChange} />
    </VisionBridge>
  )
}
