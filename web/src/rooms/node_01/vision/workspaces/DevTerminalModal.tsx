import { useEffect, useRef, useState } from 'react'
import { softlabCore } from '../../../../core'
import { useVision } from '../VisionContext'
import { WorkspaceDialog } from './WorkspaceDialog'
import {
  DEV_TERMINAL_COMMANDS,
  autocompleteDevCommand,
  executeDevCommand,
  type DevTerminalOutputLine,
} from './devTerminalEngine'

export default function DevTerminalModal({ onExitRoom }: { onExitRoom: () => void }) {
  const { lang, webcam, telemetry, settings, sceneMetrics, getGestureSnapshot, closeWorkspace } = useVision()
  const vi = lang === 'vi'
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState<number>(-1)
  const [lines, setLines] = useState<DevTerminalOutputLine[]>(() => [
    { kind: 'accent', text: 'softlab macbook shell · node_01/workspace' },
    {
      kind: 'muted',
      text: vi
        ? 'Gõ "help" để xem các lệnh hỗ trợ, Tab để tự hoàn thành, ↑/↓ để duyệt lịch sử.'
        : 'Type "help" for available commands, Tab to autocomplete, Up/Down for history.',
    },
  ])
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [lines])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const runCommand = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return

    const camLive = webcam.state.status === 'live'
    const stages = [
      { label: 'Camera', detail: camLive ? webcam.facing : webcam.state.status, state: camLive ? 'active' : 'idle' },
      { label: 'Hand Tracking', detail: settings.tracking ? `${telemetry.modelStatus} · ${telemetry.backend}` : 'paused', state: camLive && settings.tracking && telemetry.modelStatus === 'ready' ? 'active' : 'idle' },
      { label: 'Skeleton & Ghost', detail: settings.skeleton ? 'ready' : 'muted', state: camLive && settings.skeleton ? 'active' : 'idle' },
    ]
    const action = executeDevCommand(trimmed, lang, {
      cameraStatus: webcam.state.status,
      modelStatus: telemetry.modelStatus,
      backend: telemetry.backend,
      inferenceFps: telemetry.inferenceFps,
      renderFps: sceneMetrics.renderFps || telemetry.renderFps,
      latencyMs: telemetry.latencyMs,
      stages,
      gesture: getGestureSnapshot(),
    })

    setHistory(prev => [trimmed, ...prev.slice(0, 29)])
    setHistoryIndex(-1)
    setInput('')

    if (action.type === 'clear') {
      setLines([])
      return
    }
    if (action.type === 'exit-room') {
      onExitRoom()
      return
    }
    if (action.type === 'ghost') {
      const res =
        action.action === 'status' && !softlabCore.commands.has('vision.ghost')
          ? (() => {
              const s = softlabCore.state.getState()
              return { ok: true, code: 'OK', message: `ghost=${s.ghostState} · room=${s.activeRoom ?? 'none'} · camera=${s.cameraLive ? 'live' : 'off'}` }
            })()
          : softlabCore.router.dispatch('vision.ghost', { action: action.action, trigger: 'terminal' }, 'terminal')
      setLines(prev => [
        ...prev,
        { kind: 'cmd', text: `guest@softlab:~/node_01$ ${trimmed}` },
        { kind: res.ok ? 'accent' : 'muted', text: `  [${res.code}] ${res.message}` },
      ])
      return
    }
    if (action.type === 'exit') {
      closeWorkspace()
      return
    }
    setLines(prev => [...prev, { kind: 'cmd', text: `macbook@softlab:~$ ${trimmed}` }, ...action.lines])
  }

  return (
    <WorkspaceDialog
      slug="macbook / dev_terminal"
      title={vi ? 'Developer Terminal' : 'Developer Terminal'}
      subtitle={vi ? 'Shell phụ trợ cho quan sát hệ thống & pipeline' : 'Auxiliary shell for workspace inspection & pipeline notes'}
      darkTerminal
    >
      <div className="ws-chip-row" aria-label={vi ? 'Lệnh nhanh' : 'Quick commands'}>
        {(['help', 'status', 'pipeline', 'models', 'python'] as const).map(cmd => (
          <button key={cmd} type="button" className="ws-chip" onClick={() => runCommand(cmd)}>
            {cmd}
          </button>
        ))}
      </div>

      <div ref={logRef} className="ws-dev-log" role="log" aria-live="polite" onClick={() => inputRef.current?.focus()}>
        {lines.map((line, i) => (
          <div key={i} className={`ws-dev-line is-${line.kind}`}>
            {line.text}
          </div>
        ))}
      </div>

      <form
        className="ws-dev-form"
        onSubmit={e => {
          e.preventDefault()
          runCommand(input)
        }}
      >
        <span className="object-tooltip-prefix" aria-hidden="true">macbook@softlab:~$</span>
        <input
          ref={inputRef}
          type="text"
          className="ws-dev-input"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder={vi ? 'nhập lệnh (help, status, python...)' : 'enter command (help, status, python...)'}
          aria-label={vi ? 'Dòng lệnh Developer Terminal' : 'Developer Terminal command input'}
          autoComplete="off"
          spellCheck={false}
          onKeyDown={e => {
            if (e.key === 'Tab') {
              e.preventDefault()
              const match = autocompleteDevCommand(input)
              if (match) setInput(match)
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              const next = Math.min(history.length - 1, historyIndex + 1)
              if (next >= 0 && history[next]) {
                setHistoryIndex(next)
                setInput(history[next])
              }
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              const next = historyIndex - 1
              setHistoryIndex(next)
              setInput(next >= 0 && history[next] ? history[next] : '')
            }
          }}
        />
      </form>

      <div className="ws-muted" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span>{vi ? `Whitelist: ${DEV_TERMINAL_COMMANDS.join(', ')}` : `Commands: ${DEV_TERMINAL_COMMANDS.join(', ')}`}</span>
        <span>crafted by casablanca.</span>
      </div>
    </WorkspaceDialog>
  )
}
