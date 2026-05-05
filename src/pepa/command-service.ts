import {
  PEPAPICO_COMMANDS,
  getCommandCompletions,
  getFeaturedCommandEntries,
  searchCommandRegistry,
} from '../command-registry.ts'
import type { ReplCommandEntry } from '../command-registry.ts'
import type {
  PepaChatMode,
  PepaShellCommandResult,
  PepaShellCommandSuggestion,
  PepaShellState,
  PepaThinkingMode,
} from './shell-types.ts'

export interface ExecuteShellCommandOptions {
  adapterCommands?: string[]
}

const CHAT_MODES: PepaChatMode[] = ['agent', 'ask', 'plan']
const THINKING_MODES: PepaThinkingMode[] = ['off', 'low', 'medium', 'high', 'xhigh']

const SHELL_COMMANDS: ReplCommandEntry[] = [
  {
    command: '/thinking [off|low|medium|high|xhigh]',
    description: 'Set shell thinking depth for the next turn',
    category: 'Shell',
    extension: 'core',
    featured: true,
    aliases: ['/think [off|low|medium|high|xhigh]'],
    keywords: ['thinking', 'reasoning', 'depth'],
  },
]

export function getShellCommandCatalog(): ReplCommandEntry[] {
  return [...PEPAPICO_COMMANDS, ...SHELL_COMMANDS]
}

export function searchShellCommands(query: string, limit = 12): ReplCommandEntry[] {
  const registryMatches = searchCommandRegistry(query).slice(0, limit)
  const shellMatches = SHELL_COMMANDS.filter((entry) => commandMatches(entry, query))
  const merged = [...shellMatches, ...registryMatches]
  return dedupeEntries(merged).slice(0, limit)
}

export function getShellCommandSuggestions(line: string, limit = 8): PepaShellCommandSuggestion[] {
  const trimmed = line.trimStart()
  if (!trimmed.startsWith('/')) return []

  const completions = [
    ...getCommandCompletions(trimmed),
    ...SHELL_COMMANDS.flatMap((entry) => [entry.command, ...(entry.aliases ?? [])]),
  ]
    .filter((candidate) => normalizeCommand(candidate).startsWith(normalizeCommand(trimmed)))

  return [...new Set(completions)]
    .slice(0, limit)
    .map((value) => {
      const entry = resolveShellCommandEntry(value)
      return {
        value,
        description: entry?.description ?? '',
        category: entry?.category ?? 'Command',
      }
    })
}

export function executeShellCommand(
  commandLine: string,
  state: PepaShellState,
  options: ExecuteShellCommandOptions = {},
): PepaShellCommandResult {
  const parsed = parseShellCommand(commandLine)
  if (!parsed) {
    return unknownResult(commandLine, [], 'Command must start with /')
  }

  const adapterCommands = new Set((options.adapterCommands ?? []).map(normalizeRootCommand))
  const { command, args } = parsed
  if (adapterCommands.has(command)) {
    return { handled: false, command, args }
  }

  if (command === '/help' || command === '/h' || command === '/?') {
    return helpResult(command, args)
  }

  if (command === '/mode') {
    return modeResult(command, args, state)
  }

  if (command === '/agent' || command === '/ask' || command === '/plan') {
    const nextMode = command.slice(1) as PepaChatMode
    return {
      handled: true,
      command,
      args,
      statePatch: { chatMode: nextMode },
      output: {
        kind: 'status',
        title: 'mode',
        text: `mode -> ${nextMode}`,
      },
    }
  }

  if (command === '/thinking' || command === '/think') {
    return thinkingResult(command, args, state)
  }

  const registered = resolveShellCommandEntry(commandLine)
  if (registered) {
    return {
      handled: false,
      passthrough: true,
      command,
      args,
      output: {
        kind: 'warning',
        title: registered.command,
        text: 'Registered command found, but this host has not wired the shared Pepa runtime dispatcher yet.',
        entries: [registered],
      },
    }
  }

  return unknownResult(command, args, `Unknown command: ${command}`)
}

function helpResult(command: string, args: string[]): PepaShellCommandResult {
  const query = args.join(' ').trim()
  const entries = query ? searchShellCommands(query, 12) : dedupeEntries([...SHELL_COMMANDS, ...getFeaturedCommandEntries()]).slice(0, 16)
  if (entries.length === 0) {
    return {
      handled: true,
      command,
      args,
      output: {
        kind: 'warning',
        title: 'help',
        text: `No command matched: ${query}`,
      },
    }
  }

  return {
    handled: true,
    command,
    args,
    output: {
      kind: 'help',
      title: query ? `help ${query}` : 'help',
      text: formatCommandEntries(entries),
      entries,
    },
  }
}

function modeResult(command: string, args: string[], state: PepaShellState): PepaShellCommandResult {
  const nextMode = args[0] as PepaChatMode | undefined
  if (!nextMode) {
    return {
      handled: true,
      command,
      args,
      output: {
        kind: 'info',
        title: 'mode',
        text: `current=${state.chatMode}; available=${CHAT_MODES.join('|')}`,
      },
    }
  }
  if (!CHAT_MODES.includes(nextMode)) {
    return {
      handled: true,
      command,
      args,
      output: {
        kind: 'error',
        title: 'mode',
        text: `Invalid mode: ${nextMode}. Use ${CHAT_MODES.join(', ')}.`,
      },
    }
  }
  return {
    handled: true,
    command,
    args,
    statePatch: { chatMode: nextMode },
    output: {
      kind: 'status',
      title: 'mode',
      text: `mode -> ${nextMode}`,
    },
  }
}

function thinkingResult(command: string, args: string[], state: PepaShellState): PepaShellCommandResult {
  const nextThinking = args[0] as PepaThinkingMode | undefined
  if (!nextThinking) {
    return {
      handled: true,
      command,
      args,
      output: {
        kind: 'info',
        title: 'thinking',
        text: `current=${state.thinkingMode}; available=${THINKING_MODES.join('|')}`,
      },
    }
  }
  if (!THINKING_MODES.includes(nextThinking)) {
    return {
      handled: true,
      command,
      args,
      output: {
        kind: 'error',
        title: 'thinking',
        text: `Invalid thinking mode: ${nextThinking}. Use ${THINKING_MODES.join(', ')}.`,
      },
    }
  }
  return {
    handled: true,
    command,
    args,
    statePatch: { thinkingMode: nextThinking },
    output: {
      kind: 'status',
      title: 'thinking',
      text: `thinking -> ${nextThinking}`,
    },
  }
}

function parseShellCommand(commandLine: string): { command: string; args: string[] } | null {
  const trimmed = commandLine.trim()
  if (!trimmed.startsWith('/')) return null
  const [rawCommand, ...args] = trimmed.split(/\s+/)
  return { command: normalizeRootCommand(rawCommand), args }
}

function resolveShellCommandEntry(commandLine: string): ReplCommandEntry | null {
  const normalizedLine = normalizeCommand(commandLine)
  return getShellCommandCatalog().find((entry) => {
    const variants = [entry.command, ...(entry.aliases ?? [])]
    return variants.some((variant) => {
      const root = normalizeRootCommand(variant)
      return normalizedLine === normalizeCommand(variant) || normalizeRootCommand(commandLine) === root
    })
  }) ?? null
}

function formatCommandEntries(entries: ReplCommandEntry[]): string {
  return entries.map((entry) => `${entry.command} - ${entry.description}`).join('\n')
}

function commandMatches(entry: ReplCommandEntry, query: string): boolean {
  const normalizedQuery = normalizeCommand(query)
  if (!normalizedQuery) return true
  const values = [entry.command, entry.description, entry.category, ...(entry.aliases ?? []), ...(entry.keywords ?? [])]
  return values.some((value) => normalizeCommand(value).includes(normalizedQuery))
}

function unknownResult(command: string, args: string[], text: string): PepaShellCommandResult {
  return {
    handled: false,
    command,
    args,
    output: {
      kind: 'error',
      title: 'command',
      text,
    },
  }
}

function dedupeEntries(entries: ReplCommandEntry[]): ReplCommandEntry[] {
  const seen = new Set<string>()
  const deduped: ReplCommandEntry[] = []
  for (const entry of entries) {
    if (seen.has(entry.command)) continue
    seen.add(entry.command)
    deduped.push(entry)
  }
  return deduped
}

function normalizeRootCommand(value: string): string {
  return `/${value.trim().replace(/^\//, '').split(/\s+/)[0].toLowerCase()}`
}

function normalizeCommand(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}
