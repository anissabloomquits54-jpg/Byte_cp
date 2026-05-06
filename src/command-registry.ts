export type CommandExtension = 'core' | 'provider-registry' | 'drift-guard' | 'command-dictionary'
export type CommandSortBy = 'relevance' | 'initials' | 'category' | 'extension' | 'command'
export type CommandSearchMode = 'auto' | 'prefix' | 'fuzzy' | 'smart'

export interface ReplCommandEntry {
  command: string
  description: string
  category: string
  extension: CommandExtension
  featured?: boolean
  aliases?: string[]
  keywords?: string[]
  semanticHints?: string[]
}

export interface CommandSearchOptions {
  sortBy?: CommandSortBy
  mode?: CommandSearchMode
}

export const EXTENSION_LABELS: Record<CommandExtension, string> = {
  core: 'core',
  'provider-registry': 'provider-registry',
  'drift-guard': 'drift-guard',
  'command-dictionary': 'command-dictionary',
}

export const PEPAPICO_COMMANDS: ReplCommandEntry[] = [
  { command: '/provider', description: '查看当前项目 Provider 配置', category: 'Provider', extension: 'core', featured: true, aliases: ['/provider list', '/provider show'], keywords: ['provider', 'providers.json', '当前供应商配置'] },
  { command: '/provider edit', description: '在当前终端打开内置 JSON 编辑器', category: 'Provider', extension: 'core', featured: true, keywords: ['edit provider', 'json editor', 'providers.json', 'built-in editor', '内置编辑器'] },
  { command: '/provider reload', description: '重载当前会话的 Provider 配置', category: 'Provider', extension: 'core', keywords: ['reload provider', '重载 provider', 'providers.json reload'] },
  { command: '/plugin list', description: '查看内建插件状态', category: '插件', extension: 'core', featured: true, keywords: ['plugin', '插件列表'] },
  { command: '/plugin enable drift-guard', description: '启用 DriftGuard 内建插件', category: '插件', extension: 'drift-guard', keywords: ['偏航', 'drift guard', 'enable plugin'] },
  { command: '/plugin disable drift-guard', description: '禁用 DriftGuard 内建插件', category: '插件', extension: 'drift-guard', keywords: ['偏航', 'disable plugin'] },
  { command: '/plugin config drift-guard', description: '查看或修改 DriftGuard 配置', category: '插件', extension: 'drift-guard', featured: true, aliases: ['/plugin config drift-guard threshold 70'], keywords: ['plugin config', 'threshold', 'window size', '运行时调参'], semanticHints: ['根据偏航相关描述缩小命令范围', 'DriftGuard 参数设置'] },
  { command: '/drift [agentId]', description: '查看 DriftGuard 运行状态', category: '插件', extension: 'drift-guard', featured: true, keywords: ['偏航状态', 'drift status'] },
  { command: '/launcher', description: '回到 PepaPico 项目启动页并切换环境', category: '运行时', extension: 'core', featured: true, aliases: ['/home', '/worlds', '/leave'], keywords: ['launcher', 'project switch', 'environment switch', '切换项目'] },
  { command: '/env', description: '查看当前项目环境与 root/visitor 节点定位', category: '运行时', extension: 'core', featured: true, aliases: ['/world'], keywords: ['current environment', 'project status', 'root node', 'visitor node'] },
  { command: '/project [path]', description: '打开或创建一个本地项目并进入 root 节点', category: '运行时', extension: 'core', featured: true, keywords: ['local project', 'worktree root', '本地项目'] },
  { command: '/join <target>', description: '进入协作项目入口预览，默认分配到 visitor 节点', category: '运行时', extension: 'core', featured: true, keywords: ['collaboration project', 'public project', 'visitor node', '协作项目'] },
  { command: '/server', description: '查看当前本地 root-service 的集中托管状态', category: '运行时', extension: 'core', featured: true, aliases: ['/server status', '/server show'], keywords: ['root service', 'server status', '协作服务', '本地集中 server'] },
  { command: '/server host', description: '确保当前项目已由本地 root-service 托管，并把当前 shell 附着上去', category: '运行时', extension: 'core', featured: true, aliases: ['/server start', '/server attach'], keywords: ['server host', 'attach root service', '托管项目', '启动 server'] },
  { command: '/server open', description: '在独立终端打开当前项目的 Root Service Terminal', category: '运行时', extension: 'core', featured: true, aliases: ['/server terminal', '/server console'], keywords: ['server terminal', 'root service terminal', '独立 server', '游戏服务器'] },
  { command: '/server share <label> [viewer|operator] [hours]', description: '把整个项目 root 节点映射出来并签发分享 capsule', category: '运行时', extension: 'core', featured: true, keywords: ['share link', 'invite capsule', '分享链接', '整个项目映射'] },
  { command: '/server admin self', description: '把当前账号绑定为当前项目的管理员', category: '运行时', extension: 'core', featured: true, keywords: ['self admin', '项目管理员', 'root authorization'] },
  { command: '/server admin grant <email> [label]', description: '按邮箱授予项目管理员权限', category: '运行时', extension: 'core', featured: true, keywords: ['grant admin', '授权账号', '管理员授权'] },
  { command: '/server admin code', description: '生成可交给协作者使用的项目管理员授权码', category: '运行时', extension: 'core', keywords: ['authorization code', '管理员授权码'] },
  { command: '/server admin apply <authorizationCode>', description: '为当前账号应用项目管理员授权码', category: '运行时', extension: 'core', keywords: ['apply admin code', '应用授权码'] },
  { command: '/server admin list', description: '查看当前项目显式管理员绑定', category: '运行时', extension: 'core', keywords: ['admin list', '管理员列表'] },
  { command: '/server demo prepare <peer1Email> <peer2Email>', description: '一键准备三人协作 demo：独立 server、分享链接、root 映射和管理员授权', category: '运行时', extension: 'core', featured: true, keywords: ['demo prepare', '三人协作', '分享链接', '知识同步'] },
  { command: '/server clients', description: '查看当前在线的 shell / desktop 客户端', category: '运行时', extension: 'core', keywords: ['server clients', 'online sessions', '在线客户端'] },
  { command: '/server users', description: '查看 root-service 的历史用户与当前在线账号', category: '运行时', extension: 'core', keywords: ['server users', 'historical users', '在线用户', '历史用户'] },
  { command: '/lan', description: '查看当前项目的局域网私有协作状态', category: '运行时', extension: 'core', featured: true, aliases: ['/lan status', '/lan show'], keywords: ['lan collaboration', 'private collaboration', 'nas mode', '局域网协作'] },
  { command: '/lan host [port] [listenHost]', description: '启用 invite-only 的局域网私有协作控制面', category: '运行时', extension: 'core', featured: true, keywords: ['lan host', 'private host', 'rsa handshake'] },
  { command: '/lan invite <label> [viewer|operator] [hours]', description: '签发私有协作邀请令牌', category: '运行时', extension: 'core', keywords: ['invite token', 'private invite', '协作邀请'] },
  { command: '/lan map add <nodeId> <whitelist|blacklist> <permission...>', description: '将某个节点向外映射，并声明默认导出的权限集合', category: '运行时', extension: 'core', featured: true, keywords: ['map node', 'export node', 'whitelist blacklist', '节点映射'] },
  { command: '/lan map remove <nodeId>', description: '取消一个已对外映射的节点', category: '运行时', extension: 'core', keywords: ['remove node mapping', 'unexport node', '取消节点映射'] },
  { command: '/lan acl <allow|deny|clear|list> ...', description: '按账号和具体权限维护节点映射的白名单/黑名单', category: '运行时', extension: 'core', featured: true, keywords: ['node acl', 'account permission', 'whitelist', 'blacklist', '账号权限'] },
  { command: '/lan ports <ingress> [egress]', description: '设置对外访问的入站/出站端口声明', category: '运行时', extension: 'core', keywords: ['ingress port', 'egress port', '外部端口'] },
  { command: '/lan password <set|clear|status>', description: '为外部访问设置或清除额外密码门槛', category: '运行时', extension: 'core', keywords: ['lan password', 'dos shield', '访问密码'] },
  { command: '/lan revoke <inviteId>', description: '撤销一个局域网协作邀请', category: '运行时', extension: 'core', keywords: ['revoke invite', '取消邀请'] },
  { command: '/lan stop', description: '停用局域网私有协作控制面', category: '运行时', extension: 'core', keywords: ['stop lan', 'disable collaboration'] },
  { command: '/model', description: '查看当前项目模型目录与调度分配', category: '运行时', extension: 'core', featured: true, aliases: ['/model list', '/model show'], keywords: ['model catalog', 'models.json', '模型目录', 'switch model'] },
  { command: '/model add <modelId> <provider> <modelName>', description: '新增一个模型定义', category: '运行时', extension: 'core', keywords: ['add model', 'register model', '模型定义'] },
  { command: '/model set <modelId> <field> <value>', description: '修改模型属性', category: '运行时', extension: 'core', keywords: ['update model', 'model attributes', 'context window', 'reasoning', 'multimodal', 'pricing'] },
  { command: '/model use <modelId> [target]', description: '给 coordinator/worker/scanner 分配模型', category: '运行时', extension: 'core', featured: true, keywords: ['assign model', 'coordinator model', 'worker model'] },
  { command: '/model override depth <n> <modelId>', description: '按目标树深度设置模型路由', category: '运行时', extension: 'core', keywords: ['depth override', 'routing by depth'] },
  { command: '/model override tag <tag> <modelId>', description: '按任务标签设置模型路由', category: '运行时', extension: 'core', featured: true, keywords: ['tag override', 'routing by tag', 'task tags'] },
  { command: '/portal list', description: '查看当前 WorkTree 的 Portal Link 与异步消息状态', category: '运行时', extension: 'core', featured: true, aliases: ['/portal'], keywords: ['portal node', 'portal link', '异步协作', '跨树连接'] },
  { command: '/portal create <parentNodeId> <name> <goal>', description: '在指定父节点下创建 Portal Node，并建立待握手 link', category: '运行时', extension: 'core', featured: true, keywords: ['create portal node', '跨 worktree', '黑盒节点'] },
  { command: '/portal link <nodeId> [endpoint] [remoteNodeId]', description: '把现有节点标记为 Portal Node 并建立待握手 link', category: '运行时', extension: 'core', keywords: ['attach portal link', 'remote endpoint'] },
  { command: '/portal handshake start <linkId> [minutes]', description: '为 Portal Link 生成 challenge，启动本地握手', category: '运行时', extension: 'core', keywords: ['portal handshake', 'challenge'] },
  { command: '/portal handshake response <linkId> <challenge>', description: '用共享口令为对端 challenge 生成握手 response', category: '运行时', extension: 'core', keywords: ['portal response', 'shared secret'] },
  { command: '/portal handshake verify <linkId> <response>', description: '用共享口令验证对端 response 并激活 Portal Link', category: '运行时', extension: 'core', keywords: ['portal verify', 'activate link'] },
  { command: '/portal send <linkId> <downlink|uplink> <type> <body>', description: '向 Portal Link 的双邮箱写入一条异步消息', category: '运行时', extension: 'core', keywords: ['portal message', 'mailbox', 'downlink', 'uplink'] },
  { command: '/portal messages [linkId] [downlink|uplink]', description: '查看 Portal 双邮箱消息', category: '运行时', extension: 'core', keywords: ['portal inbox', 'portal outbox', 'messages'] },
  { command: '/portal mark <messageId> <status>', description: '标记 Portal 消息状态，例如 sent/acked/applied/rejected', category: '运行时', extension: 'core', keywords: ['portal ack', 'message status'] },
  { command: '/node list', description: '查看当前 CLI 的权限节点、聚焦节点与可操作工作区', category: '运行时', extension: 'core', featured: true, aliases: ['/node'], keywords: ['node workspace', 'worktree node', '权限节点', '工作区'] },
  { command: '/node enter <nodeId> [areaId]', description: '切换当前 CLI 的操作工作区到指定节点；支持 .. 回父节点，/ 回 root', category: '运行时', extension: 'core', featured: true, keywords: ['enter node', 'focus node', 'switch work area', '进入子节点', '返回父节点', '回到 root'] },
  { command: '/node create <name> [--agent <agentName>] [--model <modelId>] <goal>', description: '在当前聚焦节点下创建子节点，并为其绑定独立 authority agent 与模型', category: '运行时', extension: 'core', featured: true, keywords: ['create child node', 'node create', '独立 agent', '节点模型', '子节点'] },
  { command: '/node model [nodeId|.|/|..] <modelId>', description: '修改节点 authority agent 使用的模型', category: '运行时', extension: 'core', featured: true, keywords: ['node model', 'change node model', '节点模型', '修改模型'] },
  { command: '/node freeze [nodeId|.|/|..] [reason]', description: '冻结节点，暂停该节点继续推进', category: '运行时', extension: 'core', featured: true, keywords: ['freeze node', 'pause node', '冻结节点', '暂停节点'] },
  { command: '/node resume [nodeId|.|/|..] [reason]', description: '恢复被冻结或暂停的节点', category: '运行时', extension: 'core', featured: true, keywords: ['resume node', 'unfreeze node', '恢复节点'] },
  { command: '/node grant <nodeId> <path> [capability...]', description: '给节点授权新的本地工作路径，并可附加能力', category: '运行时', extension: 'core', featured: true, keywords: ['grant node path', 'workspace grant', '授权工作区', '节点权限'] },
  { command: '/node goal ai', description: '进入当前聚焦节点的 AI 目标修订会话，/done 应用，/abort 退出', category: '运行时', extension: 'core', featured: true, keywords: ['node goal ai', 'interactive goal revise', 'AI 修订目标'] },
  { command: '/node goal force <newGoal>', description: '直接强制修改当前聚焦节点目标，并向其子目标传播', category: '运行时', extension: 'core', featured: true, keywords: ['force goal revise', 'direct revise goal', '强制修改节点目标'] },
  { command: '/kg status', description: '查看 root knowledgeGraph 与节点 alignmentContract 覆盖情况', category: '运行时', extension: 'core', featured: true, aliases: ['/kg', '/knowledge status'], keywords: ['knowledge graph', 'kg status', 'alignmentContract', '知识图谱', '节点对齐'] },
  { command: '/kg explain', description: '解释 KG 的用途、数据层次和常用操作路径', category: '运行时', extension: 'core', featured: true, aliases: ['/knowledge explain'], keywords: ['kg explain', '知识图谱怎么用', 'durable knowledge layer'] },
  { command: '/kg sync [scenario]', description: '从当前 WorkTree 与节点 alignmentContract 同步 root knowledgeGraph', category: '运行时', extension: 'core', featured: true, aliases: ['/knowledge sync'], keywords: ['kg sync', 'sync graph', '从树同步', 'knowledgeGraph'] },
  { command: '/kg node [nodeId|.|/|..]', description: '查看某个节点的 alignmentContract 摘要', category: '运行时', extension: 'core', featured: true, aliases: ['/knowledge node'], keywords: ['kg node', 'node alignment', '节点对齐'] },
  { command: '/kg scaffold [nodeId|.|/|..] [objective]', description: '给节点生成可编辑的 alignmentContract 草案', category: '运行时', extension: 'core', featured: true, aliases: ['/knowledge scaffold'], keywords: ['kg scaffold', 'alignment scaffold', '初始化对齐契约'] },
  { command: '/kg scaffold-all [--force]', description: '给全树节点补齐 alignmentContract 草案', category: '运行时', extension: 'core', keywords: ['kg scaffold all', '全树对齐', 'alignmentContract'] },
  { command: '/kg show [root|nodeId|.|/|..]', description: '输出 root knowledgeGraph 或节点 alignmentContract JSON', category: '运行时', extension: 'core', keywords: ['kg show', 'knowledge json', 'alignment json'] },
  { command: '/tree', description: '查看完整 WorkTree，并附带节点 agent/model/progress 信息', category: '运行时', extension: 'core', featured: true, keywords: ['worktree', 'node tree', 'agent info', '工作树'] },
  { command: '/agents', description: '查看运行中的 Agent 树', category: '运行时', extension: 'core', keywords: ['agent tree', 'runtime agents'] },
  { command: '/goals', description: '查看目标树', category: '运行时', extension: 'core', featured: true, keywords: ['goal tree'] },
  { command: '/status', description: '查看运行时状态', category: '运行时', extension: 'core', featured: true, keywords: ['runtime status'] },
  { command: '/mode [agent|ask|plan]', description: '切换对话模式：agent 执行、ask 纯问答、plan 只读规划', category: '运行时', extension: 'core', featured: true, keywords: ['chat mode', 'ask mode', 'plan mode', 'agent mode'] },
  { command: '/agent', description: '切换到 agent 执行模式', category: '运行时', extension: 'core', aliases: ['/mode agent'], keywords: ['agent mode'] },
  { command: '/ask', description: '切换到 ask 纯问答模式', category: '运行时', extension: 'core', featured: true, aliases: ['/mode ask'], keywords: ['ask mode', 'question only'] },
  { command: '/plan', description: '切换到 plan 只读规划模式', category: '运行时', extension: 'core', featured: true, aliases: ['/mode plan'], keywords: ['plan mode', 'readonly planning'] },
  { command: '/attach <path>', description: '把本地文件加入下一轮对话附件；文本会内联，图片先传路径和元数据', category: '运行时', extension: 'core', featured: true, aliases: ['/attach list'], keywords: ['attachment', 'upload file', '附件', '上传'] },
  { command: '/attach clear', description: '清空待发送附件', category: '运行时', extension: 'core', keywords: ['clear attachments'] },
  { command: '/memory', description: '查看当前加载的 instructions 与 auto memory 入口', category: '运行时', extension: 'core', featured: true, keywords: ['memory', 'MEMORY.md', 'CLAUDE.md', 'auto memory'] },
  { command: '/memory show [file]', description: '展示 MEMORY.md、topic file 或 CLAUDE 指令文件内容', category: '运行时', extension: 'core', keywords: ['show memory', 'memory topic', 'CLAUDE local'] },
  { command: '/memory edit [file]', description: '交互式覆盖编辑 MEMORY.md 或 topic file', category: '运行时', extension: 'core', keywords: ['edit memory', 'memory write'] },
  { command: '/memory append <file> <content>', description: '向 MEMORY.md 或 topic file 追加内容', category: '运行时', extension: 'core', keywords: ['append memory', 'memory note'] },
  { command: '/memory topic <name> [description]', description: '创建 topic file 并登记到 MEMORY.md', category: '运行时', extension: 'core', keywords: ['memory topic', 'archive topic'] },
  { command: '/memory archive <topic> <note>', description: '把长期记忆归档到指定 topic file', category: '运行时', extension: 'core', featured: true, keywords: ['archive memory', 'topic archive'] },
  { command: '/compact [focus]', description: '压缩当前会话历史并写入 auto memory 的 compact-history', category: '运行时', extension: 'core', featured: true, keywords: ['compact', 'session summary', 'context compaction'] },
  { command: '/scan', description: '重新扫描项目', category: '运行时', extension: 'core', featured: true, keywords: ['scan'] },
  { command: '/wake <id>', description: '唤醒指定 Agent', category: '运行时', extension: 'core', keywords: ['wake agent'] },
  { command: '/recycle <id>', description: '回收指定子 Agent', category: '运行时', extension: 'core', keywords: ['recycle agent'] },
  { command: '/usage', description: '查看计费与用量报告', category: '运行时', extension: 'core', featured: true, keywords: ['usage'] },
  { command: '/cd <path>', description: '切换到另一个项目', category: '工作区', extension: 'core', featured: true, aliases: ['/open <path>', '/switch <path>'], keywords: ['project switch'] },
  { command: '/config', description: '查看或管理全局配置', category: '工作区', extension: 'core', featured: true, keywords: ['global config'] },
  { command: '/config relocate <path>', description: '修改全局配置目录指向', category: '工作区', extension: 'core', keywords: ['relocate config'] },
  { command: '/config migrate <path>', description: '迁移全局配置目录', category: '工作区', extension: 'core', keywords: ['migrate config'] },
  { command: '/config pack [output]', description: '打包导出全局配置', category: '工作区', extension: 'core', keywords: ['pack config', 'backup'] },
  { command: '/config unpack <file>', description: '从打包文件恢复全局配置', category: '工作区', extension: 'core', keywords: ['restore config'] },
  { command: '/user', description: '查看当前登录用户与已保存账号', category: '工作区', extension: 'core', featured: true, aliases: ['/account'], keywords: ['user account', 'current user', '账号信息'] },
  { command: '/user switch', description: '切换或登录另一个已保存账号', category: '工作区', extension: 'core', keywords: ['switch user', 'login account', '切换账号'] },
  { command: '/template', description: '列出或管理项目模版', category: '工作区', extension: 'core', featured: true, aliases: ['/tpl'], keywords: ['template'] },
  { command: '/template create [name]', description: '交互式创建模版', category: '工作区', extension: 'core', keywords: ['create template'] },
  { command: '/template export [name]', description: '从当前项目导出模版', category: '工作区', extension: 'core', keywords: ['export template'] },
  { command: '/template apply [name]', description: '将模版应用到当前项目', category: '工作区', extension: 'core', keywords: ['apply template'] },
  { command: '/template delete <name>', description: '删除模版', category: '工作区', extension: 'core', keywords: ['delete template'] },
  { command: '/template default <name>', description: '设置默认模版', category: '工作区', extension: 'core', keywords: ['default template'] },
  { command: '/restart', description: '重启当前项目会话', category: '运行时', extension: 'core', featured: true, aliases: ['/reload'], keywords: ['restart session', 'reload session', '重启项目'] },
  { command: '/help [query]', description: '查看帮助或按关键词搜索命令', category: '帮助', extension: 'core', featured: true, aliases: ['/h', '/?'], keywords: ['帮助', 'help search'] },
  { command: '/dictionary [query]', description: '默认在新终端打开命令搜索', category: '帮助', extension: 'command-dictionary', featured: true, aliases: ['/dict [query]', '/diictionary [query]'], keywords: ['dictionary', '首字母', '逐字母', '独立窗口', '新terminal'], semanticHints: ['以后可接 AI 命令搜索', '按多角度描述缩小置信范围'] },
  { command: '/dictionary_win [query]', description: '在当前终端执行命令搜索窗口，退出后回到 REPL', category: '帮助', extension: 'command-dictionary', featured: true, aliases: ['/dictionary-win [query]'], keywords: ['dictionary win', '当前终端', 'inline dictionary'] },
  { command: '/tutorial', description: '查看完整启动教程', category: '帮助', extension: 'core', featured: true, keywords: ['tutorial'] },
  { command: '/exit', description: '保存状态并退出', category: '帮助', extension: 'core', featured: true, aliases: ['/quit', '/q'], keywords: ['exit'] },
]

export function normalizeCommandLookup(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '')
}

export function buildCommandInitials(command: string): string {
  return command
    .replace(/^\//, '')
    .split(/\s+/)
    .flatMap((part) => part.split(/[-_/]+/))
    .filter(Boolean)
    .map((part) => part[0]?.toLowerCase() ?? '')
    .join('')
}

export function getFeaturedCommandEntries(): ReplCommandEntry[] {
  return PEPAPICO_COMMANDS.filter((entry) => entry.featured)
}

export function getExtensionLabel(extension: CommandExtension): string {
  return EXTENSION_LABELS[extension]
}

export function getCommandIndexBuckets(entries: ReplCommandEntry[] = PEPAPICO_COMMANDS): Array<{ key: string; commands: string[] }> {
  const buckets = new Map<string, string[]>()
  for (const entry of entries) {
    const root = entry.command.slice(1).split(/\s+/)[0]
    const key = root[0]?.toLowerCase() ?? '#'
    const bucket = buckets.get(key) ?? []
    if (!bucket.includes(`/${root}`)) bucket.push(`/${root}`)
    buckets.set(key, bucket)
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, commands]) => ({ key, commands }))
}

export function getCommandSuggestions(query: string): string[] {
  return searchCommandRegistry(query)
    .slice(0, 3)
    .map((entry) => entry.command)
}

export function getCommandCompletions(line: string): string[] {
  const query = line.trimStart()
  if (!query.startsWith('/')) return []

  const candidates = new Set<string>()
  for (const entry of PEPAPICO_COMMANDS) {
    candidates.add(entry.command)
    for (const alias of entry.aliases ?? []) candidates.add(alias)
  }

  const lowerQuery = query.toLowerCase()
  const directMatches = [...candidates]
    .filter((candidate) => candidate.toLowerCase().startsWith(lowerQuery))
    .sort((left, right) => left.localeCompare(right))
  if (directMatches.length > 0) return directMatches

  return searchCommandRegistry(query, { mode: 'prefix', sortBy: 'relevance' })
    .slice(0, 10)
    .map((entry) => entry.command)
}

export function searchCommandRegistry(query: string, options: CommandSearchOptions = {}): ReplCommandEntry[] {
  const trimmed = query.trim()
  const sortBy = options.sortBy ?? (trimmed ? 'relevance' : 'command')
  const mode = options.mode ?? 'auto'

  if (!trimmed) {
    return sortEntries([...PEPAPICO_COMMANDS], sortBy, '')
  }

  const normalizedQuery = normalizeCommandLookup(trimmed)
  const prefixMatches = normalizedQuery
    ? PEPAPICO_COMMANDS.filter((entry) => matchesPrefix(entry, normalizedQuery))
    : []

  const usePrefix = mode === 'prefix' || ((mode === 'auto' || mode === 'smart') && prefixMatches.length > 0)
  const scored = (usePrefix ? prefixMatches : PEPAPICO_COMMANDS)
    .map((entry) => ({ entry, score: scoreCommandEntry(entry, trimmed) }))
    .filter((item) => item.score > 0)

  if (scored.length === 0) return []
  return sortEntries(scored.map((item) => item.entry), sortBy, trimmed, new Map(scored.map((item) => [item.entry.command, item.score])))
}

export function groupCommandEntries(entries: ReplCommandEntry[], sortBy: CommandSortBy): Array<{ key: string; label: string; entries: ReplCommandEntry[] }> {
  const buckets = new Map<string, ReplCommandEntry[]>()
  for (const entry of entries) {
    const key = groupKeyForEntry(entry, sortBy)
    const bucket = buckets.get(key) ?? []
    bucket.push(entry)
    buckets.set(key, bucket)
  }

  return [...buckets.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, groupedEntries]) => ({
      key,
      label: groupLabelForKey(key, sortBy),
      entries: sortEntries([...groupedEntries], sortBy, ''),
    }))
}

function matchesPrefix(entry: ReplCommandEntry, normalizedQuery: string): boolean {
  if (!normalizedQuery) return false
  const candidates = [
    normalizeCommandLookup(entry.command),
    buildCommandInitials(entry.command),
    ...(entry.aliases ?? []).map(normalizeCommandLookup),
    ...(entry.keywords ?? []).map(normalizeCommandLookup),
    ...(entry.semanticHints ?? []).map(normalizeCommandLookup),
  ]
  return candidates.some((candidate) => candidate.startsWith(normalizedQuery))
}

function scoreCommandEntry(entry: ReplCommandEntry, query: string): number {
  if (!query) return entry.featured ? 20 : 10

  const lowerQuery = query.toLowerCase()
  const normalizedQuery = normalizeCommandLookup(query)
  const commandLower = entry.command.toLowerCase()
  const normalizedCommand = normalizeCommandLookup(entry.command)
  const initials = buildCommandInitials(entry.command)
  let score = 0

  if (commandLower.includes(lowerQuery)) score = Math.max(score, 120 - commandLower.indexOf(lowerQuery))
  if (normalizedQuery && normalizedCommand.includes(normalizedQuery)) score = Math.max(score, 100)
  if (normalizedQuery && initials.startsWith(normalizedQuery)) score = Math.max(score, 130)
  if (normalizedQuery && isSubsequence(normalizedQuery, initials)) score = Math.max(score, 112)
  if (normalizedQuery && isSubsequence(normalizedQuery, normalizedCommand)) score = Math.max(score, 88)
  if (entry.description.toLowerCase().includes(lowerQuery)) score = Math.max(score, 80)
  if (entry.category.toLowerCase().includes(lowerQuery)) score = Math.max(score, 70)
  if (entry.extension.toLowerCase().includes(lowerQuery)) score = Math.max(score, 68)

  for (const alias of entry.aliases ?? []) {
    const normalizedAlias = normalizeCommandLookup(alias)
    if (alias.toLowerCase().includes(lowerQuery)) score = Math.max(score, 105)
    if (normalizedQuery && normalizedAlias.startsWith(normalizedQuery)) score = Math.max(score, 110)
    if (normalizedQuery && normalizedAlias.includes(normalizedQuery)) score = Math.max(score, 98)
    if (normalizedQuery && isSubsequence(normalizedQuery, normalizedAlias)) score = Math.max(score, 86)
  }

  for (const keyword of [...(entry.keywords ?? []), ...(entry.semanticHints ?? [])]) {
    const normalizedKeyword = normalizeCommandLookup(keyword)
    if (keyword.toLowerCase().includes(lowerQuery)) score = Math.max(score, 84)
    if (normalizedQuery && normalizedKeyword.startsWith(normalizedQuery)) score = Math.max(score, 90)
    if (normalizedQuery && normalizedKeyword.includes(normalizedQuery)) score = Math.max(score, 82)
  }

  return score
}

function sortEntries(
  entries: ReplCommandEntry[],
  sortBy: CommandSortBy,
  query: string,
  scores?: Map<string, number>,
): ReplCommandEntry[] {
  return entries.sort((left, right) => {
    if (sortBy === 'relevance' && query) {
      const leftScore = scores?.get(left.command) ?? scoreCommandEntry(left, query)
      const rightScore = scores?.get(right.command) ?? scoreCommandEntry(right, query)
      if (rightScore !== leftScore) return rightScore - leftScore
    }

    if (sortBy === 'initials') {
      const initialsCompare = buildCommandInitials(left.command).localeCompare(buildCommandInitials(right.command))
      if (initialsCompare !== 0) return initialsCompare
    }

    if (sortBy === 'category') {
      const categoryCompare = left.category.localeCompare(right.category)
      if (categoryCompare !== 0) return categoryCompare
    }

    if (sortBy === 'extension') {
      const extensionCompare = left.extension.localeCompare(right.extension)
      if (extensionCompare !== 0) return extensionCompare
    }

    return left.command.localeCompare(right.command)
  })
}

function groupKeyForEntry(entry: ReplCommandEntry, sortBy: CommandSortBy): string {
  if (sortBy === 'category') return entry.category
  if (sortBy === 'extension') return entry.extension
  if (sortBy === 'initials') {
    const root = entry.command.slice(1).split(/\s+/)[0]
    return root[0]?.toUpperCase() ?? '#'
  }
  return '命令'
}

function groupLabelForKey(key: string, sortBy: CommandSortBy): string {
  if (sortBy === 'extension' && key in EXTENSION_LABELS) {
    return `扩展: ${EXTENSION_LABELS[key as CommandExtension]}`
  }
  if (sortBy === 'category') return `功能类型: ${key}`
  if (sortBy === 'initials') return `首字母: ${key}`
  return key
}

function isSubsequence(query: string, target: string): boolean {
  if (!query) return true
  let idx = 0
  for (const ch of target) {
    if (ch === query[idx]) idx++
    if (idx >= query.length) return true
  }
  return false
}