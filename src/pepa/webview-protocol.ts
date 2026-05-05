import type {
  PepaChatMode,
  PepaShellCommandResult,
  PepaShellCommandSuggestion,
  PepaShellState,
  PepaThinkingMode,
} from './shell-types.ts'

export interface PepaTranscriptTurn {
  id: string
  ref: string
  role: 'user' | 'assistant' | 'system'
  text: string
  createdAt: string
  mode?: PepaChatMode
  thinkingMode?: PepaThinkingMode
  modelId?: string
  nodeId?: string
  parentTurnId?: string
}

export type PepaWebviewToHostMessage =
  | { type: 'ready'; requestId?: string }
  | { type: 'submit'; requestId: string; text: string }
  | { type: 'command'; requestId: string; commandLine: string }
  | { type: 'complete-command'; requestId: string; line: string }
  | { type: 'set-mode'; requestId?: string; mode: PepaChatMode }
  | { type: 'set-thinking'; requestId?: string; thinkingMode: PepaThinkingMode }
  | { type: 'select-model'; requestId?: string; modelId: string }
  | { type: 'focus-node'; requestId?: string; nodeId: string; areaId?: string }
  | { type: 'attach-file'; requestId: string; path: string }
  | { type: 'restore-turn'; requestId: string; ref: string }
  | { type: 'fork-turn'; requestId: string; ref: string; name?: string }

export type PepaHostToWebviewMessage =
  | { type: 'state'; state: PepaShellState }
  | { type: 'turn'; turn: PepaTranscriptTurn }
  | { type: 'command-result'; requestId?: string; result: PepaShellCommandResult }
  | { type: 'command-suggestions'; requestId?: string; line: string; suggestions: PepaShellCommandSuggestion[] }
  | { type: 'busy'; value: boolean; label?: string }
  | { type: 'error'; requestId?: string; message: string; recoverable?: boolean }
