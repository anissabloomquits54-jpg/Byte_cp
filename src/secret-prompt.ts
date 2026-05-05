import * as readline from 'node:readline'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'

export async function promptHiddenInput(prompt: string, options: { maskChar?: string; trim?: boolean } = {}): Promise<string> {
  const maskChar = options.maskChar ?? '*'
  const trim = options.trim ?? true

  if (process.platform === 'win32' && process.stdin.isTTY && process.stdout.isTTY) {
    const answer = await promptHiddenInputWindows(prompt)
    return trim ? answer.trim() : answer
  }

  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    const fallback = readline.createInterface({ input: process.stdin, output: process.stdout })
    try {
      const answer = await new Promise<string>((resolveAnswer) => fallback.question(prompt, resolveAnswer))
      return trim ? answer.trim() : answer
    } finally {
      fallback.close()
    }
  }

  return await new Promise<string>((resolveAnswer, reject) => {
    const stdin = process.stdin
    const stdout = process.stdout
    const previousRaw = stdin.isRaw
    let value = ''
    let finished = false

    const cleanup = (): void => {
      stdin.off('data', onData)
      stdin.setRawMode(previousRaw)
      stdin.pause()
    }

    const finish = (handler: () => void): void => {
      if (finished) return
      finished = true
      cleanup()
      stdout.write('\n')
      handler()
    }

    const onData = (chunk: Buffer | string): void => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      for (const char of Array.from(text)) {
        if (char === '\r' || char === '\n') {
          finish(() => resolveAnswer(trim ? value.trim() : value))
          return
        }
        if (char === '\u0003') {
          finish(() => reject(new Error('用户取消输入')))
          return
        }
        if (char === '\u0008' || char === '\u007f') {
          if (value.length > 0) {
            value = value.slice(0, -1)
            if (maskChar) stdout.write('\b \b')
          }
          continue
        }
        if (char.startsWith('\u001b')) continue
        value += char
        if (maskChar) stdout.write(maskChar)
      }
    }

    stdout.write(prompt)
    stdin.resume()
    stdin.setRawMode(true)
    stdin.on('data', onData)
  })
}

async function promptHiddenInputWindows(prompt: string): Promise<string> {
  const scratchDir = mkdtempSync(join(tmpdir(), 'pepapico-secret-'))
  const outputFile = join(scratchDir, 'secret.txt')
  const scriptFile = join(scratchDir, 'prompt.ps1')
  const promptArg = Buffer.from(normalizeWindowsPrompt(prompt), 'utf8').toString('base64')
  const script = [
    'param([string]$encodedPrompt, [string]$outputPath)',
    '$promptText = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($encodedPrompt))',
    '$secure = Read-Host -Prompt $promptText -AsSecureString',
    '$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)',
    'try {',
    '  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)',
    '  [System.IO.File]::WriteAllText($outputPath, $plain, [System.Text.Encoding]::UTF8)',
    '} finally {',
    '  if ($bstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }',
    '}',
  ].join('\r\n')

  writeFileSync(scriptFile, script, 'utf8')

  try {
    await new Promise<void>((resolvePrompt, rejectPrompt) => {
      const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-File', scriptFile, promptArg, outputFile], {
        stdio: 'inherit',
      })

      child.once('error', rejectPrompt)
      child.once('exit', (code) => {
        if (code === 0) {
          resolvePrompt()
          return
        }
        rejectPrompt(new Error(`隐藏输入进程退出异常: ${code ?? 'null'}`))
      })
    })

    return readFileSync(outputFile, 'utf8')
  } finally {
    try {
      writeFileSync(outputFile, '', 'utf8')
    } catch {
      // ignore cleanup failures
    }
    rmSync(scratchDir, { recursive: true, force: true })
  }
}

function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;]*m/g, '')
}

function normalizeWindowsPrompt(prompt: string): string {
  return stripAnsi(prompt).replace(/\s*[:：]\s*$/, '')
}