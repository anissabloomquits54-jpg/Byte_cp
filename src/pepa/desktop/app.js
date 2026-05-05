(function () {
  const desktop = window.pepaDesktop
  if (!desktop) throw new Error('Pepa desktop bridge is unavailable')

  const DEFAULT_APPEARANCE = {
    theme: 'light',
    accent: '#e94f97',
    uiFont: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    monoFont: 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace',
    baseFontSize: 14,
    terminalFontSize: 13,
  }

  const LAYOUT_STORAGE_KEY = 'pepa-desktop-layout-v1'

  let appearanceSaveTimer = 0
  let statusMessageTimer = 0

  const state = {
    snapshot: null,
    shell: null,
    turns: [],
    sessions: null,
    settings: null,
    busy: false,
    stopRequested: false,
    selectedTurnId: null,
    selectedNodeId: null,
    suggestions: [],
    suggestionIndex: 0,
    completionSeq: 0,
    autoScroll: true,
    globalSearch: '',
    appearance: { ...DEFAULT_APPEARANCE },
    dragDepth: 0,
    statusMessage: '',
    statusError: false,
    activeRunId: null,
    liveOutput: '',
    optimisticRunTurnId: null,
    worktreeView: 'explorer',
    collapsedNodes: {},
    expandedThinkingBlocks: {},
    hoveredNodeId: null,
    pendingForkTurnId: null,
    contextMenu: { kind: null, targetId: null },
    inputHistory: [],
    historyIndex: -1,
    historyDraft: '',
    navigatingHistory: false,
    layout: { sidebarWidth: 340, composerHeight: null },
  }

  const elements = {
    runtimeStatus: document.getElementById('runtimeStatus'),
    modelStatus: document.getElementById('modelStatus'),
    nodeStatus: document.getElementById('nodeStatus'),
    sessionNodeLabel: document.getElementById('sessionNodeLabel'),
    sessionSelect: document.getElementById('sessionSelect'),
    newSession: document.getElementById('newSession'),
    archiveSession: document.getElementById('archiveSession'),
    exportSession: document.getElementById('exportSession'),
    exportNodeMemory: document.getElementById('exportNodeMemory'),
    projectName: document.getElementById('projectName'),
    projectPath: document.getElementById('projectPath'),
    accountAvatar: document.getElementById('accountAvatar'),
    accountName: document.getElementById('accountName'),
    accountEmail: document.getElementById('accountEmail'),
    worktreeCount: document.getElementById('worktreeCount'),
    worktreeList: document.getElementById('worktreeList'),
    worktreeDetail: document.getElementById('worktreeDetail'),
    worktreeViewToggle: document.getElementById('worktreeViewToggle'),
    sidebarResizer: document.getElementById('sidebarResizer'),
    composerResizer: document.getElementById('composerResizer'),
    permissionNode: document.getElementById('permissionNode'),
    permissionChips: document.getElementById('permissionChips'),
    permissionMeta: document.getElementById('permissionMeta'),
    globalSearch: document.getElementById('globalSearch'),
    conversation: document.getElementById('conversation'),
    selectedTurnLabel: document.getElementById('selectedTurnLabel'),
    searchResultLabel: document.getElementById('searchResultLabel'),
    selectionActions: document.getElementById('selectionActions'),
    copySelection: document.getElementById('copySelection'),
    quoteSelection: document.getElementById('quoteSelection'),
    composerCard: document.getElementById('composerCard'),
    inputWrap: document.getElementById('inputWrap'),
    promptInput: document.getElementById('promptInput'),
    completionPanel: document.getElementById('completionPanel'),
    dropHint: document.getElementById('dropHint'),
    attachmentPanel: document.getElementById('attachmentPanel'),
    attachmentCount: document.getElementById('attachmentCount'),
    attachmentList: document.getElementById('attachmentList'),
    addAttachment: document.getElementById('addAttachment'),
    clearAttachments: document.getElementById('clearAttachments'),
    cancelFork: document.getElementById('cancelFork'),
    inputMeta: document.getElementById('inputMeta'),
    sendButton: document.getElementById('sendButton'),
    modeSegment: document.getElementById('modeSegment'),
    currentNodeChip: document.getElementById('currentNodeChip'),
    currentModelChip: document.getElementById('currentModelChip'),
    thinkingSegment: document.getElementById('thinkingSegment'),
    contextMenu: document.getElementById('contextMenu'),
    openSettings: document.getElementById('openSettings'),
    sidebarSettings: document.getElementById('sidebarSettings'),
    settingsModal: document.getElementById('settingsModal'),
    closeSettings: document.getElementById('closeSettings'),
    providersEditor: document.getElementById('providersEditor'),
    modelsEditor: document.getElementById('modelsEditor'),
    appearanceEditor: document.getElementById('appearanceEditor'),
    saveProviders: document.getElementById('saveProviders'),
    saveModels: document.getElementById('saveModels'),
    saveAppearance: document.getElementById('saveAppearance'),
    settingsMessage: document.getElementById('settingsMessage'),
    settingsAccountSummary: document.getElementById('settingsAccountSummary'),
    accountList: document.getElementById('accountList'),
    loginForm: document.getElementById('loginForm'),
    registerForm: document.getElementById('registerForm'),
    logoutAccount: document.getElementById('logoutAccount'),
    themeMode: document.getElementById('themeMode'),
    accentColor: document.getElementById('accentColor'),
    uiFont: document.getElementById('uiFont'),
    monoFont: document.getElementById('monoFont'),
    baseFontSize: document.getElementById('baseFontSize'),
    terminalFontSize: document.getElementById('terminalFontSize'),
    newProject: document.getElementById('newProject'),
    openProject: document.getElementById('openProject'),
    saveProject: document.getElementById('saveProject'),
    saveProjectAs: document.getElementById('saveProjectAs'),
    joinExternalProject: document.getElementById('joinExternalProject'),
    refreshState: document.getElementById('refreshState'),
    toggleTheme: document.getElementById('toggleTheme'),
    openAppearance: document.getElementById('openAppearance'),
    focusComposer: document.getElementById('focusComposer'),
    jumpBottom: document.getElementById('jumpBottom'),
    runHelp: document.getElementById('runHelp'),
    openSettingsFromHelp: document.getElementById('openSettingsFromHelp'),
  }

  async function init() {
    applyAppearance(state.appearance)
    hydrateLayout()
    wireEvents()
    const bootstrap = await desktop.bootstrap()
    applyServerState(bootstrap)
    state.settings = bootstrap.settings || null
    state.appearance = hydrateAppearance(state.settings?.appearanceText)
    applyAppearance(state.appearance)
    syncAppearanceInputs()
    renderAll()
    renderSettings()
    elements.promptInput.focus()
  }

  function wireEvents() {
    elements.sendButton.addEventListener('click', handleSendButtonClick)
    elements.promptInput.addEventListener('input', handlePromptInput)
    elements.promptInput.addEventListener('keydown', handlePromptKeydown)
    elements.globalSearch.addEventListener('input', () => {
      state.globalSearch = elements.globalSearch.value.trim().toLowerCase()
      renderWorktree()
      renderTurns()
    })
    elements.conversation.addEventListener('scroll', handleConversationScroll)
    elements.conversation.addEventListener('contextmenu', openTurnContextMenu)
    elements.copySelection.addEventListener('click', copySelectedText)
    elements.quoteSelection.addEventListener('click', quoteSelectedText)
    elements.contextMenu.addEventListener('click', handleContextMenuAction)
    elements.currentModelChip.addEventListener('contextmenu', openCurrentModelContextMenu)
    document.addEventListener('click', handleDocumentClick)
    document.addEventListener('keydown', handleDocumentKeydown)
    document.addEventListener('selectionchange', refreshSelectionActions)
    document.addEventListener('dragover', handleDocumentDragOver)
    document.addEventListener('drop', handleDocumentDrop)
    if (elements.sidebarResizer) elements.sidebarResizer.addEventListener('pointerdown', (event) => startLayoutResize('sidebar', event))
    if (elements.composerResizer) elements.composerResizer.addEventListener('pointerdown', (event) => startLayoutResize('composer', event))

    document.querySelectorAll('.menu-button[data-menu]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.stopPropagation()
        toggleMenu(button.dataset.menu, button)
      })
    })
    elements.newProject.addEventListener('click', () => chooseProject('new'))
    elements.openProject.addEventListener('click', () => chooseProject('open'))
    elements.saveProject.addEventListener('click', saveProjectState)
    elements.saveProjectAs.addEventListener('click', saveProjectStateAs)
    elements.joinExternalProject.addEventListener('click', joinExternalProject)
    elements.refreshState.addEventListener('click', refreshState)
    elements.toggleTheme.addEventListener('click', toggleTheme)
    elements.openAppearance.addEventListener('click', () => openSettings('appearance'))
    elements.focusComposer.addEventListener('click', () => elements.promptInput.focus())
    elements.jumpBottom.addEventListener('click', () => scrollToBottom(true))
    elements.runHelp.addEventListener('click', () => submitCommand('/help'))
    elements.openSettingsFromHelp.addEventListener('click', () => openSettings('providers'))

    elements.openSettings.addEventListener('click', () => openSettings('providers'))
    elements.sidebarSettings.addEventListener('click', () => openSettings('account'))
    elements.closeSettings.addEventListener('click', closeSettings)
    elements.settingsModal.addEventListener('click', (event) => {
      if (event.target === elements.settingsModal) closeSettings()
    })
    document.querySelectorAll('[data-settings-tab]').forEach((button) => {
      button.addEventListener('click', () => setSettingsTab(button.dataset.settingsTab))
    })
    elements.saveProviders.addEventListener('click', () => saveConfig('providers'))
    elements.saveModels.addEventListener('click', () => saveConfig('models'))
    elements.saveAppearance.addEventListener('click', () => saveConfig('appearance'))
    elements.loginForm.addEventListener('submit', loginAccount)
    elements.registerForm.addEventListener('submit', registerAccount)
    if (elements.logoutAccount) elements.logoutAccount.addEventListener('click', logoutAccount)
    elements.sessionSelect.addEventListener('change', () => selectSession(elements.sessionSelect.value))
    elements.newSession.addEventListener('click', newSessionForSelectedNode)
    elements.archiveSession.addEventListener('click', archiveCurrentSession)
    elements.exportSession.addEventListener('click', exportSessionMemory)
    elements.exportNodeMemory.addEventListener('click', exportNodeMemory)
    elements.addAttachment.addEventListener('click', pickAttachments)
    elements.clearAttachments.addEventListener('click', clearAttachments)
    elements.cancelFork.addEventListener('click', clearPendingFork)

    elements.composerCard.addEventListener('dragenter', handleComposerDragEnter)
    elements.composerCard.addEventListener('dragover', handleComposerDragOver)
    elements.composerCard.addEventListener('dragleave', handleComposerDragLeave)
    elements.composerCard.addEventListener('drop', handleComposerDrop)

    ;[elements.themeMode, elements.accentColor, elements.uiFont, elements.monoFont, elements.baseFontSize, elements.terminalFontSize].forEach((control) => {
      control.addEventListener('input', updateAppearanceFromInputs)
      control.addEventListener('change', updateAppearanceFromInputs)
    })

    elements.modeSegment.querySelectorAll('button[data-mode]').forEach((button) => {
      button.addEventListener('click', () => setMode(button.dataset.mode))
    })
    elements.thinkingSegment.querySelectorAll('button[data-thinking]').forEach((button) => {
      button.addEventListener('click', () => setThinking(button.dataset.thinking))
    })
    elements.worktreeViewToggle.querySelectorAll('button[data-worktree-view]').forEach((button) => {
      button.addEventListener('click', () => {
        state.worktreeView = button.dataset.worktreeView
        renderSegments()
        renderWorktree()
      })
    })

    if (typeof desktop.onRuntimeEvent === 'function') {
      desktop.onRuntimeEvent(handleRuntimeEvent)
    }
  }

  function applyServerState(payload) {
    state.snapshot = payload.snapshot
    state.shell = payload.shell
    state.turns = payload.turns || []
    state.sessions = payload.sessions || null
    state.busy = Boolean(payload.busy)
    if (payload.settings) state.settings = payload.settings
    state.selectedNodeId = state.sessions?.activeNodeId || state.selectedNodeId || state.snapshot?.focusedNodeId || null
    syncInputHistoryFromTurns()
  }

  function renderAll() {
    renderChrome()
    renderSegments()
    renderWorktree()
    renderSessions()
    renderPermissions()
    renderTurns()
    renderAttachments()
    renderForkState()
    updateBusyState()
  }

  function renderChrome() {
    const snapshot = state.snapshot || {}
    const shell = state.shell || {}
    const attachmentCount = Array.isArray(snapshot.pendingAttachmentNames) ? snapshot.pendingAttachmentNames.length : Number(snapshot.pendingAttachments || 0)
    elements.projectName.textContent = snapshot.projectName || 'Pepa'
    elements.projectPath.textContent = snapshot.projectPath || '-'
    elements.runtimeStatus.textContent = state.busy ? 'running' : shell.chatMode || 'ready'
    elements.modelStatus.textContent = snapshot.modelName || shell.modelId || 'model'
    elements.nodeStatus.textContent = snapshot.focusedNodeName || snapshot.focusedNodeId || 'node'
    if (state.busy) {
      elements.inputMeta.textContent = state.stopRequested ? 'Stopping' : 'Running'
      elements.inputMeta.style.color = ''
    } else if (state.statusMessage) {
      elements.inputMeta.textContent = state.statusMessage
      elements.inputMeta.style.color = state.statusError ? '#bd2f2f' : ''
    } else if (state.sessions?.activeStatus === 'archived') {
      elements.inputMeta.textContent = 'Archived session'
      elements.inputMeta.style.color = ''
    } else if (state.pendingForkTurnId) {
      const forkTurn = state.turns.find((turn) => turn.id === state.pendingForkTurnId)
      elements.inputMeta.textContent = forkTurn ? `Fork from ${formatTime(forkTurn.createdAt)}` : 'Fork draft'
      elements.inputMeta.style.color = ''
    } else {
      elements.inputMeta.textContent = `${shell.chatMode || 'agent'} / thinking ${shell.thinkingMode || 'off'}${attachmentCount ? ` / 附件 ${attachmentCount}` : ''}`
      elements.inputMeta.style.color = ''
    }
    renderRuntimeContext(snapshot)
    renderAccountCard()
  }

  function renderRuntimeContext(snapshot) {
    const node = getWorktreeNode(snapshot.focusedNodeId)
    const nodeName = node?.name || snapshot.focusedNodeName || snapshot.focusedNodeId || 'node'
    const modelId = snapshot.focusedNodeModelId || agentModelLabel(node) || snapshot.modelId || ''
    const modelName = snapshot.focusedNodeModelName || node?.metadata?.agentModelName || snapshot.modelName || ''
    const canSelectModel = canSelectNodeModel(node, snapshot)

    elements.currentNodeChip.textContent = nodeName
    elements.currentNodeChip.title = snapshot.focusedNodeId ? `${nodeName} · ${snapshot.focusedNodeId}` : nodeName
    elements.currentModelChip.textContent = modelId || modelName || 'model'
    elements.currentModelChip.title = `${modelId || 'model'}${modelName && modelName !== modelId ? ` -> ${modelName}` : ''}`
    elements.currentModelChip.classList.toggle('can-select', canSelectModel)
    elements.currentModelChip.disabled = state.busy
  }

  function renderAttachments() {
    const attachmentItems = getAttachmentItems()
    elements.attachmentList.replaceChildren()
    elements.attachmentPanel.hidden = attachmentItems.length === 0
    elements.attachmentCount.textContent = `附件 ${attachmentItems.length}`
    attachmentItems.forEach((attachment) => {
      const chip = document.createElement('div')
      chip.className = 'attachment-chip'
      const chipName = document.createElement('span')
      chipName.className = 'attachment-chip-name'
      chipName.textContent = attachment.name
      const chipMeta = document.createElement('span')
      chipMeta.className = 'attachment-chip-meta'
      chipMeta.textContent = formatAttachmentMeta(attachment.name)
      const removeButton = document.createElement('button')
      removeButton.type = 'button'
      removeButton.className = 'attachment-remove'
      removeButton.textContent = '×'
      removeButton.setAttribute('aria-label', `删除附件 ${attachment.name}`)
      removeButton.disabled = state.busy || !attachment.id
      removeButton.addEventListener('click', () => removeAttachment(attachment.id))
      chip.append(chipName, chipMeta, removeButton)
      elements.attachmentList.append(chip)
    })
    elements.clearAttachments.disabled = state.busy || attachmentItems.length === 0
  }

  function getAttachmentItems() {
    const items = state.snapshot?.pendingAttachmentItems
    if (Array.isArray(items)) return items
    return (state.snapshot?.pendingAttachmentNames || []).map((name) => ({ id: name, name }))
  }

  function renderSessions() {
    const sessions = state.sessions?.sessions || []
    const activeNodeId = state.sessions?.activeNodeId || state.selectedNodeId || state.snapshot?.focusedNodeId || ''
    const tree = state.snapshot?.workTreeState
    const node = tree?.nodes?.[activeNodeId]
    elements.sessionNodeLabel.textContent = node?.name || activeNodeId || '当前节点'
    elements.sessionSelect.replaceChildren()
    if (!sessions.length) {
      const option = document.createElement('option')
      option.value = ''
      option.textContent = 'No sessions'
      elements.sessionSelect.append(option)
    } else {
      sessions.forEach((session) => {
        const option = document.createElement('option')
        option.value = session.id
        option.textContent = `${session.status === 'archived' ? '[存档] ' : ''}${session.name} · ${session.turnCount} turns`
        option.selected = session.isActive
        elements.sessionSelect.append(option)
      })
    }
    elements.sessionSelect.disabled = state.busy || sessions.length === 0
    elements.newSession.disabled = state.busy || !activeNodeId
    elements.archiveSession.disabled = state.busy || !state.sessions?.activeSessionId || state.sessions?.activeStatus === 'archived'
    elements.exportSession.disabled = state.busy || !state.sessions?.activeSessionId
    elements.exportNodeMemory.disabled = state.busy || !activeNodeId
  }

  function renderAccountCard() {
    const account = state.settings?.account?.current
    if (!account) {
      elements.accountAvatar.textContent = 'P'
      elements.accountName.textContent = '未登录'
      elements.accountEmail.textContent = '点击齿轮登录或加入账号'
      return
    }
    elements.accountAvatar.textContent = initials(account.displayName || account.email)
    elements.accountName.textContent = account.displayName
    elements.accountEmail.textContent = `${account.email} · ${account.role}`
  }

  function renderSegments() {
    const shell = state.shell || {}
    elements.modeSegment.querySelectorAll('button[data-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.mode === shell.chatMode)
      button.disabled = state.busy
    })
    elements.thinkingSegment.querySelectorAll('button[data-thinking]').forEach((button) => {
      button.classList.toggle('active', button.dataset.thinking === shell.thinkingMode)
      button.disabled = state.busy
    })
    elements.worktreeViewToggle.querySelectorAll('button[data-worktree-view]').forEach((button) => {
      button.classList.toggle('active', button.dataset.worktreeView === state.worktreeView)
    })
  }

  function renderWorktree() {
    elements.worktreeList.replaceChildren()
    const tree = state.snapshot?.workTreeState
    const nodes = tree?.nodes || {}
    const rootId = tree?.rootNodeId || Object.keys(nodes)[0]
    elements.worktreeCount.textContent = String(Object.keys(nodes).length)

    if (!rootId || Object.keys(nodes).length === 0) {
      const empty = document.createElement('div')
      empty.className = 'empty-sidebar'
      empty.textContent = 'No WorkTree nodes'
      elements.worktreeList.append(empty)
      renderWorktreeDetail()
      return
    }

    if (state.worktreeView === 'graph') {
      const graph = buildWorktreeGraph(rootId, nodes)
      if (graph) {
        elements.worktreeList.append(graph)
      }
    } else {
      const ordered = []
      collectNodes(rootId, nodes, ordered, 0)
      ordered.forEach(({ node, depth }) => {
        if (state.globalSearch && !subtreeMatchesWorktreeQuery(node, nodes)) return
        elements.worktreeList.append(buildExplorerWorktreeRow(node, depth, nodes))
      })
    }

    if (!elements.worktreeList.childElementCount) {
      const empty = document.createElement('div')
      empty.className = 'empty-sidebar'
      empty.textContent = state.globalSearch ? 'No matching nodes' : 'No WorkTree nodes'
      elements.worktreeList.append(empty)
    }

    renderWorktreeDetail()
  }

  function collectNodes(nodeId, nodes, output, depth) {
    const node = nodes[nodeId]
    if (!node) return
    output.push({ node, depth })
    if (state.collapsedNodes[nodeId]) return
    ;(node.childrenIds || []).forEach((childId) => collectNodes(childId, nodes, output, depth + 1))
  }

  function buildExplorerWorktreeRow(node, depth, nodes) {
    const row = document.createElement('div')
    row.className = 'tree-row'
    row.style.paddingLeft = `${depth * 12}px`

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'tree-toggle'
    const hasChildren = (node.childrenIds || []).length > 0
    toggle.textContent = hasChildren ? (state.collapsedNodes[node.id] ? '+' : '−') : '·'
    toggle.disabled = !hasChildren
    toggle.addEventListener('click', (event) => {
      event.stopPropagation()
      if (!hasChildren) return
      state.collapsedNodes[node.id] = !state.collapsedNodes[node.id]
      renderWorktree()
    })

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tree-node'
    if (node.id === state.selectedNodeId) button.classList.add('selected')
    if (node.id === state.snapshot?.focusedNodeId) button.classList.add('focused')
    if (state.globalSearch && !worktreeSearchableText(node).includes(state.globalSearch)) button.classList.add('context-match')
    button.addEventListener('mouseenter', () => {
      state.hoveredNodeId = node.id
      renderWorktreeDetail()
    })
    button.addEventListener('click', () => {
      void selectNode(node.id)
    })
    button.addEventListener('contextmenu', (event) => openNodeContextMenu(event, node.id))

    const main = document.createElement('div')
    main.className = 'tree-main'
    const title = document.createElement('div')
    title.className = 'tree-title'
    title.textContent = node.name || node.id
    const agent = document.createElement('div')
    agent.className = 'tree-agent'
    agent.textContent = `${agentLabel(node)}${agentModelLabel(node) ? ` · ${agentModelLabel(node)}` : ''}`
    const provider = document.createElement('div')
    provider.className = 'tree-provider'
    provider.textContent = node.metadata?.agentProvider || node.progress?.summary || ''
    main.append(title, agent, provider)

    const status = document.createElement('span')
    status.className = `tree-status ${node.progress?.status || ''}`
    status.textContent = formatNodeStatus(node)
    button.append(main, status)
    row.append(toggle, button)
    return row
  }

  function buildWorktreeGraph(nodeId, nodes) {
    const node = nodes[nodeId]
    if (!node) return null
    if (state.globalSearch && !subtreeMatchesWorktreeQuery(node, nodes)) return null

    const branch = document.createElement('div')
    branch.className = 'graph-branch'

    const card = document.createElement('button')
    card.type = 'button'
    card.className = 'graph-node'
    if (node.id === state.selectedNodeId) card.classList.add('selected')
    if (node.id === state.snapshot?.focusedNodeId) card.classList.add('focused')
    card.addEventListener('mouseenter', () => {
      state.hoveredNodeId = node.id
      renderWorktreeDetail()
    })
    card.addEventListener('click', () => {
      void selectNode(node.id)
    })
    card.addEventListener('contextmenu', (event) => openNodeContextMenu(event, node.id))

    const title = document.createElement('div')
    title.className = 'graph-node-title'
    title.textContent = node.name || node.id
    const meta = document.createElement('div')
    meta.className = 'graph-node-meta'
    meta.textContent = `${agentLabel(node)}${agentModelLabel(node) ? ` · ${agentModelLabel(node)}` : ''}`
    const status = document.createElement('div')
    status.className = 'graph-node-status'
    status.textContent = formatNodeStatus(node)
    card.append(title, meta, status)
    branch.append(card)

    const visibleChildren = (node.childrenIds || [])
      .map((childId) => buildWorktreeGraph(childId, nodes))
      .filter(Boolean)
    if (visibleChildren.length) {
      const children = document.createElement('div')
      children.className = 'graph-children'
      visibleChildren.forEach((child) => children.append(child))
      branch.append(children)
    }

    return branch
  }

  function renderWorktreeDetail() {
    const tree = state.snapshot?.workTreeState
    const nodes = tree?.nodes || {}
    const node = getWorkbenchNode(nodes)
    elements.worktreeDetail.replaceChildren()
    if (!node) {
      elements.worktreeDetail.textContent = '切换到节点后，这里显示当前聚焦节点的状态。'
      return
    }

    const activeSession = getActiveSessionSummary()
    const title = document.createElement('div')
    title.className = 'worktree-detail-title'
    title.textContent = `聚焦节点状态 · ${node.name || node.id}`
    const lines = [
      `ID: ${node.id}`,
      `Desktop selected: ${state.selectedNodeId || '-'}`,
      `Runtime focused: ${state.snapshot?.focusedNodeId || '-'}`,
      `Session: ${activeSession ? `${activeSession.name} · ${activeSession.sessionEpoch}` : '未激活'}`,
      `Agent: ${agentLabel(node)}`,
      `Model: ${agentModelLabel(node) || 'unknown'}`,
      `Provider: ${node.metadata?.agentProvider || 'unknown'}`,
      `Status: ${formatNodeStatus(node)}`,
      `WorkArea: ${state.snapshot?.activeWorkAreaId || '-'}`,
      `Goal: ${node.goal || '-'}`,
      `Summary: ${node.progress?.summary || '-'}`,
      `Areas: ${(node.grant?.workAreaIds || []).length}`,
      `Capabilities: ${(node.grant?.capabilities || []).join(', ') || '-'}`,
    ]
    const body = document.createElement('div')
    body.className = 'worktree-detail-body'
    lines.forEach((line) => {
      const item = document.createElement('div')
      item.className = 'worktree-detail-line'
      item.textContent = line
      body.append(item)
    })
    elements.worktreeDetail.append(title, body)
  }

  function subtreeMatchesWorktreeQuery(node, nodes) {
    if (worktreeSearchableText(node).includes(state.globalSearch || '')) return true
    return (node.childrenIds || []).some((childId) => {
      const child = nodes[childId]
      return child ? subtreeMatchesWorktreeQuery(child, nodes) : false
    })
  }

  function worktreeSearchableText(node) {
    return [
      node.name,
      node.id,
      node.areaAgentId,
      node.goal,
      node.progress?.status,
      node.progress?.summary,
      node.metadata?.agentName,
      node.metadata?.agentId,
      node.metadata?.agentModelId,
      node.metadata?.agentModelName,
      node.metadata?.agentProvider,
    ].filter(Boolean).join(' ').toLowerCase()
  }

  function renderPermissions() {
    const tree = state.snapshot?.workTreeState
    const nodes = tree?.nodes || {}
    const selected = getWorkbenchNode(nodes) || nodes[tree?.rootNodeId]
    elements.permissionChips.replaceChildren()
    if (!selected) {
      elements.permissionNode.textContent = '-'
      elements.permissionMeta.textContent = '-'
      return
    }
    const focusedLabel = selected.id === state.snapshot?.focusedNodeId ? '当前聚焦' : '已选节点'
    elements.permissionNode.textContent = `${focusedLabel}: ${selected.name || selected.id}`
    ;(selected.grant?.capabilities || []).forEach((capability) => {
      const chip = document.createElement('span')
      chip.className = 'chip'
      chip.textContent = capability
      elements.permissionChips.append(chip)
    })
    const areas = selected.grant?.workAreaIds || []
    const resources = selected.grant?.resourceIds || []
    elements.permissionMeta.textContent = `permission=${state.snapshot?.permissionNodeLabel || selected.id} · areas=${areas.length || 0} · resources=${resources.length || 'all'}`
  }

  function renderTurns() {
    const shouldStick = state.autoScroll || isNearBottom(elements.conversation)
    const previousScrollTop = elements.conversation.scrollTop
    elements.conversation.replaceChildren()
    const query = state.globalSearch
    const visibleTurns = state.turns.filter((turn) => !query || matchesTurn(turn, query))
    elements.searchResultLabel.textContent = query ? `${visibleTurns.length}/${state.turns.length} turns` : ''
    if (!visibleTurns.length) {
      const empty = document.createElement('div')
      empty.className = 'empty-state'
      empty.textContent = query ? 'No matching turns' : 'Ready'
      elements.conversation.append(empty)
      renderSelectedTurnLabel()
      return
    }
    visibleTurns.forEach((turn) => {
      const node = document.createElement('article')
      node.className = `turn ${turn.role}${turn.id === state.selectedTurnId ? ' selected' : ''}`
      node.dataset.turnId = turn.id
      node.tabIndex = 0
      node.addEventListener('click', (event) => {
        if (event.target.closest('button')) return
        if (selectedConversationText()) return
        selectTurn(turn.id)
      })
      const header = document.createElement('div')
      header.className = 'turn-header'
      const title = document.createElement('div')
      title.className = 'turn-title'
      const role = document.createElement('span')
      role.className = 'role-badge'
      role.textContent = roleLabel(turn.role)
      const meta = document.createElement('span')
      meta.className = 'turn-meta'
      meta.textContent = turnMeta(turn)
      title.append(role, meta)
      const actions = document.createElement('div')
      actions.className = 'turn-actions'
      actions.append(actionButton('Copy', () => copyText(turn.text)), actionButton('Quote', () => quoteText(turn.text)))
      if (turn.role === 'user' && turn.meta?.canReturn) actions.append(actionButton('Return', () => returnTurn(turn)))
      if (turn.role === 'user' && turn.meta?.canFork) actions.append(actionButton('Fork', () => forkTurn(turn)))
      if (turn.role === 'user') actions.append(actionButton('Run', () => rerunTurn(turn)))
      const content = document.createElement('div')
      content.className = 'turn-content-stack'
      renderTurnText(content, turn.text, `turn-${turn.id}`)
      renderTurnFooter(content, turn)
      header.append(title, actions)
      node.append(header, content)
      elements.conversation.append(node)
    })
    if (state.busy || state.liveOutput.trim()) {
      const liveNode = document.createElement('article')
      liveNode.className = 'turn system live-runtime'
      const header = document.createElement('div')
      header.className = 'turn-header'
      const title = document.createElement('div')
      title.className = 'turn-title'
      const role = document.createElement('span')
      role.className = 'role-badge'
      role.textContent = 'Run'
      const meta = document.createElement('span')
      meta.className = 'turn-meta'
      meta.textContent = state.stopRequested ? 'Stopping' : 'Thinking'
      title.append(role, meta)
      header.append(title)
      const content = document.createElement('div')
      content.className = 'turn-content-stack'
      renderThinkingDetails(content, state.liveOutput.trim() || 'Waiting for runtime output...', `live-${state.activeRunId || 'pending'}`, 'Runtime thinking')
      liveNode.append(header, content)
      elements.conversation.append(liveNode)
    }
    renderSelectedTurnLabel()
    if (shouldStick) scrollToBottom(false)
    else elements.conversation.scrollTop = previousScrollTop
  }

  function actionButton(label, handler) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'turn-action'
    button.textContent = label
    button.addEventListener('click', handler)
    return button
  }

  function renderTurnText(parent, text, keyPrefix) {
    const parts = splitThinkingContent(text)
    const orderedParts = [
      ...parts.filter((part) => part.type === 'thinking'),
      ...parts.filter((part) => part.type !== 'thinking'),
    ]
    orderedParts.forEach((part, index) => {
      if (part.type === 'thinking') {
        renderThinkingDetails(parent, part.text, `${keyPrefix}-thinking-${index}`, 'Thinking')
      } else if (part.text.trim()) {
        appendTurnPre(parent, part.text)
      }
    })
  }

  function renderTurnFooter(parent, turn) {
    const label = turnRuntimeMeta(turn)
    if (!label) return
    const footer = document.createElement('div')
    footer.className = 'turn-runtime-meta'
    footer.textContent = label
    parent.append(footer)
  }

  function turnRuntimeMeta(turn) {
    if (turn.role !== 'assistant') return ''
    const meta = turn.meta || {}
    const model = meta.modelName || meta.modelId || turn.modelId || ''
    const tokens = Number(meta.totalTokens || 0)
    const toolUses = Number(meta.toolUses || 0)
    const durationMs = Number(meta.durationMs || 0)
    const parts = []
    if (model) parts.push(String(model))
    if (tokens > 0) parts.push(`${tokens} tok`)
    if (toolUses > 0) parts.push(`${toolUses} tools`)
    if (durationMs > 0) parts.push(`${(durationMs / 1000).toFixed(1)}s`)
    return parts.join(' · ')
  }

  function renderThinkingDetails(parent, text, key, label) {
    const details = document.createElement('details')
    details.className = 'thinking-details'
    details.open = Boolean(state.expandedThinkingBlocks[key])
    details.addEventListener('toggle', () => {
      state.expandedThinkingBlocks[key] = details.open
    })

    const summary = document.createElement('summary')
    summary.className = 'thinking-summary'
    summary.textContent = `${label} · ${formatContentSize(text)}`
    const content = document.createElement('pre')
    content.className = 'turn-content thinking-content'
    content.textContent = text
    details.append(summary, content)
    parent.append(details)
  }

  function appendTurnPre(parent, text) {
    const content = document.createElement('pre')
    content.className = 'turn-content'
    content.textContent = text
    parent.append(content)
  }

  function splitThinkingContent(text) {
    const value = String(text || '')
    const parts = []
    const pattern = /<think(?:ing)?[^>]*>([\s\S]*?)<\/think(?:ing)?>/gi
    let lastIndex = 0
    let match
    while ((match = pattern.exec(value)) !== null) {
      if (match.index > lastIndex) parts.push({ type: 'answer', text: value.slice(lastIndex, match.index) })
      parts.push({ type: 'thinking', text: match[1].trim() })
      lastIndex = pattern.lastIndex
    }
    if (lastIndex < value.length) parts.push({ type: 'answer', text: value.slice(lastIndex) })
    return parts.length ? parts : [{ type: 'answer', text: value }]
  }

  function formatContentSize(text) {
    const value = String(text || '')
    const lines = value.split(/\r?\n/).filter((line) => line.trim()).length
    if (lines > 1) return `${lines} lines`
    return `${value.length} chars`
  }

  function roleLabel(role) {
    if (role === 'user') return 'You'
    if (role === 'system') return 'Sys'
    return 'Pepa'
  }

  function turnMeta(turn) {
    const sessionEpoch = resolveTurnSessionEpoch(turn)
    const parts = [sessionEpoch ? `${formatTime(turn.createdAt)} (${sessionEpoch})` : formatTime(turn.createdAt)]
    if (turn.kind) parts.push(turn.kind)
    if (turn.mode) parts.push(turn.mode)
    return parts.join(' - ')
  }

  function renderSelectedTurnLabel() {
    const turn = getSelectedTurn()
    elements.selectedTurnLabel.textContent = turn ? `${roleLabel(turn.role)} · ${formatTime(turn.createdAt)}` : 'No turn selected'
  }

  function renderForkState() {
    elements.cancelFork.hidden = !state.pendingForkTurnId
  }

  function updateBusyState() {
    const archivedSession = state.sessions?.activeStatus === 'archived'
    elements.sendButton.disabled = state.busy ? state.stopRequested : archivedSession
    elements.sendButton.textContent = state.busy ? (state.stopRequested ? 'Stopping' : 'Stop') : 'Send'
    elements.sendButton.classList.toggle('stop', state.busy)
    elements.promptInput.disabled = false
    elements.addAttachment.disabled = state.busy
    elements.clearAttachments.disabled = state.busy || !getAttachmentItems().length
  }

  function handleSendButtonClick() {
    if (state.busy) {
      void stopCurrentRun()
      return
    }
    void submitPrompt()
  }

  async function setMode(mode) {
    try {
      state.busy = true
      renderChrome()
      const payload = await desktop.setMode(mode)
      applyServerState(payload)
      renderAll()
    } catch (error) {
      pushClientError(error)
    } finally {
      state.busy = false
      updateBusyState()
      renderChrome()
    }
  }

  async function setThinking(thinkingMode) {
    try {
      const payload = await desktop.setThinking(thinkingMode)
      applyServerState(payload)
      renderAll()
    } catch (error) {
      pushClientError(error)
    }
  }

  async function submitPrompt() {
    const text = elements.promptInput.value.trim()
    if (!text || state.busy) return
    if (state.sessions?.activeStatus === 'archived') {
      showStatusMessage('当前 session 已存档，请新建 session 后继续发送', true)
      return
    }
    elements.promptInput.value = ''
    resizeInput()
    hideCompletions()
    addInputHistory(text)
    await submitCommand(text)
  }

  async function submitCommand(text) {
    try {
      state.busy = true
      state.stopRequested = false
      state.liveOutput = ''
      const forkTurnId = state.pendingForkTurnId
      state.pendingForkTurnId = null
      renderForkState()
      updateBusyState()
      renderChrome()
      const payload = await desktop.submit(text, forkTurnId ? { forkTurnId } : undefined)
      state.activeRunId = null
      state.liveOutput = ''
      state.optimisticRunTurnId = null
      applyServerState(payload)
      renderAll()
      if (payload.error) pushClientError(payload.error)
    } catch (error) {
      pushClientError(error)
    } finally {
      state.busy = false
      state.stopRequested = false
      state.activeRunId = null
      state.liveOutput = ''
      state.optimisticRunTurnId = null
      updateBusyState()
      renderChrome()
      renderTurns()
      elements.promptInput.focus()
    }
  }

  async function stopCurrentRun() {
    if (!state.busy || state.stopRequested) return
    state.stopRequested = true
    updateBusyState()
    renderChrome()
    try {
      await desktop.stop()
    } catch (error) {
      state.stopRequested = false
      updateBusyState()
      renderChrome()
      pushClientError(error)
    }
  }

  async function refreshState() {
    hideMenus()
    try {
      const payload = await desktop.state()
      applyServerState(payload)
      renderAll()
    } catch (error) {
      pushClientError(error)
    }
  }

  async function selectNode(nodeId, sessionId) {
    if (!nodeId || state.busy) return
    try {
      state.selectedNodeId = nodeId
      state.hoveredNodeId = nodeId
      const payload = await desktop.selectSession(nodeId, sessionId)
      state.pendingForkTurnId = null
      state.liveOutput = ''
      applyServerState(payload)
      renderAll()
    } catch (error) {
      pushClientError(error)
    }
  }

  async function selectSession(sessionId) {
    const nodeId = state.sessions?.activeNodeId || state.selectedNodeId || state.snapshot?.focusedNodeId
    if (!nodeId || !sessionId) return
    await selectNode(nodeId, sessionId)
  }

  async function newSessionForSelectedNode() {
    const nodeId = state.sessions?.activeNodeId || state.selectedNodeId || state.snapshot?.focusedNodeId
    if (!nodeId || state.busy) return
    try {
      const payload = await desktop.newSession(nodeId)
      state.pendingForkTurnId = null
      state.liveOutput = ''
      applyServerState(payload)
      renderAll()
      showStatusMessage('已新建 session')
    } catch (error) {
      pushClientError(error)
    }
  }

  async function archiveCurrentSession() {
    if (state.busy) return
    try {
      const payload = await desktop.archiveSession()
      state.pendingForkTurnId = null
      state.liveOutput = ''
      applyServerState(payload)
      renderAll()
      showStatusMessage('当前 session 已存档')
    } catch (error) {
      pushClientError(error)
    }
  }

  async function exportSessionMemory() {
    if (state.busy || !state.sessions?.activeSessionId) return
    try {
      const result = await desktop.exportMemory({ kind: 'session', sessionId: state.sessions.activeSessionId })
      if (result?.canceled) return
      showStatusMessage(`Session 记忆已导出到 ${result.savedToPath || ''}`.trim())
    } catch (error) {
      pushClientError(error)
    }
  }

  async function exportNodeMemory() {
    const nodeId = state.sessions?.activeNodeId || state.selectedNodeId || state.snapshot?.focusedNodeId
    if (state.busy || !nodeId) return
    try {
      const result = await desktop.exportMemory({ kind: 'node', nodeId })
      if (result?.canceled) return
      showStatusMessage(`Node 记忆已导出到 ${result.savedToPath || ''}`.trim())
    } catch (error) {
      pushClientError(error)
    }
  }

  async function chooseProject(mode) {
    hideMenus()
    try {
      const payload = await desktop.openProject(mode)
      if (payload.canceled) return
      state.selectedNodeId = null
      state.hoveredNodeId = null
      state.pendingForkTurnId = null
      state.liveOutput = ''
      state.optimisticRunTurnId = null
      state.collapsedNodes = {}
      applyServerState(payload)
      state.settings = payload.settings || state.settings
      state.appearance = hydrateAppearance(state.settings?.appearanceText)
      applyAppearance(state.appearance)
      syncAppearanceInputs()
      renderAll()
      renderSettings()
      showStatusMessage(mode === 'new' ? '已切换到本地项目' : '已打开本地项目')
    } catch (error) {
      pushClientError(error)
    }
  }

  async function saveProjectState() {
    hideMenus()
    try {
      state.settings = await desktop.saveProject(collectProjectPayload())
      state.appearance = hydrateAppearance(state.settings?.appearanceText)
      applyAppearance(state.appearance)
      syncAppearanceInputs()
      renderSettings()
      renderAll()
      showStatusMessage('项目已保存')
    } catch (error) {
      pushClientError(error)
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function saveProjectStateAs() {
    hideMenus()
    try {
      const result = await desktop.saveProjectAs(collectProjectPayload())
      if (result?.canceled) return
      showStatusMessage(`项目配置已另存为 ${result.savedToPath || ''}`.trim())
    } catch (error) {
      pushClientError(error)
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function joinExternalProject() {
    hideMenus()
    const rawTarget = window.prompt('输入外部项目入口、邀请 capsule 或 join 目标', '')
    if (rawTarget === null) return
    const target = rawTarget.trim()
    if (!target) return
    const command = target.startsWith('/join ') ? target : `/join ${target}`
    await submitCommand(command)
  }

  function handlePromptInput() {
    if (!state.navigatingHistory) {
      state.historyIndex = -1
      state.historyDraft = ''
    }
    state.navigatingHistory = false
    resizeInput()
    refreshCompletions()
  }

  function handlePromptKeydown(event) {
    if (!elements.completionPanel.hidden && state.suggestions.length) {
      if (event.key === 'ArrowDown') { event.preventDefault(); state.suggestionIndex = (state.suggestionIndex + 1) % state.suggestions.length; renderCompletions(); return }
      if (event.key === 'ArrowUp') { event.preventDefault(); state.suggestionIndex = (state.suggestionIndex - 1 + state.suggestions.length) % state.suggestions.length; renderCompletions(); return }
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) { event.preventDefault(); acceptSuggestion(state.suggestions[state.suggestionIndex]); return }
      if (event.key === 'Escape') { event.preventDefault(); hideCompletions(); return }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      if (state.busy) return
      event.preventDefault()
      submitPrompt()
      return
    }
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && canNavigatePromptHistory(event)) {
      event.preventDefault()
      navigatePromptHistory(event.key === 'ArrowUp' ? -1 : 1)
    }
  }

  function canNavigatePromptHistory(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false
    if (!elements.completionPanel.hidden) return false
    const input = elements.promptInput
    if (input.selectionStart !== input.selectionEnd) return false
    const value = input.value
    const cursor = input.selectionStart
    if (!value.includes('\n')) return true
    if (event.key === 'ArrowUp') return value.slice(0, cursor).indexOf('\n') === -1
    return value.slice(cursor).indexOf('\n') === -1
  }

  function navigatePromptHistory(direction) {
    if (!state.inputHistory.length) return
    if (state.historyIndex === -1) state.historyDraft = elements.promptInput.value
    if (direction < 0) {
      state.historyIndex = Math.min(state.inputHistory.length - 1, state.historyIndex + 1)
    } else {
      state.historyIndex = Math.max(-1, state.historyIndex - 1)
    }
    const nextValue = state.historyIndex === -1
      ? state.historyDraft
      : state.inputHistory[state.inputHistory.length - 1 - state.historyIndex]
    state.navigatingHistory = true
    elements.promptInput.value = nextValue || ''
    elements.promptInput.setSelectionRange(elements.promptInput.value.length, elements.promptInput.value.length)
    resizeInput()
    hideCompletions()
  }

  function addInputHistory(text) {
    const value = String(text || '').trim()
    if (!value) return
    state.inputHistory = [...state.inputHistory.filter((entry) => entry !== value), value].slice(-100)
    state.historyIndex = -1
    state.historyDraft = ''
  }

  function syncInputHistoryFromTurns() {
    const history = []
    for (const turn of state.turns) {
      if (turn.role !== 'user') continue
      const value = String(turn.text || '').trim()
      if (!value) continue
      const existingIndex = history.indexOf(value)
      if (existingIndex >= 0) history.splice(existingIndex, 1)
      history.push(value)
    }
    state.inputHistory = history.slice(-100)
  }

  function resizeInput() {
    elements.promptInput.style.height = 'auto'
    elements.promptInput.style.height = `${Math.min(elements.promptInput.scrollHeight, 180)}px`
  }

  async function refreshCompletions() {
    const line = elements.promptInput.value
    if (!line.trimStart().startsWith('/')) { hideCompletions(); return }
    const seq = ++state.completionSeq
    try {
      const payload = await desktop.completions(line)
      if (seq !== state.completionSeq) return
      state.suggestions = payload.suggestions || []
      state.suggestionIndex = 0
      renderCompletions()
    } catch {
      hideCompletions()
    }
  }

  function renderCompletions() {
    elements.completionPanel.replaceChildren()
    if (!state.suggestions.length) { hideCompletions(); return }
    state.suggestions.forEach((suggestion, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `completion-item${index === state.suggestionIndex ? ' active' : ''}`
      button.addEventListener('mousedown', (event) => event.preventDefault())
      button.addEventListener('click', () => acceptSuggestion(suggestion))
      const value = document.createElement('span')
      value.className = 'completion-value'
      value.textContent = suggestion.value
      const detail = document.createElement('span')
      detail.className = 'completion-detail'
      detail.textContent = suggestion.description || ''
      const category = document.createElement('span')
      category.className = 'completion-category'
      category.textContent = suggestion.category || 'Command'
      button.append(value, detail, category)
      elements.completionPanel.append(button)
    })
    elements.completionPanel.hidden = false
  }

  function hideCompletions() {
    state.suggestions = []
    elements.completionPanel.hidden = true
    elements.completionPanel.replaceChildren()
  }

  function acceptSuggestion(suggestion) {
    if (!suggestion) return
    elements.promptInput.value = completionInsertText(suggestion)
    elements.promptInput.focus()
    elements.promptInput.setSelectionRange(elements.promptInput.value.length, elements.promptInput.value.length)
    resizeInput()
    hideCompletions()
  }

  function completionInsertText(suggestion) {
    const value = typeof suggestion === 'string' ? suggestion : suggestion?.value || ''
    if (!/[<[]/.test(value)) return value.endsWith(' ') ? value : `${value} `
    return `${value.replace(/\s+(\[[^\]]+\]|<[^>]+>).*/, '')} `
  }

  function selectTurn(id) {
    state.selectedTurnId = id
    elements.conversation.querySelectorAll('.turn[data-turn-id]').forEach((turnElement) => {
      turnElement.classList.toggle('selected', turnElement.dataset.turnId === id)
    })
    renderSelectedTurnLabel()
  }
  function getSelectedTurn() { return state.turns.find((turn) => turn.id === state.selectedTurnId) || null }

  function openTurnContextMenu(event) {
    const turnElement = event.target.closest('.turn')
    if (!turnElement) return
    event.preventDefault()
    selectTurn(turnElement.dataset.turnId)
    state.contextMenu = { kind: 'turn', targetId: turnElement.dataset.turnId }
    showContextMenu(event.clientX, event.clientY, [
      { action: 'copy', label: 'Copy' },
      { action: 'quote', label: 'Quote' },
      { action: 'rerun', label: 'Run Again' },
    ])
  }

  function openNodeContextMenu(event, nodeId) {
    event.preventDefault()
    event.stopPropagation()
    state.selectedNodeId = nodeId
    state.hoveredNodeId = nodeId
    renderWorktree()
    renderPermissions()
    state.contextMenu = { kind: 'node', targetId: nodeId }
    const node = getWorktreeNode(nodeId)
    const suspended = node?.progress?.status === 'suspended'
    const items = [
      { action: 'enter-node', label: '进入节点' },
      { action: 'new-child-node', label: '创建子节点' },
      { action: 'change-node-goal', label: '修改目标' },
      { action: suspended ? 'resume-node' : 'freeze-node', label: suspended ? '恢复节点' : '冻结节点' },
      { action: 'new-node-session', label: '新建 Session' },
      { action: 'export-node-memory', label: '导出 Node' },
    ]
    if (canSelectNodeModel(node, state.snapshot)) items.splice(3, 0, { action: 'change-node-model', label: '修改模型' })
    showContextMenu(event.clientX, event.clientY, items)
  }

  async function openCurrentModelContextMenu(event) {
    event.preventDefault()
    event.stopPropagation()
    if (state.busy) return
    const snapshot = state.snapshot || {}
    const node = getWorktreeNode(snapshot.focusedNodeId)
    if (!canSelectNodeModel(node, snapshot)) {
      showStatusMessage('当前用户没有修改当前节点模型的权限', true)
      return
    }
    state.contextMenu = { kind: 'current-model', targetId: snapshot.focusedNodeId || null }
    const items = await getCurrentModelMenuItems()
    showContextMenu(event.clientX, event.clientY, items)
  }

  function showContextMenu(clientX, clientY, items) {
    elements.contextMenu.replaceChildren()
    items.forEach((item) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.action = item.action
      if (item.value) button.dataset.value = item.value
      button.textContent = item.label
      if (item.title) button.title = item.title
      elements.contextMenu.append(button)
    })
    elements.contextMenu.style.left = `${clientX}px`
    elements.contextMenu.style.top = `${clientY}px`
    elements.contextMenu.hidden = false
  }

  function hideContextMenu() {
    elements.contextMenu.hidden = true
    state.contextMenu = { kind: null, targetId: null }
  }

  function handleContextMenuAction(event) {
    const button = event.target.closest('button[data-action]')
    const action = button?.dataset.action
    if (!action) return
    const value = button.dataset.value || ''
    const context = state.contextMenu
    hideContextMenu()
    if (context.kind === 'turn') {
      const turn = state.turns.find((entry) => entry.id === context.targetId)
      if (!turn) return
      if (action === 'copy') copyText(turn.text)
      if (action === 'quote') quoteText(turn.text)
      if (action === 'rerun') rerunTurn(turn)
      return
    }
    if (context.kind === 'node' && context.targetId) {
      void handleNodeContextMenuAction(action, context.targetId)
      return
    }
    if (context.kind === 'current-model') {
      void handleCurrentModelMenuAction(action, value)
    }
  }

  async function handleCurrentModelMenuAction(action, value) {
    if (state.busy) return
    if (action === 'switch-current-model' && value) {
      await switchCurrentNodeModel(value)
      return
    }
    if (action === 'prompt-current-model') await promptCurrentNodeModel()
  }

  async function handleNodeContextMenuAction(action, nodeId) {
    const node = getWorktreeNode(nodeId)
    if (!node || state.busy) return
    if (action === 'enter-node') { await selectNode(nodeId); return }
    if (action === 'new-child-node') { await createChildNodeFromMenu(node); return }
    if (action === 'change-node-goal') { await changeNodeGoalFromMenu(node); return }
    if (action === 'change-node-model') { await changeNodeModelFromMenu(node); return }
    if (action === 'freeze-node') { await runNodeScopedCommand(node.id, '/node freeze 手动冻结'); return }
    if (action === 'resume-node') { await runNodeScopedCommand(node.id, '/node resume 手动恢复'); return }
    if (action === 'new-node-session') { await newSessionForNode(node.id); return }
    if (action === 'export-node-memory') await exportNodeMemoryForNode(node.id)
  }

  async function createChildNodeFromMenu(parentNode) {
    const rawName = window.prompt('子节点名称（建议 kebab-case）', '')
    if (rawName === null) return
    const name = toCommandToken(rawName)
    if (!name) return
    const rawAgent = window.prompt('Agent 名称（留空自动生成）', name)
    if (rawAgent === null) return
    const agent = toCommandToken(rawAgent)
    const rawModel = window.prompt('模型 ID（留空使用 worker 默认模型）', '')
    if (rawModel === null) return
    const modelId = rawModel.trim()
    const rawGoal = window.prompt('目标 / Goal', parentNode.goal ? `处理 ${parentNode.name} 的子任务` : '')
    if (rawGoal === null) return
    const goal = rawGoal.trim()
    if (!goal) return
    const parts = ['/node create', name]
    if (agent) parts.push('--agent', agent)
    if (modelId) parts.push('--model', modelId)
    parts.push(goal)
    await runNodeScopedCommand(parentNode.id, parts.join(' '))
  }

  async function changeNodeGoalFromMenu(node) {
    const rawGoal = window.prompt('新的节点目标', node.goal || '')
    if (rawGoal === null) return
    const goal = rawGoal.trim()
    if (!goal || goal === node.goal) return
    await runNodeScopedCommand(node.id, `/node goal force ${goal}`)
  }

  async function changeNodeModelFromMenu(node) {
    if (!canSelectNodeModel(node, state.snapshot)) {
      showStatusMessage('当前用户没有修改该节点模型的权限', true)
      return
    }
    const currentModel = agentModelLabel(node)
    const rawModel = window.prompt('新的模型 ID', currentModel || state.snapshot?.modelId || '')
    if (rawModel === null) return
    const modelId = rawModel.trim()
    if (!modelId || modelId === currentModel) return
    await runNodeScopedCommand(node.id, `/node model ${modelId}`)
  }

  async function switchCurrentNodeModel(modelId) {
    const currentModel = state.snapshot?.focusedNodeModelId || state.snapshot?.modelId || ''
    if (!modelId || modelId === currentModel) return
    await submitCommand(`/node model ${modelId}`)
  }

  async function promptCurrentNodeModel() {
    const currentModel = state.snapshot?.focusedNodeModelId || state.snapshot?.modelId || ''
    const rawModel = window.prompt('新的模型 ID', currentModel)
    if (rawModel === null) return
    await switchCurrentNodeModel(rawModel.trim())
  }

  async function getCurrentModelMenuItems() {
    try {
      const payload = await desktop.completions('/node model ')
      const currentModel = state.snapshot?.focusedNodeModelId || state.snapshot?.modelId || ''
      const seen = new Set()
      const items = (payload.suggestions || [])
        .map((suggestion) => normalizeModelSuggestion(suggestion))
        .filter((item) => item && !seen.has(item.value) && seen.add(item.value))
        .filter((item) => item.value !== currentModel)
        .slice(0, 12)
      if (items.length) return items
    } catch {
      // fall through to prompt item
    }
    return [{ action: 'prompt-current-model', label: '输入模型 ID' }]
  }

  function normalizeModelSuggestion(suggestion) {
    const value = typeof suggestion === 'string' ? suggestion : suggestion?.value || ''
    const match = value.match(/^\/node\s+model\s+([^\s<[]+)/i)
    if (!match) return null
    const modelId = match[1]
    const description = typeof suggestion === 'object' ? suggestion.description || suggestion.detail || '' : ''
    return {
      action: 'switch-current-model',
      value: modelId,
      label: description ? `${modelId} · ${description}` : modelId,
      title: modelId,
    }
  }

  async function runNodeScopedCommand(nodeId, command) {
    await selectNode(nodeId)
    await submitCommand(command)
  }

  async function newSessionForNode(nodeId) {
    if (!nodeId || state.busy) return
    try {
      const payload = await desktop.newSession(nodeId)
      state.pendingForkTurnId = null
      state.liveOutput = ''
      applyServerState(payload)
      renderAll()
      showStatusMessage('已新建 session')
    } catch (error) {
      pushClientError(error)
    }
  }

  async function exportNodeMemoryForNode(nodeId) {
    if (state.busy || !nodeId) return
    try {
      const result = await desktop.exportMemory({ kind: 'node', nodeId })
      if (result?.canceled) return
      showStatusMessage(`Node 记忆已导出到 ${result.savedToPath || ''}`.trim())
    } catch (error) {
      pushClientError(error)
    }
  }

  function toCommandToken(value) {
    return String(value || '').trim().replace(/\s+/g, '-').replace(/[^\w.-]/g, '').slice(0, 48)
  }

  function refreshSelectionActions() { elements.selectionActions.hidden = !selectedConversationText() }
  function selectedConversationText() {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed) return ''
    if (!elements.conversation.contains(selection.anchorNode) || !elements.conversation.contains(selection.focusNode)) return ''
    return selection.toString().trim()
  }
  function copySelectedText() { const text = selectedConversationText(); if (text) copyText(text) }
  function quoteSelectedText() { const text = selectedConversationText(); if (text) quoteText(text) }
  function quoteText(text) {
    const quoted = text.split('\n').map((line) => `> ${line}`).join('\n')
    const prefix = elements.promptInput.value.trim() ? `${elements.promptInput.value}\n` : ''
    elements.promptInput.value = `${prefix}${quoted}\n`
    resizeInput()
    elements.promptInput.focus()
  }
  function rerunTurn(turn) {
    if (!turn || turn.role !== 'user') return
    elements.promptInput.value = turn.text
    resizeInput()
    elements.promptInput.focus()
  }
  async function returnTurn(turn) {
    if (!turn?.id || state.busy) return
    try {
      const payload = await desktop.returnTurn(turn.id)
      state.pendingForkTurnId = null
      applyServerState(payload)
      renderAll()
      showStatusMessage('已返回到该轮之前的会话状态')
    } catch (error) {
      pushClientError(error)
    }
  }
  function forkTurn(turn) {
    if (!turn?.id || state.busy) return
    state.pendingForkTurnId = turn.id
    elements.promptInput.value = turn.text
    resizeInput()
    renderChrome()
    renderForkState()
    elements.promptInput.focus()
    showStatusMessage('Fork 已准备好，下一次发送会从该轮分支')
  }
  function clearPendingFork() {
    state.pendingForkTurnId = null
    renderChrome()
    renderForkState()
  }
  async function copyText(text) { await desktop.copy(text) }
  function handleConversationScroll() { state.autoScroll = isNearBottom(elements.conversation) }
  function isNearBottom(element) { return element.scrollTop + element.clientHeight >= element.scrollHeight - 24 }
  function scrollToBottom(force) { if (force) state.autoScroll = true; elements.conversation.scrollTop = elements.conversation.scrollHeight }
  function pushClientError(error) {
    showStatusMessage(error instanceof Error ? error.message : String(error), true)
    state.turns = [...state.turns, { id: `client-error-${Date.now()}`, role: 'system', text: error instanceof Error ? error.message : String(error), createdAt: new Date().toISOString(), kind: 'client-error' }]
    renderAll()
  }

  function handleRuntimeEvent(event) {
    if (!event || !event.type) return
    if (event.type === 'run-started') {
      state.activeRunId = event.requestId
      state.liveOutput = ''
      state.stopRequested = false
      if (event.text && !state.optimisticRunTurnId) {
        state.optimisticRunTurnId = `optimistic-${event.requestId}`
        state.turns = [
          ...state.turns,
          {
            id: state.optimisticRunTurnId,
            role: 'user',
            text: event.text,
            createdAt: new Date().toISOString(),
            kind: 'input',
            mode: state.shell?.chatMode,
            thinkingMode: state.shell?.thinkingMode,
          },
        ]
      }
      renderChrome()
      renderTurns()
      return
    }
    if (event.type === 'run-output') {
      if (state.activeRunId && event.requestId !== state.activeRunId) return
      state.activeRunId = event.requestId
      state.liveOutput = trimLiveOutput(`${state.liveOutput}${event.chunk || ''}`)
      renderChrome()
      renderTurns()
      return
    }
    if (event.type === 'run-stopping') {
      if (state.activeRunId && event.requestId !== state.activeRunId) return
      state.stopRequested = true
      renderChrome()
      renderTurns()
      return
    }
    if (event.type === 'run-finished') {
      if (state.activeRunId && event.requestId !== state.activeRunId) return
      state.stopRequested = false
      state.optimisticRunTurnId = null
      renderChrome()
    }
  }

  function openSettings(tab) {
    hideMenus()
    elements.settingsModal.hidden = false
    setSettingsTab(tab || 'providers')
    renderSettings()
  }
  function closeSettings() { elements.settingsModal.hidden = true }
  function setSettingsTab(tab) {
    document.querySelectorAll('[data-settings-tab]').forEach((button) => button.classList.toggle('active', button.dataset.settingsTab === tab))
    document.querySelectorAll('[data-settings-pane]').forEach((pane) => pane.classList.toggle('active', pane.dataset.settingsPane === tab))
  }

  function renderSettings() {
    if (!state.settings) return
    if (document.activeElement !== elements.providersEditor) elements.providersEditor.value = state.settings.providersText || ''
    if (document.activeElement !== elements.modelsEditor) elements.modelsEditor.value = state.settings.modelsText || ''
    syncAppearanceInputs()
    if (document.activeElement !== elements.appearanceEditor) elements.appearanceEditor.value = state.settings.appearanceText || serializeAppearance(state.appearance)
    renderAccountSettings()
  }

  async function saveConfig(kind, options) {
    const editor = kind === 'providers'
      ? elements.providersEditor
      : kind === 'models'
        ? elements.modelsEditor
        : elements.appearanceEditor
    const quietSuccess = Boolean(options?.quietSuccess)
    try {
      state.settings = await desktop.saveConfig(kind, editor.value)
      if (kind === 'appearance') {
        state.appearance = hydrateAppearance(state.settings?.appearanceText)
        applyAppearance(state.appearance)
        syncAppearanceInputs()
      }
      if (!quietSuccess) showSettingsMessage(`${kind}.json saved`)
      renderSettings()
      renderAll()
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  function renderAccountSettings() {
    const accountState = state.settings?.account
    const current = accountState?.current
    elements.settingsAccountSummary.replaceChildren()
    const summaryRows = current
      ? [
          ['使用中', current.displayName],
          ['邮箱', current.email],
          ['状态', `${current.role} · ${current.status}`],
          ['说明', '上方 Add/Login 只负责生成本地会话；下方 Saved accounts 有有效会话后可直接 Switch。'],
        ]
      : [
          ['使用中', '未选择账号'],
          ['账号文件', accountState?.dataFile || '-'],
          ['说明', '先在上方 Add/Login 登录一次；只要本地会话还有效，下方就可以直接 Switch。'],
        ]
    summaryRows.forEach(([label, value]) => {
      const row = document.createElement('div')
      row.className = 'account-summary-row'
      const key = document.createElement('span')
      key.className = 'account-summary-key'
      key.textContent = label
      const body = document.createElement('span')
      body.className = 'account-summary-value'
      body.textContent = value
      row.append(key, body)
      elements.settingsAccountSummary.append(row)
    })
    elements.accountList.replaceChildren()
    ;(accountState?.accounts || []).forEach((account) => {
      const row = document.createElement('div')
      row.className = `account-row${account.isPreferred ? ' active' : ''}`
      const copy = document.createElement('div')
      const title = document.createElement('div')
      title.className = 'account-row-title'
      title.textContent = account.user.displayName
      const meta = document.createElement('div')
      meta.className = 'account-row-meta'
      meta.textContent = `${account.user.email} · ${account.hasValidSession ? `${account.activeSessions} active session${account.activeSessions > 1 ? 's' : ''} · 可直接 Switch` : '需要先在上方 Add/Login 登录一次'}${account.isPreferred ? ' · 使用中' : ''}`
      copy.append(title, meta)
      const actions = document.createElement('div')
      actions.className = 'account-row-actions'
      const switchButton = document.createElement('button')
      switchButton.type = 'button'
      switchButton.textContent = account.isPreferred ? 'Using' : account.hasValidSession ? 'Switch' : 'Login'
      switchButton.disabled = account.isPreferred
      switchButton.addEventListener('click', () => {
        if (!account.hasValidSession) {
          focusLoginForAccount(account.user.email)
          return
        }
        void switchAccount(account.user.id)
      })
      const logoutButton = document.createElement('button')
      logoutButton.type = 'button'
      logoutButton.className = 'danger-link'
      logoutButton.textContent = 'Logout'
      logoutButton.disabled = !account.hasValidSession
      logoutButton.addEventListener('click', () => logoutSavedAccount(account))
      actions.append(switchButton, logoutButton)
      row.append(copy, actions)
      elements.accountList.append(row)
    })
  }

  async function loginAccount(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = formData(form)
    try {
      const account = await desktop.auth({ action: 'login', email: data.email, password: data.password })
      state.settings.account = account
      if (form?.reset) form.reset()
      showSettingsMessage('Logged in')
      renderAll()
      renderSettings()
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function registerAccount(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = formData(form)
    if (data.password !== data.confirmPassword) {
      showSettingsMessage('Passwords do not match', true)
      return
    }
    try {
      const account = await desktop.auth({ action: 'register', displayName: data.displayName, email: data.email, password: data.password })
      state.settings.account = account
      if (form?.reset) form.reset()
      showSettingsMessage('Account added')
      renderAll()
      renderSettings()
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function logoutAccount() {
    try {
      const account = await desktop.auth({ action: 'logout' })
      state.settings.account = account
      showSettingsMessage('Logged out')
      renderAll()
      renderSettings()
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  function focusLoginForAccount(email) {
    const emailInput = elements.loginForm.querySelector('input[name="email"]')
    const passwordInput = elements.loginForm.querySelector('input[name="password"]')
    if (emailInput) emailInput.value = email
    if (passwordInput) passwordInput.focus()
    showSettingsMessage('该账号当前没有有效会话，请在上方 Add/Login 输入密码一次；之后下方即可直接 Switch。', false)
  }

  async function logoutSavedAccount(account) {
    if (!account?.user?.id || !account.hasValidSession) return
    const confirmed = window.confirm(`确定要注销 ${account.user.displayName} (${account.user.email}) 的所有本地会话吗？`)
    if (!confirmed) return
    try {
      const nextAccountState = await desktop.auth({ action: 'logout-account', userId: account.user.id })
      state.settings.account = nextAccountState
      showSettingsMessage('Account logged out')
      renderAll()
      renderSettings()
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function switchAccount(userId) {
    try {
      const account = await desktop.auth({ action: 'switch', userId })
      state.settings.account = account
      showSettingsMessage('Account switched')
      renderAll()
      renderSettings()
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries())
  }

  function showSettingsMessage(message, isError) {
    elements.settingsMessage.textContent = message
    elements.settingsMessage.style.color = isError ? '#bd2f2f' : ''
  }

  function showStatusMessage(message, isError) {
    window.clearTimeout(statusMessageTimer)
    state.statusMessage = message
    state.statusError = Boolean(isError)
    renderChrome()
    statusMessageTimer = window.setTimeout(() => {
      state.statusMessage = ''
      state.statusError = false
      renderChrome()
    }, 3200)
  }

  function toggleMenu(id, button) {
    const menu = document.getElementById(id)
    const wasHidden = menu.hidden
    hideMenus()
    menu.hidden = !wasHidden
    button.classList.toggle('active', wasHidden)
  }
  function hideMenus() {
    document.querySelectorAll('.menu-popover').forEach((menu) => { menu.hidden = true })
    document.querySelectorAll('.menu-button').forEach((button) => button.classList.remove('active'))
  }
  function handleDocumentClick(event) {
    if (!elements.contextMenu.contains(event.target)) hideContextMenu()
    if (!event.target.closest('.menu-popover') && !event.target.closest('.menu-button')) hideMenus()
  }

  function handleDocumentKeydown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
      const text = selectedConversationText()
      if (!text) return
      event.preventDefault()
      void copyText(text)
    }
  }

  function hydrateLayout() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(LAYOUT_STORAGE_KEY) || '{}')
      state.layout.sidebarWidth = clampNumber(Number(saved.sidebarWidth), 280, 560, state.layout.sidebarWidth)
      state.layout.composerHeight = saved.composerHeight === null || saved.composerHeight === undefined
        ? null
        : clampNumber(Number(saved.composerHeight), 132, 360, 172)
    } catch {
      state.layout = { sidebarWidth: 340, composerHeight: null }
    }
    applyLayout()
  }

  function applyLayout() {
    document.documentElement.style.setProperty('--sidebar-width', `${Math.round(state.layout.sidebarWidth)}px`)
    if (state.layout.composerHeight) {
      document.documentElement.style.setProperty('--composer-height', `${Math.round(state.layout.composerHeight)}px`)
    } else {
      document.documentElement.style.setProperty('--composer-height', 'max-content')
    }
  }

  function persistLayout() {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(state.layout))
  }

  function startLayoutResize(kind, event) {
    if (event.button !== 0) return
    event.preventDefault()
    const resizer = kind === 'sidebar' ? elements.sidebarResizer : elements.composerResizer
    const startX = event.clientX
    const startY = event.clientY
    const startSidebarWidth = state.layout.sidebarWidth || elements.worktreeList.closest('.side-panel')?.getBoundingClientRect().width || 340
    const startComposerHeight = state.layout.composerHeight || elements.composerCard.getBoundingClientRect().height || 172
    resizer?.classList.add('active')
    document.body.classList.add('resizing', kind === 'sidebar' ? 'resizing-vertical' : 'resizing-horizontal')

    const onPointerMove = (moveEvent) => {
      if (kind === 'sidebar') {
        state.layout.sidebarWidth = clampNumber(startSidebarWidth + moveEvent.clientX - startX, 280, 560, startSidebarWidth)
      } else {
        state.layout.composerHeight = clampNumber(startComposerHeight + startY - moveEvent.clientY, 132, 360, startComposerHeight)
      }
      applyLayout()
    }

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      resizer?.classList.remove('active')
      document.body.classList.remove('resizing', 'resizing-vertical', 'resizing-horizontal')
      persistLayout()
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp, { once: true })
  }

  function toggleTheme() {
    hideMenus()
    state.appearance.theme = state.appearance.theme === 'dark' ? 'light' : 'dark'
    applyAppearance(state.appearance)
    syncAppearanceInputs()
    syncAppearanceEditor()
    queueAppearanceSave()
  }

  function updateAppearanceFromInputs() {
    state.appearance = normalizeAppearance({
      theme: elements.themeMode.value,
      accent: elements.accentColor.value || DEFAULT_APPEARANCE.accent,
      uiFont: elements.uiFont.value || DEFAULT_APPEARANCE.uiFont,
      monoFont: elements.monoFont.value || DEFAULT_APPEARANCE.monoFont,
      baseFontSize: clampNumber(Number(elements.baseFontSize.value), 11, 18, DEFAULT_APPEARANCE.baseFontSize),
      terminalFontSize: clampNumber(Number(elements.terminalFontSize.value), 11, 18, DEFAULT_APPEARANCE.terminalFontSize),
    })
    applyAppearance(state.appearance)
    syncAppearanceEditor()
    queueAppearanceSave()
  }

  function syncAppearanceInputs() {
    elements.themeMode.value = state.appearance.theme
    elements.accentColor.value = state.appearance.accent
    elements.uiFont.value = state.appearance.uiFont
    elements.monoFont.value = state.appearance.monoFont
    elements.baseFontSize.value = String(state.appearance.baseFontSize)
    elements.terminalFontSize.value = String(state.appearance.terminalFontSize)
  }

  function applyAppearance(appearance) {
    const root = document.documentElement
    root.dataset.theme = appearance.theme
    root.style.setProperty('--accent', appearance.accent)
    root.style.setProperty('--accent-soft', softAccent(appearance.accent, appearance.theme))
    root.style.setProperty('--app-font', appearance.uiFont)
    root.style.setProperty('--mono-font', appearance.monoFont)
    root.style.setProperty('--base-font-size', `${appearance.baseFontSize}px`)
    root.style.setProperty('--terminal-font-size', `${appearance.terminalFontSize}px`)
  }

  function hydrateAppearance(text) {
    try {
      return normalizeAppearance(JSON.parse(text || '{}'))
    } catch {
      return { ...DEFAULT_APPEARANCE }
    }
  }

  function normalizeAppearance(value) {
    return {
      theme: value?.theme === 'dark' ? 'dark' : 'light',
      accent: isValidHexColor(value?.accent) ? value.accent : DEFAULT_APPEARANCE.accent,
      uiFont: String(value?.uiFont || DEFAULT_APPEARANCE.uiFont),
      monoFont: String(value?.monoFont || DEFAULT_APPEARANCE.monoFont),
      baseFontSize: clampNumber(Number(value?.baseFontSize), 11, 18, DEFAULT_APPEARANCE.baseFontSize),
      terminalFontSize: clampNumber(Number(value?.terminalFontSize), 11, 18, DEFAULT_APPEARANCE.terminalFontSize),
    }
  }

  function serializeAppearance(appearance) {
    return `${JSON.stringify(normalizeAppearance(appearance), null, 2)}\n`
  }

  function syncAppearanceEditor() {
    if (document.activeElement === elements.appearanceEditor) return
    elements.appearanceEditor.value = serializeAppearance(state.appearance)
  }

  function queueAppearanceSave() {
    window.clearTimeout(appearanceSaveTimer)
    appearanceSaveTimer = window.setTimeout(() => {
      elements.appearanceEditor.value = serializeAppearance(state.appearance)
      void saveConfig('appearance', { quietSuccess: true })
    }, 220)
  }

  function collectProjectPayload() {
    return {
      providersText: elements.providersEditor.value || state.settings?.providersText || '{}\n',
      modelsText: elements.modelsEditor.value || state.settings?.modelsText || '{}\n',
      appearanceText: elements.appearanceEditor.value || serializeAppearance(state.appearance),
    }
  }

  async function clearAttachments() {
    try {
      const payload = await desktop.clearAttachments()
      applyServerState(payload)
      renderAll()
      showStatusMessage('附件已清空')
    } catch (error) {
      pushClientError(error)
    }
  }

  async function removeAttachment(attachmentId) {
    if (!attachmentId || state.busy) return
    try {
      const payload = await desktop.removeAttachment(attachmentId)
      applyServerState(payload)
      renderAll()
      showStatusMessage('附件已删除')
    } catch (error) {
      pushClientError(error)
    }
  }

  async function pickAttachments() {
    if (state.busy) return
    try {
      const payload = await desktop.pickAttachments()
      if (payload?.canceled) return
      applyServerState(payload)
      renderAll()
      if (payload.errors?.length) {
        showStatusMessage(payload.errors[0], true)
      } else {
        showStatusMessage(`已添加 ${payload.added.length} 个附件`)
      }
    } catch (error) {
      pushClientError(error)
    }
  }

  async function attachDroppedFiles(paths) {
    if (!paths.length) {
      showStatusMessage('拖入来源没有提供本地文件路径，可用 + 添加附件')
      return
    }
    try {
      const payload = await desktop.attachFiles(paths)
      applyServerState(payload)
      renderAll()
      if (payload.errors?.length) {
        showStatusMessage(payload.errors[0], true)
      } else {
        showStatusMessage(`已添加 ${payload.added.length} 个附件`)
      }
    } catch (error) {
      pushClientError(error)
    }
  }

  function handleDocumentDragOver(event) {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) {
      const target = event.target instanceof Element ? event.target : null
      event.dataTransfer.dropEffect = target && elements.composerCard.contains(target) ? 'copy' : 'none'
    }
  }

  function handleDocumentDrop(event) {
    if (hasDraggedFiles(event)) event.preventDefault()
  }

  function handleComposerDragEnter(event) {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    state.dragDepth += 1
    setDropHighlight(true)
  }

  function handleComposerDragOver(event) {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    setDropHighlight(true)
  }

  function handleComposerDragLeave(event) {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    state.dragDepth = Math.max(0, state.dragDepth - 1)
    if (state.dragDepth === 0) setDropHighlight(false)
  }

  async function handleComposerDrop(event) {
    if (!hasDraggedFiles(event)) return
    event.preventDefault()
    state.dragDepth = 0
    setDropHighlight(false)
    const paths = extractDraggedFilePaths(event)
    await attachDroppedFiles(paths)
  }

  function hasDraggedFiles(event) {
    return Array.from(event.dataTransfer?.types || []).includes('Files')
  }

  function extractDraggedFilePaths(event) {
    const paths = new Set()
    Array.from(event.dataTransfer?.files || []).forEach((file) => {
      const path = resolveDroppedFilePath(file)
      if (path) paths.add(path)
    })
    Array.from(event.dataTransfer?.items || []).forEach((item) => {
      const file = item.kind === 'file' ? item.getAsFile() : null
      const path = resolveDroppedFilePath(file)
      if (path) paths.add(path)
    })
    const uriList = String(event.dataTransfer?.getData('text/uri-list') || '')
    uriList.split(/\r?\n/).forEach((entry) => {
      const normalized = normalizeDroppedPath(entry)
      if (normalized) paths.add(normalized)
    })
    const plainText = normalizeDroppedPath(String(event.dataTransfer?.getData('text/plain') || ''))
    if (plainText) paths.add(plainText)
    return [...paths]
  }

  function resolveDroppedFilePath(file) {
    if (!file) return ''
    if (file.path) return file.path
    if (typeof desktop.getPathForFile === 'function') {
      try {
        return desktop.getPathForFile(file) || ''
      } catch {
        return ''
      }
    }
    return ''
  }

  function normalizeDroppedPath(value) {
    const raw = String(value || '').trim()
    if (!raw || raw.startsWith('#')) return ''
    if (/^[a-zA-Z]:\\/.test(raw) || /^\\\\/.test(raw)) return raw
    if (!raw.startsWith('file://')) return ''
    try {
      const url = new URL(raw)
      const pathname = decodeURIComponent(url.pathname || '')
      return pathname.replace(/^\/([a-zA-Z]:)/, '$1').replace(/\//g, '\\')
    } catch {
      return ''
    }
  }

  function trimLiveOutput(value) {
    const normalized = String(value || '')
    if (normalized.length <= 12000) return normalized
    return normalized.slice(normalized.length - 12000)
  }

  function setDropHighlight(active) {
    elements.inputWrap.classList.toggle('drop-active', active)
    elements.dropHint.hidden = !active
  }

  function softAccent(hex, theme) {
    const rgb = parseHex(hex)
    if (!rgb) return theme === 'dark' ? '#4c2639' : '#fde7f1'
    const target = theme === 'dark' ? [28, 31, 36] : [255, 255, 255]
    const weight = theme === 'dark' ? 0.72 : 0.82
    return `rgb(${rgb.map((part, index) => Math.round(part * (1 - weight) + target[index] * weight)).join(', ')})`
  }
  function parseHex(hex) {
    const match = String(hex).match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i)
    return match ? [Number.parseInt(match[1], 16), Number.parseInt(match[2], 16), Number.parseInt(match[3], 16)] : null
  }
  function isValidHexColor(value) { return /^#[a-f\d]{6}$/i.test(String(value || '')) }
  function clampNumber(value, min, max, fallback) { return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback }
  function formatAttachmentMeta(name) {
    const parts = String(name).split('.')
    return parts.length > 1 ? parts.at(-1).toUpperCase() : 'FILE'
  }

  function agentLabel(node) { return node.metadata?.agentName || node.metadata?.agentId || node.areaAgentId || node.id }
  function agentModelLabel(node) { return node.metadata?.agentModelId || node.metadata?.agentModelName || '' }
  function isNodeSelfOrDescendantOf(nodeId, ancestorId) {
    if (!nodeId || !ancestorId) return false
    if (nodeId === ancestorId) return true
    let current = getWorktreeNode(nodeId)
    while (current?.parentId) {
      if (current.parentId === ancestorId) return true
      current = getWorktreeNode(current.parentId)
    }
    return false
  }
  function canSelectNodeModel(node, snapshot) {
    if (!node || !snapshot) return false
    if (node.id === snapshot.focusedNodeId && typeof snapshot.focusedNodeCanSelectModel === 'boolean') {
      return snapshot.focusedNodeCanSelectModel
    }
    const permissionNode = getWorktreeNode(snapshot.permissionNodeId)
    if (!Array.isArray(permissionNode?.grant?.capabilities) || !permissionNode.grant.capabilities.includes('select-model')) {
      return false
    }
    return isNodeSelfOrDescendantOf(node.id, permissionNode.id)
  }
  function getWorkbenchNode(nodes) {
    return nodes[state.sessions?.activeNodeId] || nodes[state.selectedNodeId] || nodes[state.snapshot?.focusedNodeId] || null
  }
  function getWorktreeNode(nodeId) {
    return state.snapshot?.workTreeState?.nodes?.[nodeId] || null
  }
  function getActiveSessionSummary() {
    const sessions = state.sessions?.sessions || []
    const activeSessionId = state.sessions?.activeSessionId
    return sessions.find((session) => session.id === activeSessionId) || null
  }
  function resolveTurnSessionEpoch(turn) {
    const turnEpoch = typeof turn?.meta?.sessionEpoch === 'string' ? turn.meta.sessionEpoch : ''
    if (turnEpoch) return turnEpoch
    const activeSession = getActiveSessionSummary()
    return activeSession?.sessionEpoch || ''
  }
  function formatNodeStatus(node) {
    const status = node.progress?.status || 'unknown'
    const percent = typeof node.progress?.percent === 'number' ? `${node.progress.percent}%` : ''
    return percent ? `${status} ${percent}` : status
  }
  function matchesTurn(turn, query) { return `${turn.role} ${turn.kind || ''} ${turn.mode || ''} ${turn.text || ''}`.toLowerCase().includes(query) }
  function initials(value) { return String(value || 'P').trim().slice(0, 2).toUpperCase() || 'P' }
  function formatTime(value) { return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value)) }

  init()
    .then(() => { window.__PEPA_RENDER_READY__ = true })
    .catch((error) => {
      window.__PEPA_RENDER_ERROR__ = error instanceof Error ? error.message : String(error)
      pushClientError(error)
    })
})()