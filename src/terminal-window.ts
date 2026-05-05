import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

export interface DetachedTerminalWindowOptions {
  title?: string
  workingDirectory?: string
  initCommands: string[]
  keepOpen?: boolean
}

export interface DetachedNodeWindowOptions {
  title?: string
  workingDirectory?: string
  scriptPath: string
  scriptArgs?: string[]
  nodeArgs?: string[]
  keepOpen?: boolean
}

export interface InlineNodeWindowOptions {
  workingDirectory?: string
  scriptPath: string
  scriptArgs?: string[]
  nodeArgs?: string[]
}

/**
 * 在独立 PowerShell 窗口中执行一组一次性初始化命令。
 *
 * 适合未来复用到：命令搜索器、Provider 管理器、计划审阅器、调试终端等一次性工具窗口。
 */
export function openDetachedPowerShellWindow(options: DetachedTerminalWindowOptions): void {
  if (process.platform !== 'win32') {
    throw new Error('独立终端窗口当前仅在 Windows 下自动拉起')
  }

  const initCommands = options.initCommands.filter((command) => command.trim().length > 0)
  if (initCommands.length === 0) {
    throw new Error('独立终端窗口至少需要一条初始化命令')
  }

  const bootstrapCommands: string[] = []
  if (options.title) {
    bootstrapCommands.push(`$Host.UI.RawUI.WindowTitle = ${quotePowerShell(options.title)}`)
  }
  if (options.workingDirectory) {
    bootstrapCommands.push(`Set-Location -LiteralPath ${quotePowerShell(resolve(options.workingDirectory))}`)
  }
  bootstrapCommands.push(...initCommands)

  const shellCommand = bootstrapCommands.join('; ')
  const launchArgs = options.keepOpen === false
    ? ['-NoLogo', '-NoProfile', '-Command', shellCommand]
    : ['-NoLogo', '-NoProfile', '-NoExit', '-Command', shellCommand]
  const startCommand = `Start-Process -FilePath powershell.exe -ArgumentList @(${launchArgs.map(quotePowerShell).join(',')})`
  const child = spawn('powershell.exe', ['-NoProfile', '-Command', startCommand], {
    detached: true,
    stdio: 'ignore',
  })
  child.unref()
}

/**
 * 在独立 PowerShell 窗口中启动一个 Node 脚本，并允许附带一次性初始化参数。
 */
export function openDetachedNodeWindow(options: DetachedNodeWindowOptions): void {
  const command = buildPowerShellExecCommand(process.execPath, buildNodeExecArgs(options))

  openDetachedPowerShellWindow({
    title: options.title,
    workingDirectory: options.workingDirectory,
    initCommands: [command],
    keepOpen: options.keepOpen,
  })
}

export async function runNodeScriptInCurrentTerminal(options: InlineNodeWindowOptions): Promise<number | null> {
  const cwd = options.workingDirectory ? resolve(options.workingDirectory) : process.cwd()

  return await new Promise<number | null>((resolveExit) => {
    const child = spawn(process.execPath, buildNodeExecArgs(options), {
      cwd,
      stdio: 'inherit',
    })

    child.on('error', () => resolveExit(1))
    child.on('exit', (code) => resolveExit(code))
  })
}

export function openFilesInEditor(filePaths: string[]): void {
  const paths = [...new Set(filePaths.map((filePath) => resolve(filePath)))]
  if (paths.length === 0) {
    throw new Error('至少需要一个文件路径来打开编辑器')
  }

  if (process.platform === 'win32') {
    const psCommand = [
      `$paths = @(${paths.map(quotePowerShell).join(',')})`,
      'if (Get-Command code -ErrorAction SilentlyContinue) {',
      '  Start-Process -FilePath code -ArgumentList $paths',
      '} else {',
      '  foreach ($path in $paths) { Start-Process -FilePath notepad.exe -ArgumentList $path }',
      '}',
    ].join('; ')
    const child = spawn('powershell.exe', ['-NoProfile', '-Command', psCommand], {
      detached: true,
      stdio: 'ignore',
    })
    child.unref()
    return
  }

  const editor = process.env.EDITOR ?? 'vi'
  const child = spawn(editor, paths, {
    detached: true,
    stdio: 'ignore',
  })
  child.unref()
}

function buildPowerShellExecCommand(executable: string, args: string[]): string {
  return `& ${quotePowerShell(executable)} ${args.map(quotePowerShell).join(' ')}`.trim()
}

function buildNodeExecArgs(options: { scriptPath: string; scriptArgs?: string[]; nodeArgs?: string[] }): string[] {
  return [
    ...(options.nodeArgs ?? []),
    options.scriptPath,
    ...(options.scriptArgs ?? []),
  ]
}

function quotePowerShell(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}