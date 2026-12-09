import type { CoreCommandDefinition, Unsubscribe } from './types'

export class CoreCommandRegistry {
  private commands = new Map<string, CoreCommandDefinition<unknown, unknown>>()

  register<TPayload = unknown, TData = unknown>(
    definition: CoreCommandDefinition<TPayload, TData>,
  ): Unsubscribe {
    const id = definition.id.trim().toLowerCase()
    if (!id) throw new Error('Command id must be non-empty')
    const normalized: CoreCommandDefinition<unknown, unknown> = {
      ...(definition as CoreCommandDefinition<unknown, unknown>),
      id,
    }
    this.commands.set(id, normalized)
    return () => {
      if (this.commands.get(id) === normalized) {
        this.commands.delete(id)
      }
    }
  }

  unregister(id: string): boolean {
    return this.commands.delete(id.trim().toLowerCase())
  }

  get(id: string): CoreCommandDefinition<unknown, unknown> | undefined {
    return this.commands.get(id.trim().toLowerCase())
  }

  has(id: string): boolean {
    return this.commands.has(id.trim().toLowerCase())
  }

  list(): readonly CoreCommandDefinition<unknown, unknown>[] {
    return Array.from(this.commands.values())
  }

  clear(): void {
    this.commands.clear()
  }
}
