import { getDictionary, type Lang } from '../i18n'
import { ROOM_REGISTRY, resolveRoomTarget, type RoomId } from '../rooms/registry'

export type TerminalTone = 'default' | 'muted' | 'sage' | 'sand' | 'error'

export interface TerminalLine {
  id: string
  text: string
  tone?: TerminalTone
}

export type CommandResult =
  | { kind: 'output'; lines: Omit<TerminalLine, 'id'>[] }
  | { kind: 'clear' }
  | { kind: 'room-selector' }
  | { kind: 'back' }
  | { kind: 'set-lang'; lang: Lang; lines: Omit<TerminalLine, 'id'>[] }
  | { kind: 'enter'; roomId: RoomId; lines: Omit<TerminalLine, 'id'>[] }

export const TOP_LEVEL_COMMANDS = [
  'help',
  'about',
  'ls',
  'enterroom',
  'enter',
  'lang',
  'language',
  'back',
  'clear',
  'whoami',
  'date',
  'exit',
  'secret',
] as const

export const QUICK_TERMINAL_COMMANDS: readonly (typeof TOP_LEVEL_COMMANDS)[number][] = [
  'help',
  'enterroom',
  'ls',
  'about',
  'clear',
  'lang',
  'whoami',
  'date',
]

export function autocompleteCommand(raw: string): string {
  const trimmed = raw.trimStart().toLowerCase()
  if (!trimmed) return raw

  if (trimmed.startsWith('enterroom ')) {
    const arg = trimmed.slice(10)
    const match = ROOM_REGISTRY.find(
      room => room.slug.startsWith(arg) || room.code.startsWith(arg) || room.id.startsWith(arg),
    )
    return match ? `enterroom ${match.slug}` : raw
  }

  if (trimmed.startsWith('enter ')) {
    const arg = trimmed.slice(6)
    const match = ROOM_REGISTRY.find(
      room => room.slug.startsWith(arg) || room.code.startsWith(arg) || room.id.startsWith(arg),
    )
    return match ? `enter ${match.slug}` : raw
  }

  if (trimmed.startsWith('lang ')) {
    const arg = trimmed.slice(5)
    if ('vi'.startsWith(arg)) return 'lang vi'
    if ('en'.startsWith(arg)) return 'lang en'
    return raw
  }

  const match = TOP_LEVEL_COMMANDS.find(cmd => cmd.startsWith(trimmed))
  if (!match) return raw
  if (match === 'enter' && trimmed === 'enter') return 'enter vision'
  return match
}

export function runTerminalCommand(rawInput: string, lang: Lang = 'en', selectingRoom = false): CommandResult {
  const dict = getDictionary(lang)
  const trimmed = rawInput.trim()
  if (!trimmed) {
    return { kind: 'output', lines: [] }
  }

  const parts = trimmed.split(/\s+/)
  const cmd = parts[0].toLowerCase()
  const rest = parts.slice(1).join(' ').toLowerCase()

  if (selectingRoom && cmd !== 'back' && cmd !== 'lang' && cmd !== 'language' && cmd !== 'clear' && cmd !== 'help') {
    const directRoom = cmd === 'enterroom' || cmd === 'enter'
      ? resolveRoomTarget(rest)
      : resolveRoomTarget(trimmed)
    if (directRoom) {
      return {
        kind: 'enter',
        roomId: directRoom.id,
        lines: [],
      }
    }
  }

  switch (cmd) {
    case 'help':
      return {
        kind: 'output',
        lines: [
          { text: dict.terminal.helpHeader, tone: 'sand' },
          ...dict.terminal.helpCommands.map(([name, desc]) => ({
            text: `  ${name.padEnd(16, ' ')}${desc}`,
          })),
        ],
      }

    case 'about':
      return {
        kind: 'output',
        lines: dict.terminal.aboutLines.map((text, idx) => ({
          text,
          tone: idx === 0 ? ('sand' as const) : ('default' as const),
        })),
      }

    case 'ls':
      return {
        kind: 'output',
        lines: [
          { text: dict.terminal.lsHeader, tone: 'sand' },
          ...ROOM_REGISTRY.map(room => ({
            text: `└── ${room.path} — ${idxDescription(lang, room.description)} [${room.status}]`,
            tone: 'sage' as const,
          })),
        ],
      }

    case 'enterroom': {
      if (!rest) {
        return { kind: 'room-selector' }
      }
      const room = resolveRoomTarget(rest)
      if (!room) {
        return {
          kind: 'output',
          lines: [{ text: dict.terminal.nodeNotFound(rest), tone: 'error' }],
        }
      }
      return { kind: 'enter', roomId: room.id, lines: [] }
    }

    case 'enter': {
      const room = resolveRoomTarget(rest)
      if (!room) {
        return {
          kind: 'output',
          lines: [{ text: dict.terminal.nodeNotFound(rest), tone: 'error' }],
        }
      }
      return { kind: 'enter', roomId: room.id, lines: [] }
    }

    case 'back':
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

    case 'clear':
      return { kind: 'clear' }

    case 'whoami':
      return {
        kind: 'output',
        lines: [{ text: 'guest' }],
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

    case 'exit':
      if (selectingRoom) return { kind: 'back' }
      return {
        kind: 'output',
        lines: [{ text: dict.terminal.alreadyRoot, tone: 'muted' }],
      }

    case 'secret':
      return {
        kind: 'output',
        lines: dict.terminal.secretLines.map((text, idx) => ({
          text,
          tone: idx === 2 ? ('sage' as const) : ('sand' as const),
        })),
      }

    default:
      return {
        kind: 'output',
        lines: [{ text: dict.terminal.commandNotFound(trimmed), tone: 'error' }],
      }
  }
}

function idxDescription(lang: Lang, defaultDescription: string) {
  return lang === 'vi' ? getDictionary('vi').room.description : defaultDescription
}
