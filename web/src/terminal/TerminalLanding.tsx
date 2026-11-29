import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { AlertTriangle, ArrowLeft, ArrowRight, CornerDownLeft, XOctagon } from 'lucide-react'
import { useI18n } from '../i18n'
import { ROOM_REGISTRY, type RoomId } from '../rooms/registry'
import { autocompleteCommand, QUICK_TERMINAL_COMMANDS, runTerminalCommand, type TerminalLine } from './commands'
import { computeLoadingProgress, isEnteringFlow, type FlowState } from './flow'

const BOOT_DELAYS = [80, 140, 260, 520, 820, 1120, 1240, 1420, 1620, 1740, 1860, 2020, 2120, 2260]

interface TerminalLandingProps {
  flow: FlowState
  alreadyBooted: boolean
  quickReturn: boolean
  loadStep: number
  warningMask: number
  recoveryStep: number
  sceneReady: boolean
  sceneError: string | null
  fadingOut: boolean
  onBootComplete: () => void
  onOpenSelector: () => void
  onCloseSelector: () => void
  onSelectRoom: (roomId: RoomId) => void
  onSkipLoading: () => void
  onCancelEnter: () => void
  onRetryEnter: () => void
}

export function TerminalLanding({
  flow,
  alreadyBooted,
  quickReturn,
  loadStep,
  warningMask,
  recoveryStep,
  sceneReady,
  sceneError,
  fadingOut,
  onBootComplete,
  onOpenSelector,
  onCloseSelector,
  onSelectRoom,
  onSkipLoading,
  onCancelEnter,
  onRetryEnter,
}: TerminalLandingProps) {
  const { lang, setLang, t } = useI18n()
  const prefersReduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )
  const initialBootDone = alreadyBooted || prefersReduced
  const [booted, setBooted] = useState(initialBootDone)
  const [visibleBootCount, setVisibleBootCount] = useState(initialBootDone ? BOOT_DELAYS.length : 0)
  const [lines, setLines] = useState<TerminalLine[]>([])
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)

  const nextId = useRef(0)
  const pageRef = useRef<HTMLElement>(null)
  const outputRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const promptRowRef = useRef<HTMLFormElement>(null)

  const selectingRoom = flow === 'ROOM_SELECTION'
  const entering = isEnteringFlow(flow)
  const canSkipLoading =
    entering &&
    flow !== 'ACCESS_GRANTED' &&
    flow !== 'LOAD_ERROR' &&
    !(flow === 'RECOVERY' && recoveryStep >= 4)

  const makeLines = useCallback(
    (items: Omit<TerminalLine, 'id'>[]): TerminalLine[] =>
      items.map(item => ({ ...item, id: `ln-${++nextId.current}` })),
    [],
  )

  const skipBoot = useCallback(() => {
    setVisibleBootCount(BOOT_DELAYS.length)
    setBooted(true)
    onBootComplete()
  }, [onBootComplete])

  // Initial terminal boot sequence (~2.26s)
  useEffect(() => {
    if (booted) {
      onBootComplete()
      return
    }
    const timers = BOOT_DELAYS.map((delayMs, idx) =>
      window.setTimeout(() => {
        setVisibleBootCount(idx + 1)
        if (idx === BOOT_DELAYS.length - 1) {
          setBooted(true)
          onBootComplete()
        }
      }, delayMs),
    )
    return () => timers.forEach(id => window.clearTimeout(id))
  }, [booted, onBootComplete])

  // Auto-scroll terminal log cleanly as state progresses.
  useEffect(() => {
    const el = outputRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [visibleBootCount, lines, booted, flow, loadStep, recoveryStep, sceneError])

  const [keyboardOpen, setKeyboardOpen] = useState(false)

  // Track iOS/Android visualViewport height & offsetTop so Safari & Instagram WebView never push or clip Terminal.
  useEffect(() => {
    const vv = window.visualViewport
    const page = pageRef.current
    if (!vv || !page) return
    const syncViewport = () => {
      const h = Math.round(vv.height)
      const top = Math.max(0, Math.round(vv.offsetTop))
      const kbd = window.innerHeight - vv.height > 120
      page.style.setProperty('--vv-height', `${h}px`)
      page.style.setProperty('--vv-top', `${top}px`)
      setKeyboardOpen(kbd)
      if (kbd && document.activeElement === inputRef.current) {
        window.requestAnimationFrame(() => {
          const out = outputRef.current
          if (out) out.scrollTop = out.scrollHeight
        })
      }
    }
    syncViewport()
    vv.addEventListener('resize', syncViewport)
    vv.addEventListener('scroll', syncViewport)
    return () => {
      vv.removeEventListener('resize', syncViewport)
      vv.removeEventListener('scroll', syncViewport)
      page.style.removeProperty('--vv-height')
      page.style.removeProperty('--vv-top')
    }
  }, [])

  // Dismiss mobile virtual keyboard cleanly whenever transitioning to room entry.
  useEffect(() => {
    if (!entering) return
    inputRef.current?.blur()
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }, [entering])

  // Keyboard skip for boot or loading sequence
  useEffect(() => {
    if (booted && !canSkipLoading) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!booted && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
        e.preventDefault()
        skipBoot()
      } else if (canSkipLoading && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
        e.preventDefault()
        onSkipLoading()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [booted, canSkipLoading, skipBoot, onSkipLoading])

  // Shortcut key '1' or 'Escape' in room selection mode
  useEffect(() => {
    if (!selectingRoom) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseSelector()
        return
      }
      if (e.key === '1' && document.activeElement !== inputRef.current) {
        e.preventDefault()
        onSelectRoom('node_01')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectingRoom, onCloseSelector, onSelectRoom])

  // Focus input on desktop only after boot, never automatically on touch screens
  useEffect(() => {
    if (!booted || entering) return
    if (!window.matchMedia('(pointer: coarse)').matches) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [booted, entering, selectingRoom])

  const execute = useCallback((rawValue: string) => {
    const trimmed = rawValue.trim()
    const promptEcho: Omit<TerminalLine, 'id'> = { text: `guest@softlab:~$ ${rawValue}`, tone: 'muted' }
    const result = runTerminalCommand(rawValue, lang, selectingRoom)

    if (trimmed) {
      setHistory(prev => [trimmed, ...prev.filter(item => item !== trimmed)].slice(0, 30))
      setHistoryIndex(-1)
    }

    if (result.kind === 'clear') {
      setVisibleBootCount(0)
      setLines([])
      setInput('')
      return
    }

    if (result.kind === 'room-selector') {
      inputRef.current?.blur()
      setLines(prev => [...prev, ...makeLines([promptEcho])])
      onOpenSelector()
      setInput('')
      return
    }

    if (result.kind === 'back') {
      setLines(prev => [...prev, ...makeLines([promptEcho])])
      onCloseSelector()
      setInput('')
      return
    }

    if (result.kind === 'set-lang') {
      setLang(result.lang)
      setLines(prev => [...prev, ...makeLines([promptEcho, ...result.lines])])
      setInput('')
      return
    }

    if (result.kind === 'enter') {
      inputRef.current?.blur()
      setLines(prev => [...prev, ...makeLines([promptEcho])])
      setInput('')
      onSelectRoom(result.roomId)
      return
    }

    setLines(prev => [...prev, ...makeLines([promptEcho, ...result.lines])])
    setInput('')
  }, [lang, selectingRoom, makeLines, onOpenSelector, onCloseSelector, setLang, onSelectRoom])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!booted) {
      skipBoot()
      return
    }
    execute(input)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      setInput(prev => autocompleteCommand(prev))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!history.length) return
      const next = Math.min(history.length - 1, historyIndex + 1)
      setHistoryIndex(next)
      setInput(history[next])
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (historyIndex <= 0) {
        setHistoryIndex(-1)
        setInput('')
      } else {
        const next = historyIndex - 1
        setHistoryIndex(next)
        setInput(history[next])
      }
    }
  }

  const renderedBoot = t.terminal.bootLines.slice(0, visibleBootCount)
  const progressPercent = computeLoadingProgress(flow, loadStep, recoveryStep, sceneReady)
  const filledBars = Math.round(progressPercent / 5)
  const progressBar = `[${'█'.repeat(filledBars)}${'░'.repeat(20 - filledBars)}] ${progressPercent}%`

  return (
    <main ref={pageRef} className={`terminal-page ${fadingOut ? 'is-fading-out' : ''} ${keyboardOpen ? 'is-kbd-open' : ''}`}>
      <div className="terminal-shell">
        <header className="terminal-header">
          <div className="terminal-brand">
            <span className="brand-mark" aria-hidden="true">&gt;_</span>
            <h1 className="brand-title">softlab</h1>
          </div>
          <div className="terminal-header-right">
            <span className="terminal-meta">{t.brandSlogan}</span>
            <div className="lang-switch" role="group" aria-label="Language">
              <button
                type="button"
                className="lang-btn"
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}
              >
                en
              </button>
              <button
                type="button"
                className="lang-btn"
                aria-pressed={lang === 'vi'}
                onClick={() => setLang('vi')}
              >
                vi
              </button>
            </div>
          </div>
        </header>

        <section
          className="terminal-window"
          aria-label="softlab interactive terminal"
          onClick={() => {
            if (!booted) skipBoot()
            else if (canSkipLoading) onSkipLoading()
            else if (!entering && !window.matchMedia('(pointer: coarse)').matches) {
              inputRef.current?.focus({ preventScroll: true })
            }
          }}
        >
          <div className="terminal-chrome">
            <span className="terminal-dots" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span className="terminal-path">guest@softlab: ~</span>
            {!booted ? (
              <button type="button" className="terminal-skip" onClick={e => { e.stopPropagation(); skipBoot() }}>
                {t.terminal.skip}
              </button>
            ) : canSkipLoading ? (
              <button type="button" className="terminal-skip" onClick={e => { e.stopPropagation(); onSkipLoading() }}>
                {t.terminal.skip}
              </button>
            ) : (
              <span className="terminal-ready">{t.terminal.ready}</span>
            )}
          </div>

          <div className="terminal-body" ref={outputRef}>
            {renderedBoot.map((line, i) => (
              <p key={`boot-${i}`} className={`term-line ${lineToneClass(line, i)}`}>
                {line ? renderLineTokens(line) : '\u00A0'}
              </p>
            ))}

            {lines.map(line => (
              <p key={line.id} className={`term-line ${line.tone ? `tone-${line.tone}` : ''}`}>
                {line.text ? renderLineTokens(line.text) : '\u00A0'}
              </p>
            ))}

            {selectingRoom && (
              <div className="room-selector-block" onClick={e => e.stopPropagation()}>
                <p className="term-line tone-sand">{t.terminal.availableRoomsTitle}</p>
                <div className="room-cards">
                  {ROOM_REGISTRY.map(room => (
                    <button
                      key={room.id}
                      type="button"
                      className="room-card"
                      onClick={() => onSelectRoom(room.id)}
                    >
                      <div className="room-card-head">
                        <strong>{room.shortPath}</strong>
                        <span className="room-badge">{t.terminal.availableBadge}</span>
                      </div>
                      <span className="room-card-desc">
                        {lang === 'vi' ? t.room.description : room.description}
                      </span>
                      <span className="room-card-caps">{t.room.capabilities}</span>
                    </button>
                  ))}
                </div>
                <p className="term-line tone-muted">{t.terminal.selectRoomPrompt}</p>
              </div>
            )}

            {entering && (
              <div className="loading-sequence" role="status">
                {!quickReturn ? (
                  <>
                    {t.terminal.loadingSteps.slice(0, loadStep).map((step, i) => (
                      <p key={`load-${i}`} className="term-line tone-muted">{step}</p>
                    ))}
                    <p className="term-line tone-sand loading-bar-line">{progressBar}</p>
                    {recoveryStep >= 1 && (
                      <p className="term-line tone-muted">{t.terminal.recoveryCommand}</p>
                    )}
                    {t.terminal.recoveryOk.slice(0, Math.max(0, recoveryStep - 1)).map((line, i) => (
                      <p key={`rec-${i}`} className="term-line tone-sage">{renderLineTokens(line)}</p>
                    ))}
                  </>
                ) : (
                  <p className="term-line tone-muted loading-bar-line">{progressBar}</p>
                )}

                {flow === 'ACCESS_GRANTED' && (
                  <p className="term-line access-granted-line">{t.terminal.accessGranted}</p>
                )}

                {flow === 'LOAD_ERROR' && (
                  <div className="term-error-box" onClick={e => e.stopPropagation()}>
                    <p className="term-line tone-error">{t.terminal.loadErrorTitle}</p>
                    <p className="term-line tone-muted">{sceneError || t.terminal.loadErrorHint}</p>
                    <div className="term-error-actions">
                      <button type="button" className="button primary" onClick={onRetryEnter}>
                        {t.terminal.retryBtn}
                      </button>
                      <button type="button" className="button" onClick={onCancelEnter}>
                        {t.terminal.backBtn}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!booted && (
              <p className="term-line tone-muted">
                <span className="blink-cursor" aria-hidden="true">_</span>
              </p>
            )}

            {booted && !entering && (
              <form ref={promptRowRef} className="terminal-prompt-row" onSubmit={onSubmit}>
                <label htmlFor="terminal-cmd" className="prompt-prefix">guest@softlab:~$</label>
                <span className="prompt-input-wrap">
                  <input
                    id="terminal-cmd"
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onFocus={() => {
                      window.setTimeout(() => {
                        const out = outputRef.current
                        if (out) out.scrollTop = out.scrollHeight
                      }, 150)
                    }}
                    onKeyDown={onKeyDown}
                    placeholder={selectingRoom ? t.terminal.selectRoomPlaceholder : t.terminal.promptPlaceholder}
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="send"
                    aria-label="Terminal command input"
                  />
                  {!input && <span className="blink-cursor input-cursor" aria-hidden="true">_</span>}
                </span>
                <button
                  type="submit"
                  className="terminal-send-btn"
                  aria-label={lang === 'vi' ? 'Gửi lệnh' : 'Send command'}
                  title={lang === 'vi' ? 'Gửi lệnh' : 'Send command'}
                >
                  <CornerDownLeft size={14} aria-hidden="true" />
                  <span>{lang === 'vi' ? 'Gửi' : 'Run'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="terminal-footer" onClick={e => e.stopPropagation()}>
            <div className="quick-commands" role="group" aria-label="Quick commands">
              {QUICK_TERMINAL_COMMANDS.map(cmd => (
                <button
                  key={cmd}
                  type="button"
                  className="chip-btn"
                  disabled={entering}
                  onClick={() => {
                    if (!booted) skipBoot()
                    execute(cmd)
                  }}
                >
                  {cmd}
                </button>
              ))}
            </div>

            {selectingRoom ? (
              <button
                type="button"
                className="button enter-node-btn"
                onClick={onCloseSelector}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>{t.terminal.backBtn}</span>
              </button>
            ) : (
              <button
                type="button"
                className="button primary enter-node-btn"
                disabled={entering}
                onClick={() => {
                  if (!booted) skipBoot()
                  onOpenSelector()
                }}
              >
                <span>{t.terminal.enterroomBtn}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </section>
        <aside className="terminal-guide" aria-label="How to enter room">
          <p className="terminal-guide-row">
            <span className="terminal-guide-lang">VI</span>
            <span>
              Nhập <code>enterroom</code> (hoặc bấm <strong>enterroom</strong>) → chọn{' '}
              <code>01 / vision</code> để vào phòng 3D.
            </span>
          </p>
          <p className="terminal-guide-row">
            <span className="terminal-guide-lang">EN</span>
            <span>
              Type <code>enterroom</code> (or tap <strong>enterroom</strong>) → select{' '}
              <code>01 / vision</code> to enter the 3D room.
            </span>
          </p>
        </aside>
        <footer className="terminal-credit">
          <span className="credit-mark">crafted by casablanca.</span>
        </footer>
      </div>

      {flow === 'SIMULATED_WARNINGS' && warningMask > 0 && (
        <div className="sim-warnings-layer" aria-hidden="true">
          {t.terminal.warnings.map((warn, idx) => {
            const visible = (warningMask & (1 << idx)) !== 0
            return (
              <div
                key={warn.code}
                className={`sim-dialog sim-${warn.kind} sim-pos-${idx} ${visible ? 'is-visible' : ''}`}
              >
                <div className="sim-dialog-bar">
                  <span className="sim-dialog-code">
                    {warn.kind === 'error'
                      ? <XOctagon size={12} aria-hidden="true" />
                      : <AlertTriangle size={12} aria-hidden="true" />}
                    {warn.code}
                  </span>
                  <span className="sim-dialog-x">×</span>
                </div>
                <div className="sim-dialog-body">
                  <strong>{warn.title}</strong>
                  <p>{warn.body}</p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </main>
  )
}

function lineToneClass(line: string, index: number) {
  if (index === 0 || line === 'available nodes:' || line === 'các node hiện có:') return 'tone-sand'
  if (line.startsWith('[ OK ]') || line.startsWith('└──')) return 'tone-sage'
  if (line.startsWith('>') || line.startsWith('type ') || line.startsWith('nhập ') || line.startsWith('a little') || line.startsWith('một góc')) {
    return 'tone-muted'
  }
  return ''
}

function renderLineTokens(text: string) {
  if (text.startsWith('[ OK ]')) {
    return (
      <>
        <span className="status-ok">[ OK ]</span>
        <span>{text.slice(6)}</span>
      </>
    )
  }
  return text
}
