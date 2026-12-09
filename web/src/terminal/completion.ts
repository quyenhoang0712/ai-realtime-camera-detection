import { commandCategories, commandRegistry, TOP_LEVEL_COMMANDS } from '../config/commandNames'
import { ROOM_REGISTRY } from '../rooms/registry'
import { pipCompletions } from '../pip/commands/registry'
import { damerauLevenshteinDistance } from '../pip/commands/commandDistance'

const roomTargets = ROOM_REGISTRY.flatMap(room => [room.slug, room.code, ...room.aliases])
const candidates = [...new Set([
  ...TOP_LEVEL_COMMANDS,
  ...commandRegistry.map(command => command.path),
  ...commandCategories.map(category => 'help ' + category.toLowerCase()),
  'sound on', 'sound off', 'lang vi', 'lang en',
  ...['room join', 'room info', 'joinroom', 'enterroom', 'enter', 'cd']
    .flatMap(prefix => roomTargets.map(target => prefix + ' ' + target)),
  ...pipCompletions.map(command => 'pip ' + command),
])]

export function suggestCommands(raw: string): string[] {
  const query = raw.trimStart().toLowerCase().replace(/\s+/g, ' ')
  if (!query || query.length > 96) return []
  const prefixMatches = candidates.filter(candidate => candidate.startsWith(query))
  if (prefixMatches.length) return prefixMatches.slice(0, 5)

  const maxDistance = query.length <= 3 ? 1 : 2
  return candidates.filter(candidate => candidate !== 'secret' && Math.abs(candidate.length - query.length) <= maxDistance)
    .map(candidate => ({ candidate, distance: damerauLevenshteinDistance(query, candidate) }))
    .filter(match => match.distance <= maxDistance)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 5).map(match => match.candidate)
}

export function findClosestCommand(raw: string) {
  return suggestCommands(raw)[0] ?? null
}

export function autocompleteCommand(raw: string) {
  if (raw.trim().toLowerCase() === 'enter') return 'enter workspace'
  return findClosestCommand(raw) ?? raw
}

export function getInlineSuggestion(raw: string) {
  const completed = autocompleteCommand(raw)
  const prefix = raw.trimStart().toLowerCase()
  return completed.startsWith(prefix) ? completed.slice(prefix.length) : ''
}
