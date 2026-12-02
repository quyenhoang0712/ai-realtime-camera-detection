import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { CornerDownLeft, ArrowLeft, ArrowRight, Volume2, VolumeX, FastForward } from 'lucide-react'
import { useI18n } from '../i18n'
import { isRoomAvailable, ROOM_REGISTRY, type RoomId } from '../rooms/registry'
import {
  autocompleteCommand,
  getInlineSuggestion,
  QUICK_TERMINAL_COMMANDS,
  runTerminalCommand,
  type TerminalLine,
} from './commands'
import { BOOT_STEP_DELAYS_MS, SOFTLAB_ASCII_LOGO } from './TerminalBoot'
import { useCommandHistory } from './useCommandHistory'
import { softlabSound } from './sound'
import type { FloodLogEntry } from '../transition/ErrorFlood'
import { computeGlitchFrame, corruptLineText } from '../transition/GlitchEffect'
import { isTransitionRunning, type TransitionPhase } from '../transition/types'

export interface TerminalWindowProps {
  phase: TransitionPhase
  selectingRoom: boolean
  alreadyBooted: boolean
  soundEnabled: boolean
  floodLogs: readonly FloodLogEntry[]
  glitchProgress: number
  glitchTick: number
  voxelReady: boolean
  sceneError: string | null
  windowRef: RefObject<HTMLElement | null>
  bodyRef: RefObject<HTMLDivElement | null>
  onBootComplete: () => void
  onToggleSound: () => void
  onOpenSelector: () => void
  onCloseSelector: () => void
  onSelectRoom: (roomId: RoomId) => void
  onSkipTransition: () => void
  onCancelEnter: () => void
  onRetryEnter: () => void
}

export function TerminalWindow({
  phase,
  selectingRoom,
  alreadyBooted,
  soundEnabled,
  floodLogs,
  glitchProgress,
  glitchTick,
  voxelReady,
  sceneError,
  windowRef,
  bodyRef,
  onBootComplete,
  onToggleSound,
  onOpenSelector,
  onCloseSelector,
  onSelectRoom,
  onSkipTransition,
  onCancelEnter,
  onRetryEnter,
}: TerminalWindowProps) {
  const { lang, setLang, t } = useI18n()
  const prefersReduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )
  const initialBootDone = alreadyBooted || prefersReduced
  const [booted, setBooted] = useState(initialBootDone)
  const [visibleBootCount, setVisibleBootCount] = useState(
    initialBootDone ? BOOT_STEP_DELAYS_MS.length : 0,
  )
  const [lines, setLines] = useState<TerminalLine[]>([])
  const [input, setInput] = useState('')
  const [keyboardOpen, setKeyboardOpen] = useState(false)

  const { history, pushCommand, stepUp, stepDown, resetCursor } = useCommandHistory()

  const nextId = useRef(0)
  const pageRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const transitioning = isTransitionRunning(phase)
  const isFailed = phase === 'failed'
  const isLocked = transitioning || isFailed
  const isGlitching = phase === 'glitch'
  const isCollapsingOrReveal = phase === 'collapse' || phase === 'reveal' || phase === 'completed'

  const makeLines = useCallback(
    (items: Omit<TerminalLine, 'id'>[]): TerminalLine[] =>
      items.map(item => ({ ...item, id: `ln-${++nextId.current}` })),
    [],
  )

  const skipBoot = useCallback(() => {
    setVisibleBootCount(BOOT_STEP_DELAYS_MS.length)
    setBooted(true)
    onBootComplete()
  }, [onBootComplete])

  // Fast staggered boot on first visit.
  useEffect(() => {
    if (booted) {
      onBootComplete()
      return
    }
    const timers = BOOT_STEP_DELAYS_MS.map((delayMs, idx) =>
      window.setTimeout(() => {
        setVisibleBootCount(idx + 1)
        if (idx === BOOT_STEP_DELAYS_MS.length - 1) {
          setBooted(true)
          onBootComplete()
        }
      }, delayMs),
    )
    return () => timers.forEach(id => window.clearTimeout(id))
  }, [booted, onBootComplete])

  // Auto-scroll terminal log cleanly as boot, command output, or overload flood updates.
  useEffect(() => {
    const el = bodyRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [bodyRef, visibleBootCount, lines, booted, selectingRoom, floodLogs.length, phase, sceneError])

  // Visual Viewport API tracking for iOS Safari, Android Chrome, and Instagram In-App Browser.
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
          const out = bodyRef.current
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
  }, [bodyRef])

  // Dismiss mobile virtual keyboard immediately whenever room entry transition begins.
  useEffect(() => {
    if (!transitioning) return
    inputRef.current?.blur()
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }, [transitioning])

  // Keyboard skip during boot or active transition.
  useEffect(() => {
    if (booted && !transitioning) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!booted && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
        e.preventDefault()
        skipBoot()
      } else if (transitioning && (e.key === 'Escape' || e.key === ' ')) {
        e.preventDefault()
        onSkipTransition()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [booted, transitioning, skipBoot, onSkipTransition])

  // Shortcut key '1' or 'Escape' in room selector mode.
  useEffect(() => {
    if (!selectingRoom || isLocked) return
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
  }, [selectingRoom, isLocked, onCloseSelector, onSelectRoom])

  // Focus input automatically on desktop only; never force-open virtual keyboard on touch devices.
  useEffect(() => {
    if (!booted || isLocked) return
    if (!window.matchMedia('(pointer: coarse)').matches) {
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [booted, isLocked, selectingRoom])

  const execute = useCallback(
    (rawValue: string) => {
      if (isLocked) return
      const trimmed = rawValue.trim()
      const promptEcho: Omit<TerminalLine, 'id'> = {
        text: `guest@softlab:~$ ${rawValue}`,
        tone: 'muted',
      }
      const nextHistory = trimmed ? [...history, trimmed] : history
      const result = runTerminalCommand(rawValue, lang, selectingRoom, nextHistory)

      if (trimmed) {
        pushCommand(trimmed)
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
    },
    [
      isLocked,
      history,
      lang,
      selectingRoom,
      pushCommand,
      makeLines,
      onOpenSelector,
      onCloseSelector,
      setLang,
      onSelectRoom,
    ],
  )

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!booted) {
      skipBoot()
      return
    }
    execute(input)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // IME safety: never submit while composing Vietnamese Telex/VNI or CJK input.
      if (e.nativeEvent.isComposing || e.keyCode === 229) {
        e.preventDefault()
        return
      }
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const next = autocompleteCommand(input)
      if (next !== input) {
        setInput(next)
        resetCursor()
      }
      return
    }
    if (e.key === 'ArrowRight') {
      const el = e.currentTarget
      const atEnd = el.selectionStart === input.length && el.selectionEnd === input.length
      if (atEnd && suggestion) {
        e.preventDefault()
        setInput(autocompleteCommand(input))
        resetCursor()
      }
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      const prev = stepUp(input)
      if (prev !== null) setInput(prev)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const next = stepDown()
      if (next !== null) setInput(next)
      return
    }
    if (e.key.length === 1 && soundEnabled) {
      softlabSound.playKeystroke()
    }
  }

  const suggestion = useMemo(() => getInlineSuggestion(input), [input])
  const renderedBoot = t.terminal.bootLines.slice(0, visibleBootCount)
  const glitchFrame = useMemo(
    () => (isGlitching ? computeGlitchFrame(glitchProgress, glitchTick) : null),
    [isGlitching, glitchProgress, glitchTick],
  )

  const windowStyle = useMemo<CSSProperties | undefined>(() => {
    if (!glitchFrame) return undefined
    return {
      transform: `translate3d(${glitchFrame.jitterX}px, ${glitchFrame.jitterY}px, 0) skewX(${glitchFrame.skewX}deg)`,
      '--glitch-chroma': `${glitchFrame.chromaPx}px`,
      '--glitch-slice': `${glitchFrame.sliceOffsetPx}px`,
    } as CSSProperties
  }, [glitchFrame])

  const statusText = useMemo(() => {
    if (phase === 'connecting') return t.terminal.connecting
    if (phase === 'overload' || phase === 'glitch') return t.terminal.overload
    if (phase === 'collapse') return t.terminal.collapsing
    if (phase === 'reveal') return t.terminal.revealing
    if (phase === 'failed') return 'error'
    return t.terminal.connectedReady
  }, [phase, t])

  const statusClass =
    phase === 'overload' || phase === 'glitch' || phase === 'failed'
      ? 'is-critical'
      : phase === 'connecting' || phase === 'collapse' || phase === 'reveal'
        ? 'is-amber'
        : 'is-ready'

  const hideWindowForVoxels = isCollapsingOrReveal && voxelReady

  return (
    <main
      ref={pageRef}
      className={[
        'terminal-page',
        keyboardOpen ? 'is-kbd-open' : '',
        isCollapsingOrReveal ? 'is-collapsing' : '',
        phase === 'reveal' || phase === 'completed' ? 'is-revealing' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="terminal-backdrop" aria-hidden="true" />

      <div className="terminal-shell">
        <section
          ref={windowRef}
          style={windowStyle}
          className={[
            'terminal-window',
            isGlitching ? 'is-glitching' : '',
            phase === 'overload' ? 'is-overloading' : '',
            hideWindowForVoxels ? 'is-voxel-captured' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-label="softlab interactive terminal"
          aria-hidden={hideWindowForVoxels}
          onClick={() => {
            if (!booted) skipBoot()
            else if (!isLocked && !window.matchMedia('(pointer: coarse)').matches) {
              inputRef.current?.focus({ preventScroll: true })
            }
          }}
        >
          {/* Title bar */}
          <div className="terminal-chrome">
            <div className="terminal-chrome-left">
              <span className="terminal-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="terminal-session-title">guest@softlab</span>
            </div>

            <div className="terminal-chrome-right" onClick={e => e.stopPropagation()}>
              <span className={`terminal-status ${statusClass}`}>
                <span className="status-dot" aria-hidden="true" />
                <span>{statusText}</span>
              </span>

              <button
                type="button"
                className="term-ctrl-btn"
                aria-pressed={soundEnabled}
                aria-label={soundEnabled ? t.terminal.soundOn : t.terminal.soundOff}
                title={soundEnabled ? t.terminal.soundOn : t.terminal.soundOff}
                onClick={onToggleSound}
              >
                {soundEnabled ? <Volume2 size={13} aria-hidden="true" /> : <VolumeX size={13} aria-hidden="true" />}
              </button>

              <div className="lang-switch" role="group" aria-label="Language">
                <button
                  type="button"
                  className="lang-btn"
                  aria-pressed={lang === 'en'}
                  disabled={isLocked}
                  onClick={() => setLang('en')}
                >
                  en
                </button>
                <button
                  type="button"
                  className="lang-btn"
                  aria-pressed={lang === 'vi'}
                  disabled={isLocked}
                  onClick={() => setLang('vi')}
                >
                  vi
                </button>
              </div>

              {!booted && (
                <button type="button" className="terminal-skip" onClick={skipBoot}>
                  {t.terminal.skip}
                </button>
              )}
            </div>
          </div>

          {/* Scrollable terminal body */}
          <div className="terminal-body" ref={bodyRef}>
            <div className="ascii-banner" aria-label="SOFTLAB">
              <pre className="ascii-logo" aria-hidden="true">
                {SOFTLAB_ASCII_LOGO.join('\n')}
              </pre>
            </div>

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

            {selectingRoom && !isLocked && (
              <div className="room-selector-block" onClick={e => e.stopPropagation()}>
                <p className="term-line tone-sand">{t.terminal.availableRoomsTitle}</p>
                <div className="room-cards">
                  {ROOM_REGISTRY.map(room => {
                    const available = isRoomAvailable(room)
                    return (
                      <button
                        key={room.id}
                        type="button"
                        className={`room-card ${available ? '' : 'is-offline'}`}
                        disabled={!available}
                        onClick={() => {
                          if (available) onSelectRoom(room.id)
                        }}
                      >
                        <div className="room-card-head">
                          <strong>{room.shortPath}</strong>
                          <span className={`room-badge ${available ? '' : 'is-offline'}`}>
                            {available ? t.terminal.availableBadge : t.terminal.offlineBadge}
                          </span>
                        </div>
                        <span className="room-card-desc">{room.description[lang]}</span>
                        {room.capabilities.length > 0 && (
                          <span className="room-card-caps">{t.room.capabilities}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
                <p className="term-line tone-muted">{t.terminal.selectRoomPrompt}</p>
              </div>
            )}

            {/* Simulated overload & fatal crash logs */}
            {floodLogs.length > 0 && (
              <div className="flood-log-stream" role="status" aria-live="polite">
                {floodLogs.map((entry, idx) => {
                  const shouldGlitch = isGlitching && idx >= Math.max(0, floodLogs.length - 14)
                  const displayMsg = shouldGlitch
                    ? corruptLineText(entry.message, glitchProgress, glitchTick, idx + 1)
                    : entry.message
                  const sliceShift =
                    isGlitching && idx % 5 === glitchTick % 5
                      ? { transform: `translateX(${((idx % 3) - 1) * (glitchFrame?.sliceOffsetPx ?? 2)}px)` }
                      : undefined
                  return (
                    <p
                      key={entry.id}
                      style={sliceShift}
                      className={`term-line flood-line level-${entry.level}`}
                    >
                      <span className={`status-tag tag-${entry.level}`}>{entry.tag}</span>
                      <span> {displayMsg}</span>
                    </p>
                  )
                })}
              </div>
            )}

            {isFailed && (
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

            {!booted && (
              <p className="term-line tone-muted">
                <span className="cursor-block blink-cursor" aria-hidden="true" />
              </p>
            )}

            {booted && !isLocked && (
              <form className="terminal-prompt-row" onSubmit={onSubmit}>
                <label htmlFor="terminal-cmd" className="prompt-prefix">
                  guest@softlab:~$
                </label>
                <span className="prompt-input-wrap">
                  <span className="prompt-mirror" aria-hidden="true">
                    <span className="mirror-typed">{input}</span>
                    {suggestion && <span className="mirror-suggestion">{suggestion}</span>}
                    <span className="cursor-block blink-cursor" />
                  </span>
                  <input
                    id="terminal-cmd"
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={e => {
                      setInput(e.target.value)
                      resetCursor()
                    }}
                    onFocus={() => {
                      window.setTimeout(() => {
                        const out = bodyRef.current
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
                </span>
                <button
                  type="submit"
                  className="terminal-send-btn"
                  aria-label={lang === 'vi' ? 'Chạy lệnh' : 'Run command'}
                  title={lang === 'vi' ? 'Chạy lệnh' : 'Run command'}
                >
                  <CornerDownLeft size={14} aria-hidden="true" />
                  <span>{lang === 'vi' ? 'Chạy' : 'Run'}</span>
                </button>
              </form>
            )}
          </div>

          {/* Quick command bar + single primary action */}
          <div className="terminal-footer" onClick={e => e.stopPropagation()}>
            <div className="quick-commands" role="region" aria-label="Quick commands">
              {QUICK_TERMINAL_COMMANDS.filter(cmd => cmd !== 'enterroom').map(cmd => (
                <button
                  key={cmd}
                  type="button"
                  className="chip-btn"
                  disabled={isLocked}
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
                disabled={isLocked}
                onClick={onCloseSelector}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>{t.terminal.backBtn}</span>
              </button>
            ) : (
              <button
                type="button"
                className="button primary enter-node-btn"
                disabled={isLocked}
                onClick={() => {
                  if (!booted) skipBoot()
                  execute('joinroom 01')
                }}
              >
                <span>{t.terminal.joinPrimaryBtn}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Session bar */}
          <div className="terminal-session-bar">
            <span className="session-info">
              session: guest@softlab · node_01: online
            </span>
            <span className="credit-mark">crafted by casablanca.</span>
          </div>
        </section>
      </div>

      {transitioning && (
        <button
          type="button"
          className="transition-skip-pill"
          onClick={onSkipTransition}
          aria-label={t.terminal.skip}
        >
          <FastForward size={13} aria-hidden="true" />
          <span>{t.terminal.skip}</span>
        </button>
      )}
    </main>
  )
}

function lineToneClass(line: string, index: number) {
  if (index === 0 || line === 'available nodes:' || line === 'các node hiện có:') {
    return 'tone-sand'
  }
  if (line.startsWith('[ OK ]') || line.startsWith('├──')) return 'tone-sage'
  if (line.startsWith('└──')) return 'tone-muted'
  if (line.startsWith('>') || line.startsWith('type ') || line.startsWith('nhập ') || line.startsWith('welcome') || line.startsWith('chào mừng')) {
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
  if (text.startsWith('[ OFFLINE ]')) {
    return (
      <>
        <span className="status-amber">[ OFFLINE ]</span>
        <span>{text.slice(11)}</span>
      </>
    )
  }
  return text
}
