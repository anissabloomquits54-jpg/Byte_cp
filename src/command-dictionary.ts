#!/usr/bin/env node

import React from 'react'
import { render, Box, Text, useInput, useApp } from 'ink'
import TextInput from 'ink-text-input'

import {
  PEPAPICO_COMMANDS,
  buildCommandInitials,
  getCommandIndexBuckets,
  getExtensionLabel,
  groupCommandEntries,
  searchCommandRegistry,
} from './command-registry.ts'
import type { CommandSortBy } from './command-registry.ts'

const h = React.createElement

const SORT_OPTIONS: Array<{ key: CommandSortBy; label: string; hotkey: string }> = [
  { key: 'initials', label: '首字母排序', hotkey: 'Tab' },
  { key: 'category', label: '功能类型排序', hotkey: 'Tab' },
  { key: 'extension', label: '所属扩展排序', hotkey: 'Tab' },
]

function parseInitialQuery(): string {
  const queryIndex = process.argv.indexOf('--query')
  if (queryIndex !== -1 && process.argv[queryIndex + 1]) {
    return process.argv[queryIndex + 1]
  }
  return ''
}

function CommandDictionaryApp(props: { initialQuery: string }) {
  const { exit } = useApp()
  const [query, setQuery] = React.useState(props.initialQuery)
  const [sortBy, setSortBy] = React.useState<CommandSortBy>('initials')
  const [offset, setOffset] = React.useState(0)

  const matchedEntries = React.useMemo(
    () => searchCommandRegistry(query, { sortBy, mode: 'auto' }),
    [query, sortBy],
  )
  const visibleEntries = matchedEntries.slice(offset, offset + 60)
  const groupedEntries = React.useMemo(
    () => groupCommandEntries(visibleEntries, sortBy),
    [visibleEntries, sortBy],
  )

  React.useEffect(() => {
    setOffset(0)
  }, [query, sortBy])

  useInput((input, key) => {
    if (key.escape || input === 'q') {
      exit()
      return
    }
    if (key.tab) {
      const currentIndex = SORT_OPTIONS.findIndex((option) => option.key === sortBy)
      setSortBy(SORT_OPTIONS[(currentIndex + 1) % SORT_OPTIONS.length].key)
      return
    }
    if (key.downArrow) {
      setOffset((current) => Math.min(current + 8, Math.max(matchedEntries.length - 1, 0)))
      return
    }
    if (key.upArrow) {
      setOffset((current) => Math.max(current - 8, 0))
    }
  })

  const indexText = getCommandIndexBuckets()
    .map((bucket) => `${bucket.key}: ${bucket.commands.join(' ')}`)
    .join('   ')

  return h(Box, { flexDirection: 'column', width: '100%' },
    h(Box, { borderStyle: 'double', borderColor: 'cyan', paddingX: 1, flexDirection: 'column' },
      h(Text, { bold: true, color: 'cyan' }, 'PepaPico Command Dictionary'),
      h(Text, { color: 'gray' }, '独立窗口命令搜索器。搜索框默认使用前缀优先、模糊回退；后续可在同一入口接入 AI 智能搜索。'),
    ),
    h(Box, { marginTop: 1, flexDirection: 'column' },
      h(Text, { color: 'yellow' }, '搜索框'),
      h(Box, null,
        h(Text, { color: 'cyan', bold: true }, '❯ '),
        h(TextInput, {
          value: query,
          onChange: setQuery,
          placeholder: '输入命令前缀、首字母或描述，例如 pga / drift / provider',
        }),
      ),
      h(Text, { color: 'gray' }, `当前排序: ${SORT_OPTIONS.find((option) => option.key === sortBy)?.label ?? sortBy}   Tab=切换排序   ↑/↓=滚动   q/Esc=退出`),
      h(Text, { color: 'gray' }, `已收录 ${PEPAPICO_COMMANDS.length} 条命令，当前匹配 ${matchedEntries.length} 条，显示 ${visibleEntries.length} 条`),
      h(Text, { color: 'gray' }, `首字母索引: ${indexText}`),
    ),
    h(Box, { marginTop: 1, flexDirection: 'column' },
      groupedEntries.length === 0
        ? h(Text, { color: 'red' }, query ? `没有匹配到: ${query}` : '没有可显示的命令')
        : groupedEntries.map((group) =>
            h(Box, { key: group.key, flexDirection: 'column', marginBottom: 1 },
              h(Text, { bold: true, color: 'magenta' }, group.label),
              ...group.entries.map((entry) =>
                h(Box, { key: entry.command, flexDirection: 'column' },
                  h(Box, null,
                    h(Text, { color: 'cyan' }, `  ${entry.command}`),
                    h(Text, { color: 'gray' }, `  [${buildCommandInitials(entry.command)}]`),
                    h(Text, { color: 'yellow' }, `  [${entry.category}]`),
                    h(Text, { color: 'blue' }, `  [${getExtensionLabel(entry.extension)}]`),
                  ),
                  h(Text, { color: 'white' }, `    ${entry.description}`),
                ),
              ),
            ),
          ),
    ),
  )
}

render(h(CommandDictionaryApp, { initialQuery: parseInitialQuery() }))