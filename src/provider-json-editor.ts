#!/usr/bin/env node

import * as readline from 'node:readline'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
}

const EXIT_SAVED = 10

const filePath = resolve(getRequiredFlag('--file'))
const examplePath = getOptionalFlag('--example')
  ? resolve(getOptionalFlag('--example')!)
  : undefined

if (!existsSync(filePath)) {
  console.error(`${C.red}文件不存在:${C.reset} ${filePath}`)
  process.exit(1)
}

let buffer = readFileSync(filePath, 'utf-8').replace(/\r\n/g, '\n').split('\n')
let dirty = false

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: true,
})

process.on('SIGINT', () => {
  console.log('')
  if (dirty) {
    console.log(`${C.yellow}有未保存修改，请使用 :w 保存或 :q! 强制退出${C.reset}`)
    return
  }
  rl.close()
  process.exit(0)
})

void main()

async function main(): Promise<void> {
  printHeader()
  printHelp()
  printBuffer()

  while (true) {
    const input = await askRaw(`${C.cyan}provider-editor>${C.reset} `)
    const outcome = await handleCommand(input)
    if (outcome === 'exit') {
      rl.close()
      process.exit(0)
    }
    if (outcome === 'saved') {
      rl.close()
      process.exit(EXIT_SAVED)
    }
  }
}

function printHeader(): void {
  console.log(`${C.bold}PepaPico 内置 Provider 编辑器${C.reset}`)
  console.log(`${C.dim}${basename(filePath)}${C.reset}  ${filePath}`)
  if (examplePath) {
    console.log(`${C.dim}样例:${C.reset} ${examplePath}`)
  }
  console.log('')
}

function printHelp(): void {
  console.log(`${C.bold}命令${C.reset}`)
  console.log('  :p [start] [end]     查看当前缓冲区')
  console.log('  :set <line> <text>   替换某一行')
  console.log('  :insert <line>       在指定行前插入多行，单独输入 .end 结束')
  console.log('  :append <line>       在指定行后插入多行，单独输入 .end 结束')
  console.log('  :delete <line> [n]   删除一行或多行')
  console.log('  :replace             整体替换内容，单独输入 .end 结束')
  console.log('  :example             查看注释样例')
  console.log('  :w                   校验 JSON 并保存')
  console.log('  :wq                  保存并退出')
  console.log('  :q                   退出')
  console.log('  :q!                  丢弃未保存修改并退出')
  console.log('')
}

function printBuffer(start = 1, end = buffer.length): void {
  const safeStart = Math.max(1, start)
  const safeEnd = Math.max(safeStart, Math.min(end, buffer.length))
  const width = String(Math.max(buffer.length, 1)).length
  console.log(`${C.bold}当前内容${C.reset}${dirty ? ` ${C.yellow}(未保存)${C.reset}` : ''}`)
  if (buffer.length === 0) {
    console.log(`${C.dim}(空文件)${C.reset}`)
    return
  }
  for (let index = safeStart; index <= safeEnd; index++) {
    const line = buffer[index - 1] ?? ''
    console.log(`${String(index).padStart(width)} | ${line}`)
  }
  console.log('')
}

async function handleCommand(input: string): Promise<'continue' | 'exit' | 'saved'> {
  const trimmed = input.trim()
  if (!trimmed) return 'continue'
  if (!trimmed.startsWith(':')) {
    console.log(`${C.yellow}请输入 :命令；可用 :help 查看帮助${C.reset}`)
    return 'continue'
  }

  const [command, ...args] = trimmed.slice(1).split(/\s+/)
  switch (command) {
    case 'h':
    case 'help':
      printHelp()
      return 'continue'

    case 'p':
    case 'print': {
      const start = parsePositiveInteger(args[0]) ?? 1
      const end = parsePositiveInteger(args[1]) ?? buffer.length
      printBuffer(start, end)
      return 'continue'
    }

    case 'set': {
      const lineNumber = parsePositiveInteger(args[0])
      if (!lineNumber || lineNumber > buffer.length) {
        console.log(`${C.yellow}用法: :set <line> <text>${C.reset}`)
        return 'continue'
      }

      const match = input.match(/^:set\s+\d+\s?(.*)$/)
      const nextLine = match?.[1] ?? ''
      buffer[lineNumber - 1] = nextLine
      dirty = true
      console.log(`${C.green}已更新第 ${lineNumber} 行${C.reset}`)
      return 'continue'
    }

    case 'insert': {
      const lineNumber = parsePositiveInteger(args[0])
      if (!lineNumber) {
        console.log(`${C.yellow}用法: :insert <line>${C.reset}`)
        return 'continue'
      }
      const inserted = await readMultiline('插入模式，单独输入 .end 结束，.cancel 放弃')
      if (!inserted) return 'continue'
      buffer.splice(Math.max(0, Math.min(lineNumber - 1, buffer.length)), 0, ...inserted)
      dirty = true
      console.log(`${C.green}已插入 ${inserted.length} 行${C.reset}`)
      return 'continue'
    }

    case 'append': {
      const lineNumber = parsePositiveInteger(args[0])
      if (!lineNumber) {
        console.log(`${C.yellow}用法: :append <line>${C.reset}`)
        return 'continue'
      }
      const inserted = await readMultiline('追加模式，单独输入 .end 结束，.cancel 放弃')
      if (!inserted) return 'continue'
      buffer.splice(Math.max(0, Math.min(lineNumber, buffer.length)), 0, ...inserted)
      dirty = true
      console.log(`${C.green}已追加 ${inserted.length} 行${C.reset}`)
      return 'continue'
    }

    case 'delete': {
      const lineNumber = parsePositiveInteger(args[0])
      const count = parsePositiveInteger(args[1]) ?? 1
      if (!lineNumber || lineNumber > buffer.length) {
        console.log(`${C.yellow}用法: :delete <line> [count]${C.reset}`)
        return 'continue'
      }
      buffer.splice(lineNumber - 1, count)
      dirty = true
      console.log(`${C.green}已删除 ${count} 行${C.reset}`)
      return 'continue'
    }

    case 'replace': {
      const nextBuffer = await readMultiline('整体替换模式，单独输入 .end 结束，.cancel 放弃')
      if (!nextBuffer) return 'continue'
      buffer = nextBuffer
      dirty = true
      console.log(`${C.green}缓冲区已整体替换${C.reset}`)
      return 'continue'
    }

    case 'example': {
      if (!examplePath || !existsSync(examplePath)) {
        console.log(`${C.yellow}当前没有可用样例文件${C.reset}`)
        return 'continue'
      }
      const exampleLines = readFileSync(examplePath, 'utf-8').replace(/\r\n/g, '\n').split('\n')
      const width = String(exampleLines.length).length
      console.log(`${C.bold}注释样例${C.reset}`)
      for (let index = 0; index < exampleLines.length; index++) {
        console.log(`${String(index + 1).padStart(width)} | ${exampleLines[index]}`)
      }
      console.log('')
      return 'continue'
    }

    case 'w':
    case 'write': {
      const validationError = validateJsonBuffer(buffer)
      if (validationError) {
        console.log(`${C.red}JSON 校验失败:${C.reset} ${validationError}`)
        return 'continue'
      }
      writeFileSync(filePath, buffer.join('\n'), 'utf-8')
      dirty = false
      console.log(`${C.green}已保存${C.reset}`)
      return 'continue'
    }

    case 'wq': {
      const validationError = validateJsonBuffer(buffer)
      if (validationError) {
        console.log(`${C.red}JSON 校验失败:${C.reset} ${validationError}`)
        return 'continue'
      }
      writeFileSync(filePath, buffer.join('\n'), 'utf-8')
      dirty = false
      console.log(`${C.green}已保存并退出${C.reset}`)
      return 'saved'
    }

    case 'q':
      if (dirty) {
        console.log(`${C.yellow}有未保存修改，请使用 :w 保存，或用 :q! 强制退出${C.reset}`)
        return 'continue'
      }
      return 'exit'

    case 'q!':
      return 'exit'

    default:
      console.log(`${C.yellow}未知命令:${C.reset} ${trimmed}`)
      return 'continue'
  }
}

async function readMultiline(title: string): Promise<string[] | null> {
  console.log(`${C.dim}${title}${C.reset}`)
  const lines: string[] = []
  while (true) {
    const line = await askRaw('... ')
    if (line === '.cancel') return null
    if (line === '.end') return lines
    lines.push(line)
  }
}

function validateJsonBuffer(lines: string[]): string | null {
  try {
    JSON.parse(lines.join('\n'))
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function parsePositiveInteger(value: string | undefined): number | null {
  if (!value) return null
  const parsed = Number.parseInt(value, 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

function askRaw(prompt: string): Promise<string> {
  return new Promise((resolveAnswer) => rl.question(prompt, resolveAnswer))
}

function getOptionalFlag(flag: string): string | undefined {
  const index = process.argv.indexOf(flag)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function getRequiredFlag(flag: string): string {
  const value = getOptionalFlag(flag)
  if (!value) {
    console.error(`${C.red}缺少参数:${C.reset} ${flag}`)
    process.exit(1)
  }
  return value
}