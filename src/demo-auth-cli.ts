#!/usr/bin/env node

import * as readline from 'node:readline'
import { join, resolve } from 'node:path'

import { initGlobalConfig } from './global-config.ts'
import { promptHiddenInput } from './secret-prompt.ts'
import {
  UserAuthStore,
  createUserAuthConfig,
} from './user-auth.ts'
import type {
  AuthAccountSummary,
  AuthAuditEntry,
  AuthUser,
  UserAuthConfig,
  UserSessionContext,
} from './user-auth.ts'

interface UserRow {
  idx: string
  id: string
  name: string
  email: string
  role: string
  status: string
  sessions: string
  createdAt: string
}

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  pink: '\x1b[38;5;205m',
}

let config: UserAuthConfig
let store: UserAuthStore
let activeSessionToken: string | null = null

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: true,
})

process.on('SIGINT', () => {
  log('')
  info('已中断 CLI 用户系统')
  rl.close()
  process.exit(0)
})

void main()

async function main(): Promise<void> {
  const globalDir = initGlobalConfig()
  config = loadConfig(process.argv.slice(2), globalDir)
  store = new UserAuthStore(config)

  header(config.demoName)
  info(`数据文件: ${config.dataFile}`)
  info(`初始管理员: ${config.seedAdminEmail} / ${config.seedAdminPassword}`)
  warn('找回密码暂未开放；后续将依赖邮箱验证码 / 邮件重置链接实现')

  while (true) {
    const context = getActiveContext()
    if (!context) {
      const shouldExit = await runGuestMenu()
      if (shouldExit) break
      continue
    }

    const shouldExit = await runAuthedMenu(context)
    if (shouldExit) break
  }

  rl.close()
}

function log(message: string): void {
  console.log(message)
}

function divider(): void {
  log(`${C.dim}${'─'.repeat(72)}${C.reset}`)
}

function header(message: string): void {
  log(`\n${C.pink}${C.bold}${message}${C.reset}`)
  divider()
}

function ok(message: string): void {
  log(`${C.green}✓${C.reset} ${message}`)
}

function info(message: string): void {
  log(`${C.cyan}ℹ${C.reset} ${message}`)
}

function warn(message: string): void {
  log(`${C.yellow}⚠${C.reset} ${message}`)
}

function err(message: string): void {
  log(`${C.red}✗${C.reset} ${message}`)
}

function ask(prompt: string): Promise<string> {
  return new Promise((resolveAnswer) => rl.question(`${C.blue}?${C.reset} ${prompt}`, (answer) => resolveAnswer(answer.trim())))
}

async function askSecret(prompt: string): Promise<string> {
  rl.pause()
  try {
    return await promptHiddenInput(`${C.blue}?${C.reset} ${prompt}`)
  } finally {
    rl.resume()
  }
}

async function pause(): Promise<void> {
  await ask('回车继续...')
}

function getActiveContext(): UserSessionContext | null {
  if (!activeSessionToken) return null
  const context = store.getSessionContext(activeSessionToken)
  if (!context) {
    activeSessionToken = null
  }
  return context
}

async function runGuestMenu(): Promise<boolean> {
  header('CLI 用户认证')
  printSavedAccounts(store.getKnownAccounts())
  log('  1 注册新用户')
  log('  2 登录现有用户')
  log('  3 切换已保存账号')
  log('  4 找回密码（暂未开放）')
  log('  0 退出')

  const choice = await ask('选择操作 [1/2/3/4/0]: ')
  switch (choice) {
    case '1':
      await registerFlow()
      return false
    case '2':
      await loginFlow()
      return false
    case '3':
      await switchSavedAccountFlow()
      return false
    case '4':
      showRecoveryPlaceholder()
      await pause()
      return false
    case '0':
      ok('CLI 用户系统已退出')
      return true
    default:
      warn('无效选择，请输入 1 / 2 / 3 / 4 / 0')
      await pause()
      return false
  }
}

async function runAuthedMenu(context: UserSessionContext): Promise<boolean> {
  header(`当前会话: ${context.user.displayName}`)
  printCurrentUser(context.user)

  if (context.user.role === 'admin') {
    log('  1 查看当前用户信息')
    log('  2 切换账号')
    log('  3 进入服务端管理台（CLI）')
    log('  4 退出登录')
    log('  5 找回密码（暂未开放）')
    log('  0 退出程序')
    const choice = await ask('选择操作 [1/2/3/4/5/0]: ')
    switch (choice) {
      case '1':
        printCurrentUser(context.user)
        await pause()
        return false
      case '2':
        await switchSavedAccountFlow()
        return false
      case '3':
        await runAdminConsole()
        return false
      case '4':
        logoutCurrentSession()
        return false
      case '5':
        showRecoveryPlaceholder()
        await pause()
        return false
      case '0':
        ok('CLI 用户系统已退出')
        return true
      default:
        warn('无效选择，请输入 1 / 2 / 3 / 4 / 5 / 0')
        await pause()
        return false
    }
  }

  log('  1 查看当前用户信息')
  log('  2 切换账号')
  log('  3 退出登录')
  log('  4 找回密码（暂未开放）')
  log('  0 退出程序')

  const choice = await ask('选择操作 [1/2/3/4/0]: ')
  switch (choice) {
    case '1':
      printCurrentUser(context.user)
      await pause()
      return false
    case '2':
      await switchSavedAccountFlow()
      return false
    case '3':
      logoutCurrentSession()
      return false
    case '4':
      showRecoveryPlaceholder()
      await pause()
      return false
    case '0':
      ok('CLI 用户系统已退出')
      return true
    default:
      warn('无效选择，请输入 1 / 2 / 3 / 4 / 0')
      await pause()
      return false
  }
}

async function registerFlow(): Promise<void> {
  header('注册新用户')
  const displayName = await ask('昵称: ')
  const email = await ask('邮箱: ')
  const password = await askSecret('密码: ')
  const confirmPassword = await askSecret('再次输入密码: ')

  if (password !== confirmPassword) {
    err('两次输入的密码不一致')
    await pause()
    return
  }

  try {
    const result = store.registerUser({ displayName, email, password })
    activeSessionToken = result.session.token
    ok(`注册成功，已自动登录为 ${result.user.displayName}`)
  } catch (error) {
    err(error instanceof Error ? error.message : String(error))
  }
  await pause()
}

async function loginFlow(defaultEmail?: string): Promise<void> {
  header('登录')
  const email = defaultEmail ?? await ask('邮箱: ')
  const password = await askSecret('密码: ')

  try {
    const result = store.login({ email, password })
    activeSessionToken = result.session.token
    ok(`登录成功: ${result.user.displayName} (${result.user.role})`)
  } catch (error) {
    err(error instanceof Error ? error.message : String(error))
  }
  await pause()
}

async function switchSavedAccountFlow(): Promise<void> {
  header('切换已保存账号')
  const accounts = store.getKnownAccounts()
  if (!accounts.length) {
    info('当前还没有已保存账号，请先注册或登录')
    await pause()
    return
  }

  printSavedAccounts(accounts, true)
  const selected = await pickSavedAccount(accounts)
  if (!selected) {
    info('已取消切换账号')
    await pause()
    return
  }

  if (selected.hasValidSession) {
    const context = store.switchToAccount(selected.user.id)
    if (context) {
      activeSessionToken = context.session.token
      ok(`已切换到 ${context.user.displayName}`)
    }
    await pause()
    return
  }

  await loginFlow(selected.user.email)
}

function logoutCurrentSession(): void {
  if (!activeSessionToken) return
  store.logoutSession(activeSessionToken)
  activeSessionToken = null
  ok('当前登录态已退出')
}

function showRecoveryPlaceholder(): void {
  warn('找回密码暂未开放')
  info('TODO: 后续接入邮箱验证码 / 邮件重置链接后，再启用找回密码流程')
}

function printCurrentUser(user: AuthUser): void {
  divider()
  log(`  昵称: ${user.displayName}`)
  log(`  邮箱: ${user.email}`)
  log(`  角色: ${user.role}`)
  log(`  状态: ${user.status}`)
  log(`  创建: ${formatTimestamp(user.createdAt)}`)
  log(`  最近登录: ${user.lastLoginAt ? formatTimestamp(user.lastLoginAt) : '(暂无)'}`)
  divider()
}

async function runAdminConsole(): Promise<void> {
  while (true) {
    const current = getActiveContext()
    if (!current || current.user.role !== 'admin') {
      warn('当前会话已不再具备管理员权限，返回上一级')
      await pause()
      return
    }

    header('服务端管理台（CLI）')
    printAdminOverview(current.user)
    log('  1 查看全部用户')
    log('  2 修改用户状态')
    log('  3 修改用户角色')
    log('  4 查看审计日志')
    log('  0 返回上一层')

    const choice = await ask('选择操作 [1/2/3/4/0]: ')
    switch (choice) {
      case '1':
        printUserTable(store.listUsers())
        await pause()
        break
      case '2':
        await updateUserStatus(current.user)
        break
      case '3':
        await updateUserRole(current.user)
        break
      case '4':
        printAuditLog(store.listAudit())
        await pause()
        break
      case '0':
        return
      default:
        warn('无效选择，请输入 1 / 2 / 3 / 4 / 0')
        await pause()
    }
  }
}

function printAdminOverview(actor: AuthUser): void {
  const overview = store.getAdminOverview(actor)
  divider()
  for (const metric of overview) {
    log(`  ${metric.label}: ${metric.value}`)
  }
  divider()
}

async function updateUserStatus(actor: AuthUser): Promise<void> {
  header('修改用户状态')
  const users = store.listUsers()
  printUserTable(users)
  const target = await pickUser(users)
  if (!target) {
    info('已取消修改状态')
    await pause()
    return
  }

  const nextStatusInput = await ask(`目标状态 [active/disabled]，当前 ${target.status}: `)
  if (nextStatusInput !== 'active' && nextStatusInput !== 'disabled') {
    warn('状态值只能是 active 或 disabled')
    await pause()
    return
  }

  try {
    const updated = store.setUserStatus(target.id, nextStatusInput, actor)
    if (updated.id === actor.id && updated.status === 'disabled') {
      activeSessionToken = null
    }
    ok(`用户状态已更新: ${updated.email} -> ${updated.status}`)
  } catch (error) {
    err(error instanceof Error ? error.message : String(error))
  }
  await pause()
}

async function updateUserRole(actor: AuthUser): Promise<void> {
  header('修改用户角色')
  const users = store.listUsers()
  printUserTable(users)
  const target = await pickUser(users)
  if (!target) {
    info('已取消修改角色')
    await pause()
    return
  }

  const nextRoleInput = await ask(`目标角色 [admin/user]，当前 ${target.role}: `)
  if (nextRoleInput !== 'admin' && nextRoleInput !== 'user') {
    warn('角色值只能是 admin 或 user')
    await pause()
    return
  }

  try {
    const updated = store.setUserRole(target.id, nextRoleInput, actor)
    ok(`用户角色已更新: ${updated.email} -> ${updated.role}`)
  } catch (error) {
    err(error instanceof Error ? error.message : String(error))
  }
  await pause()
}

function printSavedAccounts(accounts: AuthAccountSummary[], expanded: boolean = false): void {
  if (accounts.length === 0) {
    info('当前没有已保存账号')
    return
  }

  divider()
  log(`${C.bold}已保存账号${C.reset}`)
  for (const [index, account] of accounts.entries()) {
    const badges = [
      account.isPreferred ? 'preferred' : '',
      account.hasValidSession ? `session x${account.activeSessions}` : '需重新登录',
      account.user.role,
      account.user.status,
    ].filter(Boolean).join(' • ')
    log(`  ${String(index + 1).padStart(2, '0')}. ${account.user.displayName} <${account.user.email}>`)
    if (expanded) {
      log(`      ${C.dim}${badges}${C.reset}`)
    }
  }
  divider()
}

function printUserTable(users: AuthUser[]): void {
  const rows = users.map<UserRow>((user, index) => ({
    idx: String(index + 1),
    id: user.id,
    name: user.displayName,
    email: user.email,
    role: user.role,
    status: user.status,
    sessions: String(store.getUserSessionCount(user.id)),
    createdAt: formatTimestamp(user.createdAt),
  }))

  if (rows.length === 0) {
    info('当前没有用户')
    return
  }

  const widths = {
    idx: Math.max(2, ...rows.map((row) => row.idx.length)),
    name: Math.max(4, ...rows.map((row) => row.name.length)),
    email: Math.max(5, ...rows.map((row) => row.email.length)),
    role: Math.max(4, ...rows.map((row) => row.role.length)),
    status: Math.max(4, ...rows.map((row) => row.status.length)),
    sessions: Math.max(2, ...rows.map((row) => row.sessions.length)),
  }

  divider()
  log(`${C.bold}${'#'.padEnd(widths.idx)}  ${'昵称'.padEnd(widths.name)}  ${'邮箱'.padEnd(widths.email)}  ${'角色'.padEnd(widths.role)}  ${'状态'.padEnd(widths.status)}  ${'会话'.padEnd(widths.sessions)}  创建时间${C.reset}`)
  divider()
  for (const row of rows) {
    log(`${row.idx.padEnd(widths.idx)}  ${row.name.padEnd(widths.name)}  ${row.email.padEnd(widths.email)}  ${row.role.padEnd(widths.role)}  ${row.status.padEnd(widths.status)}  ${row.sessions.padEnd(widths.sessions)}  ${row.createdAt}`)
  }
  divider()
}

async function pickUser(users: AuthUser[]): Promise<AuthUser | null> {
  const choice = await ask('输入用户编号 / 邮箱，回车取消: ')
  if (!choice) return null
  const index = Number.parseInt(choice, 10)
  if (Number.isInteger(index) && index >= 1 && index <= users.length) {
    return users[index - 1]
  }
  return users.find((user) => user.email === choice.trim().toLowerCase()) ?? null
}

async function pickSavedAccount(accounts: AuthAccountSummary[]): Promise<AuthAccountSummary | null> {
  const choice = await ask('输入账号编号 / 邮箱，回车取消: ')
  if (!choice) return null
  const index = Number.parseInt(choice, 10)
  if (Number.isInteger(index) && index >= 1 && index <= accounts.length) {
    return accounts[index - 1]
  }
  return accounts.find((account) => account.user.email === choice.trim().toLowerCase()) ?? null
}

function printAuditLog(entries: AuthAuditEntry[]): void {
  divider()
  if (entries.length === 0) {
    info('暂无审计日志')
    divider()
    return
  }
  const recent = entries.slice(0, 20)
  for (const entry of recent) {
    log(`${C.dim}${formatTimestamp(entry.at)}${C.reset}  ${C.bold}${entry.type}${C.reset}`)
    log(`  ${entry.detail}`)
  }
  divider()
}

function loadConfig(args: string[], globalDir: string): UserAuthConfig {
  const demoName = getFlag(args, '--demo-name') ?? 'PepaPico Demo Auth CLI'
  const dataDir = resolve(getFlag(args, '--data-dir') ?? join(globalDir, 'auth'))
  const seedAdminEmail = getFlag(args, '--seed-admin-email') ?? 'demo-admin@pepapico.local'
  const seedAdminPassword = getFlag(args, '--seed-admin-password') ?? 'PepaDemo123!'

  return createUserAuthConfig(globalDir, {
    demoName,
    dataDir,
    dataFile: join(dataDir, 'accounts.json'),
    seedAdminEmail,
    seedAdminPassword,
  })
}

function getFlag(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}

function formatTimestamp(value: string): string {
  return value.slice(0, 19).replace('T', ' ')
}