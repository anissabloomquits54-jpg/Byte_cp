import type { ReplCommandEntry } from '../command-registry.ts'

export type PepaHostKind = 'cli' | 'terminal-gui' | 'vscode' | 'electron'
export type PepaChatMode = 'agent' | 'ask' | 'plan'
export type PepaThinkingMode = 'off' | 'low' | 'medium' | 'high' | 'xhigh'

export interface PepaShellState {
  host: PepaHostKind
  chatMode: PepaChatMode
  thinkingMode: PepaThinkingMode
  modelId?: string
  projectPath?: string
  focusedNodeId?: string
}

export interface PepaShellStatePatch {
  chatMode?: PepaChatMode
  thinkingMode?: PepaThinkingMode
  modelId?: string
  focusedNodeId?: string
}

export interface PepaShellCommandSuggestion {
  value: string
  description: string
  category: string
}

export interface PepaShellCommandOutput {
  kind: 'info' | 'warning' | 'error' | 'help' | 'status'
  title?: string
  text: string
  entries?: ReplCommandEntry[]
}

export interface PepaShellCommandResult {
  handled: boolean
  passthrough?: boolean
  command: string
  args: string[]
  statePatch?: PepaShellStatePatch
  output?: PepaShellCommandOutput
}
