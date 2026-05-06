import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type UserRole = 'admin' | 'user'
export type UserStatus = 'active' | 'disabled'

export interface UserAuthConfig {
  demoName: string
  dataDir: string
  dataFile: string
  seedAdminEmail: string
  seedAdminPassword: string
  sessionTtlMs?: number
}

export interface AuthUser {
  id: string
  email: string
  displayName: string
  themeColor?: string
  role: UserRole
  status: UserStatus
  passwordSalt: string
  passwordHash: string
  createdAt: string
  updatedAt: string
  lastLoginAt?: string
}

export interface AuthSession {
  token: string
  userId: string
  createdAt: string
  expiresAt: string
}

export interface AuthAuditEntry {
  id: string
  at: string
  type: string
  actorUserId?: string
  actorEmail?: string
  targetUserId?: string
  detail: string
}

export interface UserAuthPreferences {
  preferredUserId?: string
}

export interface UserAuthState {
  meta: {
    demoName: string
    createdAt: string
    updatedAt: string
  }
  users: AuthUser[]
  sessions: AuthSession[]
  audit: AuthAuditEntry[]
  preferences: UserAuthPreferences
}

export interface UserSessionContext {
  session: AuthSession
  user: AuthUser
}

export interface AuthAccountSummary {
  user: AuthUser
  activeSessions: number
  hasValidSession: boolean
  isPreferred: boolean
}

const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30
const PASSWORD_MIN_LENGTH = 8
const MAX_AUDIT_ITEMS = 200
const DEFAULT_ACCOUNT_THEME_PALETTE = ['#e56b6f', '#f4a261', '#2a9d8f', '#457b9d', '#7b6cf6', '#d65db1', '#ef476f', '#118ab2']

export function createUserAuthConfig(globalDir: string, overrides: Partial<UserAuthConfig> = {}): UserAuthConfig {
  const dataDir = overrides.dataDir ?? join(globalDir, 'auth')
  return {
    demoName: overrides.demoName ?? 'PepaPico Accounts',
    dataDir,
    dataFile: overrides.dataFile ?? join(dataDir, 'accounts.json'),
    seedAdminEmail: overrides.seedAdminEmail ?? 'demo-admin@pepapico.local',
    seedAdminPassword: overrides.seedAdminPassword ?? 'PepaDemo123!',
    sessionTtlMs: overrides.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS,
  }
}

export class UserAuthStore {
  private readonly authConfig: UserAuthConfig
  private state: UserAuthState

  constructor(authConfig: UserAuthConfig) {
    this.authConfig = authConfig
    mkdirSync(authConfig.dataDir, { recursive: true })
    this.state = this.loadState()
    this.cleanupExpiredSessions()
  }

  getConfig(): UserAuthConfig {
    return this.authConfig
  }

  getState(): UserAuthState {
    this.cleanupExpiredSessions()
    return this.state
  }

  getPreferredUserId(): string | undefined {
    return this.state.preferences.preferredUserId
  }

  setPreferredUser(userId?: string): void {
    if (userId && !this.state.users.some((user) => user.id === userId)) {
      throw new Error('无法设置未知用户为首选账号')
    }
    this.state.preferences.preferredUserId = userId
    this.save()
  }

  getKnownAccounts(): AuthAccountSummary[] {
    this.cleanupExpiredSessions()
    return [...this.state.users]
      .sort((left, right) => (right.lastLoginAt ?? right.updatedAt).localeCompare(left.lastLoginAt ?? left.updatedAt))
      .map((user) => {
        const activeSessions = this.state.sessions.filter((session) => session.userId === user.id).length
        return {
          user,
          activeSessions,
          hasValidSession: activeSessions > 0,
          isPreferred: this.state.preferences.preferredUserId === user.id,
        }
      })
  }

  resolvePreferredContext(): UserSessionContext | null {
    this.cleanupExpiredSessions()

    const preferredUserId = this.state.preferences.preferredUserId
    if (preferredUserId) {
      const preferredSession = this.findLatestSessionForUser(preferredUserId)
      if (preferredSession) {
        this.refreshSessionExpiry(preferredSession)
        return { session: preferredSession, user: this.getUserById(preferredUserId) }
      }
    }

    const activeSessions = [...this.state.sessions].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    if (activeSessions.length === 1) {
      const [session] = activeSessions
      this.refreshSessionExpiry(session)
      this.state.preferences.preferredUserId = session.userId
      this.save()
      return { session, user: this.getUserById(session.userId) }
    }

    return null
  }

  switchToAccount(userId: string): UserSessionContext | null {
    this.cleanupExpiredSessions()
    const session = this.findLatestSessionForUser(userId)
    if (!session) return null
    this.refreshSessionExpiry(session)
    this.state.preferences.preferredUserId = userId
    this.save()
    return { session, user: this.getUserById(userId) }
  }

  findUserByEmail(emailInput: string): AuthUser | null {
    const email = emailInput.trim().toLowerCase()
    return this.state.users.find((user) => user.email === email) ?? null
  }

  registerUser(input: { email: string; displayName: string; password: string }): { user: AuthUser; session: AuthSession } {
    const email = normalizeEmail(input.email)
    const displayName = normalizeDisplayName(input.displayName)
    validatePassword(input.password)

    if (this.state.users.some((user) => user.email === email)) {
      throw new Error('该邮箱已注册')
    }

    const createdAt = nowIso()
    const passwordRecord = createPasswordRecord(input.password)
    const user: AuthUser = {
      id: randomUUID(),
      email,
      displayName,
      themeColor: resolveThemeColor(undefined, email),
      role: 'user',
      status: 'active',
      passwordSalt: passwordRecord.salt,
      passwordHash: passwordRecord.hash,
      createdAt,
      updatedAt: createdAt,
      lastLoginAt: createdAt,
    }

    this.state.users.unshift(user)
    const session = this.issueSession(user)
    this.state.preferences.preferredUserId = user.id
    this.audit({
      type: 'user.registered',
      actorUserId: user.id,
      actorEmail: user.email,
      targetUserId: user.id,
      detail: `注册账号 ${user.email}`,
    })
    this.save()
    return { user, session }
  }

  login(input: { email: string; password: string }): { user: AuthUser; session: AuthSession } {
    const email = normalizeEmail(input.email)
    const user = this.state.users.find((entry) => entry.email === email)
    if (!user) throw new Error('账号或密码错误')
    if (user.status !== 'active') throw new Error('该账号已被停用')
    if (!verifyPassword(input.password, user.passwordSalt, user.passwordHash)) {
      throw new Error('账号或密码错误')
    }

    user.lastLoginAt = nowIso()
    user.updatedAt = nowIso()
    const session = this.issueSession(user)
    this.state.preferences.preferredUserId = user.id
    this.audit({
      type: 'user.logged_in',
      actorUserId: user.id,
      actorEmail: user.email,
      targetUserId: user.id,
      detail: `用户登录 ${user.email}`,
    })
    this.save()
    return { user, session }
  }

  logoutSession(token: string): void {
    const session = this.state.sessions.find((entry) => entry.token === token)
    this.state.sessions = this.state.sessions.filter((entry) => entry.token !== token)
    if (session) {
      const user = this.state.users.find((entry) => entry.id === session.userId)
      this.syncPreferredUserAfterSessionChange()
      this.audit({
        type: 'user.logged_out',
        actorUserId: user?.id,
        actorEmail: user?.email,
        targetUserId: user?.id,
        detail: `用户退出登录 ${user?.email ?? session.userId}`,
      })
      this.save()
    }
  }

  logoutAccount(userId: string): void {
    const user = this.getUserById(userId)
    const before = this.state.sessions.length
    this.state.sessions = this.state.sessions.filter((session) => session.userId !== user.id)
    if (this.state.sessions.length === before) return
    if (this.state.preferences.preferredUserId === user.id) {
      this.state.preferences.preferredUserId = undefined
    }
    this.syncPreferredUserAfterSessionChange()
    this.audit({
      type: 'user.account_logged_out',
      actorUserId: user.id,
      actorEmail: user.email,
      targetUserId: user.id,
      detail: `注销账号所有本地会话 ${user.email}`,
    })
    this.save()
  }

  getSessionContext(token: string): UserSessionContext | null {
    this.cleanupExpiredSessions()
    const session = this.state.sessions.find((entry) => entry.token === token)
    if (!session) return null
    const user = this.state.users.find((entry) => entry.id === session.userId)
    if (!user || user.status !== 'active') {
      this.state.sessions = this.state.sessions.filter((entry) => entry.token !== token)
      this.syncPreferredUserAfterSessionChange()
      this.save()
      return null
    }
    this.refreshSessionExpiry(session)
    this.save()
    return { session, user }
  }

  getUserSessionCount(userId: string): number {
    this.cleanupExpiredSessions()
    return this.state.sessions.filter((session) => session.userId === userId).length
  }

  listUsers(): AuthUser[] {
    this.cleanupExpiredSessions()
    return [...this.state.users].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  }

  listAudit(): AuthAuditEntry[] {
    return [...this.state.audit].sort((left, right) => right.at.localeCompare(left.at))
  }

  getAdminOverview(actor: AuthUser): Array<{ label: string; value: string | number }> {
    this.cleanupExpiredSessions()
    return [
      { label: '当前管理员', value: actor.email },
      { label: '总用户数', value: this.state.users.length },
      { label: '活跃用户', value: this.state.users.filter((user) => user.status === 'active').length },
      { label: '停用用户', value: this.state.users.filter((user) => user.status === 'disabled').length },
      { label: '管理员数', value: this.state.users.filter((user) => user.role === 'admin').length },
      { label: '在线会话', value: this.state.sessions.length },
      { label: '审计条目', value: this.state.audit.length },
    ]
  }

  setUserStatus(userId: string, status: UserStatus, actor: AuthUser): AuthUser {
    const user = this.getUserById(userId)
    if (user.role === 'admin' && status === 'disabled' && this.countActiveAdmins(user.id) === 0) {
      throw new Error('至少要保留一个可用管理员账号')
    }

    user.status = status
    user.updatedAt = nowIso()
    if (status === 'disabled') {
      this.state.sessions = this.state.sessions.filter((session) => session.userId !== user.id)
      if (this.state.preferences.preferredUserId === user.id) {
        this.state.preferences.preferredUserId = undefined
      }
      this.syncPreferredUserAfterSessionChange()
    }
    this.audit({
      type: 'admin.user_status_changed',
      actorUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: user.id,
      detail: `${actor.email} 将 ${user.email} 设为 ${status}`,
    })
    this.save()
    return user
  }

  setUserRole(userId: string, role: UserRole, actor: AuthUser): AuthUser {
    const user = this.getUserById(userId)
    if (user.role === 'admin' && role !== 'admin' && this.countActiveAdmins(user.id) === 0) {
      throw new Error('至少要保留一个可用管理员账号')
    }

    user.role = role
    user.updatedAt = nowIso()
    this.audit({
      type: 'admin.user_role_changed',
      actorUserId: actor.id,
      actorEmail: actor.email,
      targetUserId: user.id,
      detail: `${actor.email} 将 ${user.email} 角色设为 ${role}`,
    })
    this.save()
    return user
  }

  setUserThemeColor(userId: string, themeColor?: string): AuthUser {
    const user = this.getUserById(userId)
    user.themeColor = resolveThemeColor(themeColor, user.id || user.email)
    user.updatedAt = nowIso()
    this.audit({
      type: 'user.theme_changed',
      actorUserId: user.id,
      actorEmail: user.email,
      targetUserId: user.id,
      detail: `更新账户主题色 ${user.email}`,
    })
    this.save()
    return user
  }

  private countActiveAdmins(excludingUserId?: string): number {
    return this.state.users.filter((user) => user.role === 'admin' && user.status === 'active' && user.id !== excludingUserId).length
  }

  private getUserById(userId: string): AuthUser {
    const user = this.state.users.find((entry) => entry.id === userId)
    if (!user) throw new Error('用户不存在')
    return user
  }

  private findLatestSessionForUser(userId: string): AuthSession | null {
    return [...this.state.sessions]
      .filter((session) => session.userId === userId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null
  }

  private issueSession(user: AuthUser): AuthSession {
    const session: AuthSession = {
      token: randomBytes(24).toString('base64url'),
      userId: user.id,
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + (this.authConfig.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS)).toISOString(),
    }
    this.state.sessions.unshift(session)
    return session
  }

  private refreshSessionExpiry(session: AuthSession): void {
    session.expiresAt = new Date(Date.now() + (this.authConfig.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS)).toISOString()
  }

  private syncPreferredUserAfterSessionChange(): void {
    const preferredUserId = this.state.preferences.preferredUserId
    if (preferredUserId && this.findLatestSessionForUser(preferredUserId)) {
      return
    }
    const latestSession = [...this.state.sessions].sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0]
    this.state.preferences.preferredUserId = latestSession?.userId
  }

  private cleanupExpiredSessions(): void {
    const now = Date.now()
    const before = this.state.sessions.length
    this.state.sessions = this.state.sessions.filter((session) => new Date(session.expiresAt).getTime() > now)
    if (this.state.sessions.length !== before) {
      this.syncPreferredUserAfterSessionChange()
      this.save()
    }
  }

  private loadState(): UserAuthState {
    if (!existsSync(this.authConfig.dataFile)) {
      const createdAt = nowIso()
      const passwordRecord = createPasswordRecord(this.authConfig.seedAdminPassword)
      const admin: AuthUser = {
        id: randomUUID(),
        email: normalizeEmail(this.authConfig.seedAdminEmail),
        displayName: 'Pepa Demo Admin',
        themeColor: resolveThemeColor(undefined, this.authConfig.seedAdminEmail),
        role: 'admin',
        status: 'active',
        passwordSalt: passwordRecord.salt,
        passwordHash: passwordRecord.hash,
        createdAt,
        updatedAt: createdAt,
      }
      const state: UserAuthState = {
        meta: {
          demoName: this.authConfig.demoName,
          createdAt,
          updatedAt: createdAt,
        },
        users: [admin],
        sessions: [],
        audit: [{
          id: randomUUID(),
          at: createdAt,
          type: 'system.seed_admin_created',
          actorUserId: admin.id,
          actorEmail: admin.email,
          targetUserId: admin.id,
          detail: `创建初始管理员 ${admin.email}`,
        }],
        preferences: {},
      }
      this.state = state
      this.save()
      return state
    }

    const raw = readFileSync(this.authConfig.dataFile, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<UserAuthState>
    return {
      meta: parsed.meta ?? {
        demoName: this.authConfig.demoName,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
      users: Array.isArray(parsed.users)
        ? parsed.users.map((user) => ({
          ...user,
          themeColor: resolveThemeColor((user as Partial<AuthUser>)?.themeColor, (user as Partial<AuthUser>)?.id || (user as Partial<AuthUser>)?.email || 'account'),
        }))
        : [],
      sessions: parsed.sessions ?? [],
      audit: parsed.audit ?? [],
      preferences: parsed.preferences ?? {},
    }
  }

  private audit(entry: Omit<AuthAuditEntry, 'id' | 'at'>): void {
    this.state.audit.unshift({
      id: randomUUID(),
      at: nowIso(),
      ...entry,
    })
    this.state.audit = this.state.audit.slice(0, MAX_AUDIT_ITEMS)
  }

  private save(): void {
    this.state.meta.updatedAt = nowIso()
    writeFileSync(this.authConfig.dataFile, JSON.stringify(this.state, null, 2), 'utf-8')
  }
}

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('请输入合法邮箱地址')
  }
  return email
}

function normalizeDisplayName(value: string): string {
  const displayName = value.trim()
  if (displayName.length < 2 || displayName.length > 32) {
    throw new Error('昵称长度需在 2 到 32 个字符之间')
  }
  return displayName
}

function validatePassword(password: string): void {
  if (password.trim().length < PASSWORD_MIN_LENGTH) {
    throw new Error(`密码至少需要 ${PASSWORD_MIN_LENGTH} 位`)
  }
}

function createPasswordRecord(password: string): { salt: string; hash: string } {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return { salt, hash }
}

function verifyPassword(password: string, salt: string, hash: string): boolean {
  const expected = Buffer.from(hash, 'hex')
  const actual = scryptSync(password, salt, 64)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function nowIso(): string {
  return new Date().toISOString()
}

function resolveThemeColor(value: unknown, seed: string): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())) return value.trim().toLowerCase()
  let hash = 0
  for (const char of String(seed || 'account')) {
    hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0
  }
  return DEFAULT_ACCOUNT_THEME_PALETTE[Math.abs(hash) % DEFAULT_ACCOUNT_THEME_PALETTE.length]
}