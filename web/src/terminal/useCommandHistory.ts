import { useCallback, useRef, useState } from 'react'

const MAX_HISTORY = 40

export function useCommandHistory() {
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const draftRef = useRef('')

  const pushCommand = useCallback((rawCommand: string) => {
    const trimmed = rawCommand.trim()
    if (!trimmed) return
    setHistory(prev => [...prev, trimmed].slice(-MAX_HISTORY))
    setHistoryIndex(-1)
    draftRef.current = ''
  }, [])

  const clearHistory = useCallback(() => {
    setHistory([])
    setHistoryIndex(-1)
    draftRef.current = ''
  }, [])

  const stepUp = useCallback(
    (currentInput: string): string | null => {
      if (history.length === 0) return null
      if (historyIndex === -1) {
        draftRef.current = currentInput
        const nextIndex = history.length - 1
        setHistoryIndex(nextIndex)
        return history[nextIndex]
      }
      const nextIndex = Math.max(0, historyIndex - 1)
      setHistoryIndex(nextIndex)
      return history[nextIndex]
    },
    [history, historyIndex],
  )

  const stepDown = useCallback((): string | null => {
    if (historyIndex === -1) return null
    if (historyIndex >= history.length - 1) {
      setHistoryIndex(-1)
      return draftRef.current
    }
    const nextIndex = historyIndex + 1
    setHistoryIndex(nextIndex)
    return history[nextIndex]
  }, [history, historyIndex])

  const resetCursor = useCallback(() => {
    setHistoryIndex(-1)
  }, [])

  return {
    history,
    pushCommand,
    clearHistory,
    stepUp,
    stepDown,
    resetCursor,
  }
}
