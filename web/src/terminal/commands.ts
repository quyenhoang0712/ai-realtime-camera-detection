import { getServiceHealth } from '../config/publicControls'
import { getSessionIdentity, SYSTEM_CONFIG } from '../config/system'
import { getDictionary, type Lang } from '../i18n'
import { autocompletePipCommand } from '../pip/commands/pipCommands'
import { formatNodesSummary, isRoomAvailable, ROOM_REGISTRY, resolveRoomTarget, type RoomId } from '../rooms/registry'

export type TerminalTone = 'default' | 'muted' | 'sage' | 'sand' | 'amber' | 'error'

export interface TerminalLine {
  id: string
  text: string
  tone?: TerminalTone
}

export type CommandResult =
  | { kind: 'output'; lines: Omit<TerminalLine, 'id'>[] }
  | { kind: 'admin' }
  | { kind: 'clear' }
  | { kind: 'room-selector' }
  | { kind: 'back' }
  | { kind: 'pip'; args: string[] }
  | { kind: 'set-lang'; lang: Lang; lines: Omit<TerminalLine, 'id'>[] }
  | { kind: 'enter'; roomId: RoomId; lines: Omit<TerminalLine, 'id'>[] }

export { TOP_LEVEL_COMMANDS } from '../config/commandNames'
import { TOP_LEVEL_COMMANDS } from '../config/commandNames'

export const QUICK_TERMINAL_COMMANDS: readonly (typeof TOP_LEVEL_COMMANDS)[number][] = [
  'help',
  'rooms',
  'ls',
  'about',
  'neofetch',
  'history',
  'clear',
  'enterroom',
]

function resolveRoomNavigation(target: string, lang: Lang, rooms: typeof ROOM_REGISTRY): CommandResult {
  const dict = getDictionary(lang)
  const room = resolveRoomTarget(target, rooms)
  if (!room) {
    return {
      kind: 'output',
      lines: [{ text: dict.terminal.nodeNotFound(target), tone: 'error' }],
    }
  }
  if (!isRoomAvailable(room)) {
    return {
      kind: 'output',
      lines: [{ text: room.implemented ? `[ OFFLINE ] ${room.shortPath} · ${lang === 'vi' ? 'tạm đóng' : 'temporarily closed'}` : dict.terminal.nodeOffline(room.shortPath), tone: 'amber' }],
    }
  }
  return { kind: 'enter', roomId: room.id, lines: [] }
}

function completeRoomArg(prefix: string, arg: string): string | null {
  const lowerArg = arg.toLowerCase()
  const candidates = ROOM_REGISTRY.flatMap(room => [
    room.slug,
    room.code,
    ...room.aliases.filter(a => !a.includes(' ') && a !== room.slug && a !== room.code),
  ])
  const match = candidates.find(candidate => candidate.startsWith(lowerArg))
  return match ? `${prefix} ${match}` : null
}

export function autocompleteCommand(raw: string): string {
  const trimmed = raw.trimStart().toLowerCase()
  if (!trimmed) return raw

  for (const prefix of ['joinroom', 'enterroom', 'enter', 'cd'] as const) {
    if (trimmed.startsWith(`${prefix} `)) {
      const arg = trimmed.slice(prefix.length + 1)
      return completeRoomArg(prefix, arg) ?? raw
    }
  }

  if (trimmed.startsWith('lang ')) {
    const arg = trimmed.slice(5)
    if ('vi'.startsWith(arg)) return 'lang vi'
    if ('en'.startsWith(arg)) return 'lang en'
    return raw
  }

  if (trimmed.startsWith('pip ')) {
    return autocompletePipCommand(trimmed) ?? raw
  }

  const exactMatch = TOP_LEVEL_COMMANDS.find(cmd => cmd === trimmed)
  if (exactMatch === 'enter') return 'enter workspace'
  if (exactMatch) return exactMatch

  const match = TOP_LEVEL_COMMANDS.find(cmd => cmd.startsWith(trimmed))
  return match ?? raw
}

export function getInlineSuggestion(raw: string): string {
  if (!raw || /\s$/.test(raw) && !/^(joinroom|enterroom|enter|cd|lang|pip(?:\s+\S+)*)\s$/i.test(raw)) return ''
  const completed = autocompleteCommand(raw)
  const lowerRaw = raw.trimStart().toLowerCase()
  if (completed.toLowerCase().startsWith(lowerRaw) && completed.length > lowerRaw.length) {
    return completed.slice(lowerRaw.length)
  }
  return ''
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = 0; i <= a.length; i++) dp[i][0] = i
  for (let j = 0; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
    }
  }
  return dp[a.length][b.length]
}

export function findClosestCommand(cmd: string): string | null {
  const clean = cmd.trim().toLowerCase()
  if (!clean) return null
  let best: string | null = null
  let bestDist = Infinity
  for (const candidate of TOP_LEVEL_COMMANDS) {
    if (candidate === 'secret') continue
    if (candidate.startsWith(clean)) return candidate
    const dist = levenshtein(clean, candidate)
    if (dist <= 2 && dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best
}

export function runTerminalCommand(
  rawInput: string,
  lang: Lang = 'en',
  selectingRoom = false,
  commandHistory: readonly string[] = [],
  rooms = ROOM_REGISTRY,
): CommandResult {
  const dict = getDictionary(lang)
  const trimmed = rawInput.trim()
  if (!trimmed) {
    return { kind: 'output', lines: [] }
  }

  const parts = trimmed.split(/\s+/)
  const cmd = parts[0].toLowerCase()
  if (cmd === '/admin' && SYSTEM_CONFIG.features.adminControlCenter) return { kind: 'admin' }
  const rest = parts.slice(1).join(' ').toLowerCase()

  if (
    selectingRoom &&
    cmd !== 'back' &&
    cmd !== 'lang' &&
    cmd !== 'language' &&
    cmd !== 'clear' &&
    cmd !== 'help' &&
    cmd !== 'exit'
  ) {
    const target = cmd === 'enterroom' || cmd === 'joinroom' || cmd === 'enter' || cmd === 'cd' ? rest : trimmed
    const directRoom = resolveRoomTarget(target, rooms)
    if (directRoom) {
      return resolveRoomNavigation(target, lang, rooms)
    }
  }

  switch (cmd) {
    case 'help':
      return {
        kind: 'output',
        lines: [
          { text: dict.terminal.helpHeader, tone: 'sand' },
          ...dict.terminal.helpCommands.map(([name, desc]) => ({
            text: `  ${name.padEnd(20, ' ')}${desc}`,
          })),
        ],
      }

    case 'about':
      return {
        kind: 'output',
        lines: dict.terminal.aboutLines.map((text, idx) => ({
          text,
          tone: idx === 0 ? ('sand' as const) : idx === dict.terminal.aboutLines.length - 1 ? ('muted' as const) : ('default' as const),
        })),
      }

    case 'ls':
    case 'rooms':
      return {
        kind: 'output',
        lines: [
          { text: cmd === 'rooms' ? dict.terminal.roomsHeader : dict.terminal.lsHeader, tone: 'sand' },
          ...rooms.map((room, idx) => {
            const branch = idx === rooms.length - 1 ? '└──' : '├──'
            const status = room.statusLabel[lang]
            const desc = room.description[lang]
            return {
              text: `${branch} ${room.shortPath} — ${desc} [${status}]`,
              tone: room.status === 'active' ? ('sage' as const) : ('muted' as const),
            }
          }),
        ],
      }

    case 'enterroom':
      if (!rest) {
        return { kind: 'room-selector' }
      }
      return resolveRoomNavigation(rest, lang, rooms)

    case 'joinroom':
    case 'enter':
      return resolveRoomNavigation(rest, lang, rooms)

    case 'cd': {
      if (!rest || rest === '~' || rest === '/' || rest === '..') {
        if (selectingRoom) return { kind: 'back' }
        return {
          kind: 'output',
          lines: [{ text: dict.terminal.alreadyRoot, tone: 'muted' }],
        }
      }
      return resolveRoomNavigation(rest, lang, rooms)
    }

    case 'back':
    case 'exit':
      if (selectingRoom) return { kind: 'back' }
      return {
        kind: 'output',
        lines: [{ text: dict.terminal.alreadyRoot, tone: 'muted' }],
      }

    case 'language':
    case 'lang': {
      if (!rest) {
        return {
          kind: 'output',
          lines: [
            { text: dict.terminal.langListHeader, tone: 'sand' },
            { text: `  en  English${lang === 'en' ? ' *' : ''}`, tone: lang === 'en' ? 'sage' : 'default' },
            { text: `  vi  Tiếng Việt${lang === 'vi' ? ' *' : ''}`, tone: lang === 'vi' ? 'sage' : 'default' },
            { text: dict.terminal.langUsage, tone: 'muted' },
          ],
        }
      }
      if (rest === 'vi' || rest === 'en') {
        const nextDict = getDictionary(rest)
        return {
          kind: 'set-lang',
          lang: rest,
          lines: [{ text: nextDict.terminal.langSwitched(rest), tone: 'sage' }],
        }
      }
      return {
        kind: 'output',
        lines: [{ text: dict.terminal.langUsage, tone: 'error' }],
      }
    }

    case 'history':
      if (commandHistory.length === 0) {
        return {
          kind: 'output',
          lines: [{ text: dict.terminal.historyEmpty, tone: 'muted' }],
        }
      }
      return {
        kind: 'output',
        lines: [
          { text: dict.terminal.historyHeader, tone: 'sand' },
          ...commandHistory.map((entry, idx) => ({
            text: `  ${String(idx + 1).padStart(2, '0')}  ${entry}`,
            tone: 'default' as const,
          })),
        ],
      }

    case 'neofetch':
      return {
        kind: 'output',
        lines: [
          { text: `  >_  ${SYSTEM_CONFIG.osName} v${SYSTEM_CONFIG.version}`, tone: 'sand' },
          { text: '  ─────────────────────────────', tone: 'muted' },
          { text: `  user     ${getSessionIdentity()}`, tone: 'default' },
          { text: `  env      ${SYSTEM_CONFIG.environmentName}`, tone: 'default' },
          { text: `  kernel   ${SYSTEM_CONFIG.kernelStack.join(' · ')}`, tone: 'default' },
          { text: `  nodes    ${formatNodesSummary(rooms)}`, tone: 'sage' },
          { text: `  locale   ${lang === 'vi' ? 'vi (Tiếng Việt)' : 'en (English)'}`, tone: 'default' },
          { text: `  author   ${SYSTEM_CONFIG.author}`, tone: 'amber' },
        ],
      }

    case 'clear':
      return { kind: 'clear' }

    case 'whoami':
      return {
        kind: 'output',
        lines: [{ text: getSessionIdentity() }],
      }

    case 'date':
      return {
        kind: 'output',
        lines: [
          {
            text: new Date().toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', {
              dateStyle: 'medium',
              timeStyle: 'medium',
            }),
          },
        ],
      }

    case 'status': {
      const h = getServiceHealth()
      const room01Online = rooms[0]?.status === 'active'
      const fmt = (v: string) => v
      const statusLines: Omit<TerminalLine, 'id'>[] = [
        { text: lang === 'vi' ? 'trạng thái dịch vụ softlab:' : 'softlab service status:', tone: 'sand' },
        { text: `  mode        ${h.mode}`, tone: 'default' },
        { text: `  frontend    ${fmt(h.frontend)}`, tone: 'sage' },
        { text: `  pip_ml      ${fmt(h.pipMl)} (IndexedDB · client-side)`, tone: 'sage' },
        {
          text: `  room_01     ${room01Online ? (h.database === 'online' ? 'online' : 'online (local)') : 'offline'}`,
          tone: room01Online ? 'sage' : 'amber',
        },
        { text: `  api         ${fmt(h.api)}`, tone: h.api === 'online' ? 'sage' : 'muted' },
        { text: `  database    ${fmt(h.database)}`, tone: h.database === 'online' ? 'sage' : 'muted' },
        { text: `  supabase    ${fmt(h.supabase)}`, tone: h.supabase === 'online' ? 'sage' : 'muted' },
        { text: `  analytics   ${fmt(h.analytics)}`, tone: h.analytics === 'online' ? 'sage' : 'muted' },
        {
          text: `  admin       ${h.adminAvailable ? 'available' : h.database === 'unconfigured' ? 'unavailable (configure Supabase Cloud)' : 'unavailable (cloud offline)'}`,
          tone: h.adminAvailable ? 'sage' : 'muted',
        },
      ]
      if (h.mode !== 'lite' && h.consecutiveFailures > 0) {
        statusLines.push({
          text:
            lang === 'vi'
              ? `  backoff     thử lại sau ${Math.round(h.nextRetryMs / 1000)}s (lỗi liên tiếp: ${h.consecutiveFailures}, nguyên nhân: ${h.lastErrorKind})`
              : `  backoff     next retry in ${Math.round(h.nextRetryMs / 1000)}s (failures: ${h.consecutiveFailures}, kind: ${h.lastErrorKind})`,
          tone: 'muted',
        })
      }
      return { kind: 'output', lines: statusLines }
    }

    case 'pip':
      return { kind: 'pip', args: parts.slice(1) }

    case 'secret':
      return {
        kind: 'output',
        lines: dict.terminal.secretLines.map((text, idx) => ({
          text,
          tone: idx === 2 ? ('sage' as const) : ('sand' as const),
        })),
      }

    default: {
      const suggestion = findClosestCommand(cmd)
      const lines: Omit<TerminalLine, 'id'>[] = [{ text: dict.terminal.commandNotFound(trimmed), tone: 'error' }]
      if (suggestion) {
        lines.push({ text: dict.terminal.didYouMean(suggestion), tone: 'muted' })
      }
      return { kind: 'output', lines }
    }
  }
}
