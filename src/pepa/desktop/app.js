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

  const DEFAULT_PROJECT_THEME = {
    enabled: false,
    accent: '#3d8bfd',
  }

  const DEFAULT_ACCOUNT_THEME = '#457b9d'

  const WORKTREE_CAPABILITY_OPTIONS = [
    'read',
    'summarize',
    'index',
    'write',
    'create-task',
    'create-agent',
    'push-card',
    'schedule',
    'delegate',
    'approve',
    'intervene',
    'select-model',
    'edit-providers',
    'edit-models',
  ]

  const KG_KIND_BUCKETS = {
    source: 0,
    owner: 0,
    objective: 1,
    task: 2,
    delivery: 3,
    metric: 3,
    decision: 4,
    constraint: 4,
    risk: 5,
    attention: 5,
  }

  const LAYOUT_STORAGE_KEY = 'pepa-desktop-layout-v1'
  const INTERFACE_STORAGE_KEY = 'pepa-desktop-interface-v1'

  let appearanceSaveTimer = 0
  let statusMessageTimer = 0
  let hoverTooltipHideTimer = 0

  const state = {
    snapshot: null,
    shell: null,
    turns: [],
    sessions: null,
    mate: null,
    server: null,
    settings: null,
    runtimeError: null,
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
    projectTheme: { ...DEFAULT_PROJECT_THEME },
    accountThemeColor: DEFAULT_ACCOUNT_THEME,
    accountThemeUserId: null,
    dragDepth: 0,
    statusMessage: '',
    statusError: false,
    activeRunId: null,
    liveOutput: '',
    optimisticRunTurnId: null,
    worktreeView: 'explorer',
    interfaceMode: hydrateInterfaceMode(),
    collapsedNodes: {},
    expandedThinkingBlocks: {},
    hoveredNodeId: null,
    hoverTooltip: { visible: false, text: '', x: 0, y: 0 },
    viewports: {
      tree: { scale: 1, x: 0, y: 0 },
      kg: { scale: 1, x: 0, y: 0 },
    },
    pendingForkTurnId: null,
    contextMenu: { kind: null, targetId: null },
    authorizationDialog: { nodeId: null, status: null, generatedCode: '' },
    childNodeDialog: { nodeId: null, status: null },
    nodeEditorDialog: { nodeId: null, status: null, focus: 'basic' },
    nodeInspectorTab: 'info',
    knowledgeDialog: { mode: null, nodeId: null },
    settingsPresetSelection: { providers: '', models: '' },
    settingsPresetDraft: {
      providers: { name: '', description: '' },
      models: { name: '', description: '' },
    },
    inputHistory: [],
    historyIndex: -1,
    historyDraft: '',
    navigatingHistory: false,
    layout: { sidebarWidth: 340, composerHeight: null },
  }

  const elements = {
    runtimeStatus: document.getElementById('runtimeStatus'),
    toggleInterface: document.getElementById('toggleInterface'),
    simpleHeroTitle: document.getElementById('simpleHeroTitle'),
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
    hoverTooltip: document.getElementById('hoverTooltip'),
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
    authorizationModal: document.getElementById('authorizationModal'),
    closeAuthorizationModal: document.getElementById('closeAuthorizationModal'),
    authorizationNodeTitle: document.getElementById('authorizationNodeTitle'),
    authorizationSubtitle: document.getElementById('authorizationSubtitle'),
    authorizationSummary: document.getElementById('authorizationSummary'),
    authorizationCodeInput: document.getElementById('authorizationCodeInput'),
    applyAuthorizationCode: document.getElementById('applyAuthorizationCode'),
    authorizationVersionLabel: document.getElementById('authorizationVersionLabel'),
    authorizationInterventionList: document.getElementById('authorizationInterventionList'),
    generateAuthorizationCode: document.getElementById('generateAuthorizationCode'),
    refreshAuthorizationCodes: document.getElementById('refreshAuthorizationCodes'),
    generatedAuthorizationCode: document.getElementById('generatedAuthorizationCode'),
    childNodeModal: document.getElementById('childNodeModal'),
    closeChildNodeModal: document.getElementById('closeChildNodeModal'),
    childNodeSubtitle: document.getElementById('childNodeSubtitle'),
    childNodeName: document.getElementById('childNodeName'),
    childAgentName: document.getElementById('childAgentName'),
    childModelSelect: document.getElementById('childModelSelect'),
    childWorkAreaList: document.getElementById('childWorkAreaList'),
    childNodeGoal: document.getElementById('childNodeGoal'),
    childPortalEnabled: document.getElementById('childPortalEnabled'),
    childPortalFields: document.getElementById('childPortalFields'),
    childPortalIp: document.getElementById('childPortalIp'),
    childPortalPort: document.getElementById('childPortalPort'),
    childPortalAuthorizationCode: document.getElementById('childPortalAuthorizationCode'),
    childPortalMailboxSize: document.getElementById('childPortalMailboxSize'),
    childPortalLocalRole: document.getElementById('childPortalLocalRole'),
    childNodeMessage: document.getElementById('childNodeMessage'),
    submitChildNode: document.getElementById('submitChildNode'),
    nodeEditorModal: document.getElementById('nodeEditorModal'),
    closeNodeEditorModal: document.getElementById('closeNodeEditorModal'),
    nodeEditorTitle: document.getElementById('nodeEditorTitle'),
    nodeEditorSubtitle: document.getElementById('nodeEditorSubtitle'),
    nodeEditorModelSelect: document.getElementById('nodeEditorModelSelect'),
    nodeEditorGoal: document.getElementById('nodeEditorGoal'),
    nodeEditorWorkAreas: document.getElementById('nodeEditorWorkAreas'),
    nodeEditorCapabilities: document.getElementById('nodeEditorCapabilities'),
    nodeAllowBash: document.getElementById('nodeAllowBash'),
    nodeAllowFileWrite: document.getElementById('nodeAllowFileWrite'),
    nodeAllowWebFetch: document.getElementById('nodeAllowWebFetch'),
    nodeCanCreateChild: document.getElementById('nodeCanCreateChild'),
    nodeApprovalPolicy: document.getElementById('nodeApprovalPolicy'),
    nodeAddWorkArea: document.getElementById('nodeAddWorkArea'),
    nodePortalEnabled: document.getElementById('nodePortalEnabled'),
    nodePortalFields: document.getElementById('nodePortalFields'),
    nodePortalStatus: document.getElementById('nodePortalStatus'),
    nodePortalIp: document.getElementById('nodePortalIp'),
    nodePortalPort: document.getElementById('nodePortalPort'),
    nodePortalAuthorizationCode: document.getElementById('nodePortalAuthorizationCode'),
    nodePortalMailboxSize: document.getElementById('nodePortalMailboxSize'),
    nodePortalLocalRole: document.getElementById('nodePortalLocalRole'),
    nodePortalHandshakeStatus: document.getElementById('nodePortalHandshakeStatus'),
    nodePortalLinkId: document.getElementById('nodePortalLinkId'),
    nodePortalPeerLinkId: document.getElementById('nodePortalPeerLinkId'),
    nodePortalHandshakeMinutes: document.getElementById('nodePortalHandshakeMinutes'),
    startNodePortalHandshake: document.getElementById('startNodePortalHandshake'),
    nodePortalHandshakeChallenge: document.getElementById('nodePortalHandshakeChallenge'),
    nodePortalSharedSecret: document.getElementById('nodePortalSharedSecret'),
    generateNodePortalResponse: document.getElementById('generateNodePortalResponse'),
    verifyNodePortalHandshake: document.getElementById('verifyNodePortalHandshake'),
    nodePortalHandshakeResponse: document.getElementById('nodePortalHandshakeResponse'),
    nodeEditorMessage: document.getElementById('nodeEditorMessage'),
    submitNodeEditor: document.getElementById('submitNodeEditor'),
    knowledgeGraphModal: document.getElementById('knowledgeGraphModal'),
    closeKnowledgeGraphModal: document.getElementById('closeKnowledgeGraphModal'),
    knowledgeGraphTitle: document.getElementById('knowledgeGraphTitle'),
    knowledgeGraphSubtitle: document.getElementById('knowledgeGraphSubtitle'),
    knowledgeGraphSummary: document.getElementById('knowledgeGraphSummary'),
    knowledgeGraphEditor: document.getElementById('knowledgeGraphEditor'),
    knowledgeGraphMessage: document.getElementById('knowledgeGraphMessage'),
    syncKnowledgeGraph: document.getElementById('syncKnowledgeGraph'),
    submitKnowledgeGraph: document.getElementById('submitKnowledgeGraph'),
    collaborationModal: document.getElementById('collaborationModal'),
    closeCollaborationModal: document.getElementById('closeCollaborationModal'),
    collaborationSubtitle: document.getElementById('collaborationSubtitle'),
    collaborationServerSummary: document.getElementById('collaborationServerSummary'),
    collaborationServerMeta: document.getElementById('collaborationServerMeta'),
    collaborationServerClients: document.getElementById('collaborationServerClients'),
    collaborationServerUsers: document.getElementById('collaborationServerUsers'),
    collaborationServerCommand: document.getElementById('collaborationServerCommand'),
    refreshCollaborationServer: document.getElementById('refreshCollaborationServer'),
    ensureCollaborationServer: document.getElementById('ensureCollaborationServer'),
    submitCollaborationServerCommand: document.getElementById('submitCollaborationServerCommand'),
    collaborationHostPort: document.getElementById('collaborationHostPort'),
    collaborationHostListen: document.getElementById('collaborationHostListen'),
    runCollaborationStatus: document.getElementById('runCollaborationStatus'),
    submitCollaborationHost: document.getElementById('submitCollaborationHost'),
    collaborationMapNodeId: document.getElementById('collaborationMapNodeId'),
    collaborationMapMode: document.getElementById('collaborationMapMode'),
    collaborationMapPermissions: document.getElementById('collaborationMapPermissions'),
    submitCollaborationMap: document.getElementById('submitCollaborationMap'),
    collaborationInviteLabel: document.getElementById('collaborationInviteLabel'),
    collaborationInviteRole: document.getElementById('collaborationInviteRole'),
    collaborationInviteHours: document.getElementById('collaborationInviteHours'),
    submitCollaborationInvite: document.getElementById('submitCollaborationInvite'),
    collaborationJoinTarget: document.getElementById('collaborationJoinTarget'),
    submitCollaborationJoin: document.getElementById('submitCollaborationJoin'),
    collaborationMessage: document.getElementById('collaborationMessage'),
    providersEditor: document.getElementById('providersEditor'),
    modelsEditor: document.getElementById('modelsEditor'),
    providersPresetSelect: document.getElementById('providersPresetSelect'),
    modelsPresetSelect: document.getElementById('modelsPresetSelect'),
    providersPresetName: document.getElementById('providersPresetName'),
    modelsPresetName: document.getElementById('modelsPresetName'),
    providersPresetDescription: document.getElementById('providersPresetDescription'),
    modelsPresetDescription: document.getElementById('modelsPresetDescription'),
    saveProvidersPreset: document.getElementById('saveProvidersPreset'),
    saveModelsPreset: document.getElementById('saveModelsPreset'),
    applyProvidersPreset: document.getElementById('applyProvidersPreset'),
    applyModelsPreset: document.getElementById('applyModelsPreset'),
    providersPresetMeta: document.getElementById('providersPresetMeta'),
    modelsPresetMeta: document.getElementById('modelsPresetMeta'),
    providersPresetViewer: document.getElementById('providersPresetViewer'),
    modelsPresetViewer: document.getElementById('modelsPresetViewer'),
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
    projectThemeEnabled: document.getElementById('projectThemeEnabled'),
    projectThemeAccent: document.getElementById('projectThemeAccent'),
    accountThemeColor: document.getElementById('accountThemeColor'),
    uiFont: document.getElementById('uiFont'),
    monoFont: document.getElementById('monoFont'),
    baseFontSize: document.getElementById('baseFontSize'),
    terminalFontSize: document.getElementById('terminalFontSize'),
    newProject: document.getElementById('newProject'),
    openProject: document.getElementById('openProject'),
    openProjectWindow: document.getElementById('openProjectWindow'),
    saveProject: document.getElementById('saveProject'),
    saveProjectAs: document.getElementById('saveProjectAs'),
    openCollaboration: document.getElementById('openCollaboration'),
    openAgentHub: document.getElementById('openAgentHub'),
    showMobileSync: document.getElementById('showMobileSync'),
    refreshState: document.getElementById('refreshState'),
    toggleTheme: document.getElementById('toggleTheme'),
    openAppearance: document.getElementById('openAppearance'),
    focusComposer: document.getElementById('focusComposer'),
    jumpBottom: document.getElementById('jumpBottom'),
    runHelp: document.getElementById('runHelp'),
    openSettingsFromHelp: document.getElementById('openSettingsFromHelp'),
  }

  async function init() {
    applyAppearance(resolveEffectiveAppearance())
    hydrateLayout()
    wireEvents()
    const bootstrap = await desktop.bootstrap()
    applyServerState(bootstrap)
    state.settings = bootstrap.settings || null
    syncAppearanceStateFromSettings()
    renderAll()
    renderSettings()
    if (bootstrap.runtimeError) {
      showStatusMessage(`Runtime startup failed: ${bootstrap.runtimeError}`, true)
    }
    elements.promptInput.focus()
  }

  function syncAppearanceStateFromSettings() {
    state.appearance = hydrateAppearance(state.settings?.appearanceText)
    state.projectTheme = hydrateProjectTheme(state.settings?.projectThemeText)
    syncCurrentAccountThemeState(state.settings?.account?.current)
    applyAppearance(resolveEffectiveAppearance())
    syncAppearanceInputs()
  }

  function bindElementEvent(element, eventName, handler, options) {
    if (!element) return
    element.addEventListener(eventName, handler, options)
  }

  function wireEvents() {
    bindElementEvent(elements.sendButton, 'click', handleSendButtonClick)
    bindElementEvent(elements.promptInput, 'input', handlePromptInput)
    bindElementEvent(elements.promptInput, 'keydown', handlePromptKeydown)
    bindElementEvent(elements.globalSearch, 'input', () => {
      state.globalSearch = elements.globalSearch.value.trim().toLowerCase()
      renderWorktree()
      renderTurns()
    })
    bindElementEvent(elements.conversation, 'scroll', handleConversationScroll)
    bindElementEvent(elements.conversation, 'contextmenu', openTurnContextMenu)
    bindElementEvent(elements.copySelection, 'click', copySelectedText)
    bindElementEvent(elements.quoteSelection, 'click', quoteSelectedText)
    bindElementEvent(elements.contextMenu, 'click', handleContextMenuAction)
    bindElementEvent(elements.currentModelChip, 'contextmenu', openCurrentModelContextMenu)
    bindElementEvent(elements.projectPath, 'contextmenu', openProjectPathContextMenu)
    document.addEventListener('click', handleDocumentClick)
    document.addEventListener('keydown', handleDocumentKeydown)
    document.addEventListener('selectionchange', refreshSelectionActions)
    document.addEventListener('dragover', handleDocumentDragOver)
    document.addEventListener('drop', handleDocumentDrop)
    window.addEventListener('blur', hideHoverTooltipNow)
    bindElementEvent(elements.sidebarResizer, 'pointerdown', (event) => startLayoutResize('sidebar', event))
    bindElementEvent(elements.composerResizer, 'pointerdown', (event) => startLayoutResize('composer', event))

    document.querySelectorAll('.menu-button[data-menu]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.stopPropagation()
        toggleMenu(button.dataset.menu, button)
      })
    })
    bindElementEvent(elements.newProject, 'click', () => chooseProject('new'))
    bindElementEvent(elements.openProject, 'click', () => chooseProject('open'))
    bindElementEvent(elements.openProjectWindow, 'click', () => chooseProjectWindow('open'))
    bindElementEvent(elements.saveProject, 'click', saveProjectState)
    bindElementEvent(elements.saveProjectAs, 'click', saveProjectStateAs)
    bindElementEvent(elements.openCollaboration, 'click', joinExternalProject)
    bindElementEvent(elements.openAgentHub, 'click', openAgentHubWorkspace)
    bindElementEvent(elements.showMobileSync, 'click', showMobileSyncAddress)
    bindElementEvent(elements.refreshState, 'click', refreshState)
    bindElementEvent(elements.toggleTheme, 'click', toggleTheme)
    bindElementEvent(elements.toggleInterface, 'click', toggleInterfaceMode)
    bindElementEvent(elements.openAppearance, 'click', () => { void openSettings('appearance') })
    bindElementEvent(elements.focusComposer, 'click', () => elements.promptInput?.focus())
    bindElementEvent(elements.jumpBottom, 'click', () => scrollToBottom(true))
    bindElementEvent(elements.runHelp, 'click', () => submitCommand('/help'))
    bindElementEvent(elements.openSettingsFromHelp, 'click', () => { void openSettings('providers') })

    bindElementEvent(elements.openSettings, 'click', () => { void openSettings('providers') })
    bindElementEvent(elements.sidebarSettings, 'click', () => { void openSettings('account') })
    bindElementEvent(elements.closeSettings, 'click', closeSettings)
    bindElementEvent(elements.settingsModal, 'click', (event) => {
      if (event.target === elements.settingsModal) closeSettings()
    })
    bindElementEvent(elements.closeAuthorizationModal, 'click', closeAuthorizationModal)
    bindElementEvent(elements.authorizationModal, 'click', (event) => {
      if (event.target === elements.authorizationModal) closeAuthorizationModal()
    })
    bindElementEvent(elements.closeChildNodeModal, 'click', closeChildNodeModal)
    bindElementEvent(elements.childNodeModal, 'click', (event) => {
      if (event.target === elements.childNodeModal) closeChildNodeModal()
    })
    bindElementEvent(elements.childPortalEnabled, 'change', () => setPortalFieldsAvailability('child', !!state.childNodeDialog.status?.canCreateChild))
    bindElementEvent(elements.submitChildNode, 'click', submitChildNode)
    bindElementEvent(elements.closeNodeEditorModal, 'click', closeNodeEditorModal)
    bindElementEvent(elements.nodeEditorModal, 'click', (event) => {
      if (event.target === elements.nodeEditorModal) closeNodeEditorModal()
    })
    bindElementEvent(elements.nodeAddWorkArea, 'click', addLocalWorkAreaToNode)
    bindElementEvent(elements.nodePortalEnabled, 'change', () => setPortalFieldsAvailability('node', !!state.nodeEditorDialog.status?.canAuthorizeNode))
    bindElementEvent(elements.startNodePortalHandshake, 'click', startNodePortalHandshake)
    bindElementEvent(elements.generateNodePortalResponse, 'click', generateNodePortalResponse)
    bindElementEvent(elements.verifyNodePortalHandshake, 'click', verifyNodePortalHandshake)
    bindElementEvent(elements.submitNodeEditor, 'click', submitNodeEditor)
    bindElementEvent(elements.closeKnowledgeGraphModal, 'click', closeKnowledgeGraphModal)
    bindElementEvent(elements.knowledgeGraphModal, 'click', (event) => {
      if (event.target === elements.knowledgeGraphModal) closeKnowledgeGraphModal()
    })
    bindElementEvent(elements.syncKnowledgeGraph, 'click', () => {
      void syncKnowledgeGraphFromTree()
    })
    bindElementEvent(elements.submitKnowledgeGraph, 'click', submitKnowledgeGraph)
    bindElementEvent(elements.closeCollaborationModal, 'click', closeCollaborationModal)
    bindElementEvent(elements.collaborationModal, 'click', (event) => {
      if (event.target === elements.collaborationModal) closeCollaborationModal()
    })
    bindElementEvent(elements.refreshCollaborationServer, 'click', refreshCollaborationServer)
    bindElementEvent(elements.ensureCollaborationServer, 'click', ensureCollaborationServer)
    bindElementEvent(elements.submitCollaborationServerCommand, 'click', submitCollaborationServerCommand)
    bindElementEvent(elements.runCollaborationStatus, 'click', runCollaborationStatus)
    bindElementEvent(elements.submitCollaborationHost, 'click', hostCollaborationProject)
    bindElementEvent(elements.submitCollaborationMap, 'click', mapCollaborationNode)
    bindElementEvent(elements.submitCollaborationInvite, 'click', inviteCollaborationAccess)
    bindElementEvent(elements.submitCollaborationJoin, 'click', submitCollaborationJoin)
    bindElementEvent(elements.applyAuthorizationCode, 'click', applyAuthorizationCode)
    bindElementEvent(elements.generateAuthorizationCode, 'click', generateAuthorizationCode)
    bindElementEvent(elements.refreshAuthorizationCodes, 'click', refreshAuthorizationCodes)
    document.querySelectorAll('[data-settings-tab]').forEach((button) => {
      button.addEventListener('click', () => setSettingsTab(button.dataset.settingsTab))
    })
    bindElementEvent(elements.saveProviders, 'click', () => saveConfig('providers'))
    bindElementEvent(elements.saveModels, 'click', () => saveConfig('models'))
    bindElementEvent(elements.providersPresetSelect, 'change', () => handlePresetSelectionChange('providers'))
    bindElementEvent(elements.modelsPresetSelect, 'change', () => handlePresetSelectionChange('models'))
    bindElementEvent(elements.providersPresetName, 'input', () => handlePresetDraftInput('providers'))
    bindElementEvent(elements.modelsPresetName, 'input', () => handlePresetDraftInput('models'))
    bindElementEvent(elements.providersPresetDescription, 'input', () => handlePresetDraftInput('providers'))
    bindElementEvent(elements.modelsPresetDescription, 'input', () => handlePresetDraftInput('models'))
    bindElementEvent(elements.saveProvidersPreset, 'click', () => saveCurrentPreset('providers'))
    bindElementEvent(elements.saveModelsPreset, 'click', () => saveCurrentPreset('models'))
    bindElementEvent(elements.applyProvidersPreset, 'click', () => applyPresetSelection('providers'))
    bindElementEvent(elements.applyModelsPreset, 'click', () => applyPresetSelection('models'))
    bindElementEvent(elements.saveAppearance, 'click', saveAppearanceSettings)
    bindElementEvent(elements.loginForm, 'submit', loginAccount)
    bindElementEvent(elements.registerForm, 'submit', registerAccount)
    bindElementEvent(elements.logoutAccount, 'click', logoutAccount)
    bindElementEvent(elements.sessionSelect, 'change', () => selectSession(elements.sessionSelect.value))
    bindElementEvent(elements.newSession, 'click', newSessionForSelectedNode)
    bindElementEvent(elements.archiveSession, 'click', archiveCurrentSession)
    bindElementEvent(elements.exportSession, 'click', exportSessionMemory)
    bindElementEvent(elements.exportNodeMemory, 'click', exportNodeMemory)
    bindElementEvent(elements.addAttachment, 'click', pickAttachments)
    bindElementEvent(elements.clearAttachments, 'click', clearAttachments)
    bindElementEvent(elements.cancelFork, 'click', clearPendingFork)

    bindElementEvent(elements.composerCard, 'dragenter', handleComposerDragEnter)
    bindElementEvent(elements.composerCard, 'dragover', handleComposerDragOver)
    bindElementEvent(elements.composerCard, 'dragleave', handleComposerDragLeave)
    bindElementEvent(elements.composerCard, 'drop', handleComposerDrop)

    ;[
      elements.themeMode,
      elements.accentColor,
      elements.projectThemeEnabled,
      elements.projectThemeAccent,
      elements.uiFont,
      elements.monoFont,
      elements.baseFontSize,
      elements.terminalFontSize,
    ].filter(Boolean).forEach((control) => {
      control.addEventListener('input', updateAppearanceFromInputs)
      control.addEventListener('change', updateAppearanceFromInputs)
    })

    ;[
      elements.accountThemeColor,
    ].filter(Boolean).forEach((control) => {
      control.addEventListener('input', updateAccountThemeFromInput)
      control.addEventListener('change', updateAccountThemeFromInput)
    })

    ;[
      elements.nodePortalPeerLinkId,
      elements.nodePortalHandshakeMinutes,
      elements.nodePortalHandshakeChallenge,
      elements.nodePortalSharedSecret,
      elements.nodePortalHandshakeResponse,
    ].filter(Boolean).forEach((control) => {
      control.addEventListener('input', () => renderNodePortalHandshakePanel(state.nodeEditorDialog.status))
      control.addEventListener('change', () => renderNodePortalHandshakePanel(state.nodeEditorDialog.status))
    })

    elements.modeSegment?.querySelectorAll('button[data-mode]').forEach((button) => {
      button.addEventListener('click', () => setMode(button.dataset.mode))
    })
    elements.thinkingSegment?.querySelectorAll('button[data-thinking]').forEach((button) => {
      button.addEventListener('click', () => setThinking(button.dataset.thinking))
    })
    elements.worktreeViewToggle?.querySelectorAll('button[data-worktree-view]').forEach((button) => {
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
    state.mate = payload.mate || null
    state.server = payload.server || null
    state.runtimeError = payload.runtimeError || null
    state.busy = Boolean(payload.busy)
    if (payload.settings) {
      state.settings = payload.settings
      syncCurrentAccountThemeState(state.settings?.account?.current)
    }
    state.selectedNodeId = state.sessions?.activeNodeId || state.selectedNodeId || state.snapshot?.focusedNodeId || null
    syncInputHistoryFromTurns()
  }

  function renderAll() {
    renderInterfaceMode()
    renderChrome()
    renderSegments()
    renderWorktree()
    renderSessions()
    renderPermissions()
    renderCollaborationOverview()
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
    if (elements.simpleHeroTitle) elements.simpleHeroTitle.textContent = `我们该在 ${snapshot.projectName || 'Pepa'} 中做什么？`
    elements.projectPath.textContent = snapshot.projectPath || '-'
    elements.projectPath.title = snapshot.projectPath || ''
    elements.projectPath.classList.toggle('openable-path', !!snapshot.projectPath)
    elements.runtimeStatus.textContent = state.runtimeError ? 'setup needed' : state.busy ? 'running' : shell.chatMode || 'ready'
    elements.modelStatus.textContent = snapshot.modelName || shell.modelId || 'model'
    elements.nodeStatus.textContent = snapshot.focusedNodeName || snapshot.focusedNodeId || 'node'
    if (state.busy) {
      elements.inputMeta.textContent = state.stopRequested ? 'Stopping' : 'Running'
      elements.inputMeta.style.color = ''
    } else if (state.runtimeError) {
      elements.inputMeta.textContent = 'Runtime needs provider/model configuration'
      elements.inputMeta.style.color = '#bd2f2f'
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

  function hydrateInterfaceMode() {
    try {
      return localStorage.getItem(INTERFACE_STORAGE_KEY) === 'simple' ? 'simple' : 'studio'
    } catch {
      return 'studio'
    }
  }

  function renderInterfaceMode() {
    document.documentElement.dataset.interface = state.interfaceMode
    if (elements.toggleInterface) {
      elements.toggleInterface.textContent = state.interfaceMode === 'simple' ? '完整界面' : '简洁界面'
      elements.toggleInterface.setAttribute('aria-pressed', state.interfaceMode === 'simple' ? 'true' : 'false')
    }
  }

  function toggleInterfaceMode() {
    state.interfaceMode = state.interfaceMode === 'simple' ? 'studio' : 'simple'
    try {
      localStorage.setItem(INTERFACE_STORAGE_KEY, state.interfaceMode)
    } catch {}
    renderInterfaceMode()
    renderTurns()
    resizeInput()
    elements.promptInput?.focus()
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
    elements.currentModelChip.title = buildModelHoverTitle(modelId, modelName)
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

  function resolveCurrentAccountThemeColor(account = state.settings?.account?.current) {
    const currentAccountId = state.settings?.account?.current?.id
    if (
      account?.id
      && currentAccountId
      && account.id === currentAccountId
      && account.id === state.accountThemeUserId
      && isValidHexColor(state.accountThemeColor)
    ) {
      return state.accountThemeColor
    }
    return isValidHexColor(account?.themeColor) ? account.themeColor : DEFAULT_ACCOUNT_THEME
  }

  function syncCurrentAccountThemeState(account = state.settings?.account?.current) {
    state.accountThemeUserId = account?.id || null
    state.accountThemeColor = isValidHexColor(account?.themeColor) ? account.themeColor : DEFAULT_ACCOUNT_THEME
  }

  function resolveThemeTextColor(hex) {
    const rgb = parseHex(hex)
    if (!rgb) return '#ffffff'
    const luminance = (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000
    return luminance >= 160 ? '#16202a' : '#ffffff'
  }

  function renderAccountCard() {
    const account = state.settings?.account?.current
    if (!account) {
      elements.accountAvatar.textContent = 'P'
      elements.accountAvatar.style.background = ''
      elements.accountAvatar.style.color = ''
      elements.accountName.textContent = '未登录'
      elements.accountEmail.textContent = '点击齿轮登录或加入账号'
      return
    }
    const themeColor = resolveCurrentAccountThemeColor(account)
    elements.accountAvatar.textContent = initials(account.displayName || account.email)
    elements.accountAvatar.style.background = themeColor
    elements.accountAvatar.style.color = resolveThemeTextColor(themeColor)
    elements.accountName.textContent = account.displayName
    elements.accountEmail.textContent = `${account.email} · ${account.role}${state.snapshot?.accountAuthorized === false ? ' · 未授权' : ''}`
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
    hideHoverTooltipNow()
    elements.worktreeList.replaceChildren()
    elements.worktreeList.classList.toggle('graph-mode', state.worktreeView === 'graph')
    elements.worktreeList.classList.toggle('knowledge-mode', state.worktreeView === 'knowledge')
    elements.worktreeList.classList.toggle('mate-mode', state.worktreeView === 'mate')
    const tree = state.snapshot?.workTreeState
    const nodes = tree?.nodes || {}
    const rootId = tree?.rootNodeId || Object.keys(nodes)[0]
    elements.worktreeCount.textContent = state.worktreeView === 'mate'
      ? String(state.mate?.entries?.length || 0)
      : state.worktreeView === 'knowledge'
        ? String(getRootKnowledgeGraphSnapshot()?.nodes?.length || 0)
        : String(Object.keys(nodes).length)

    if (state.worktreeView === 'mate') {
      renderMateList()
      renderWorktreeDetail()
      return
    }

    if (state.worktreeView === 'knowledge') {
      renderKnowledgeGraphList()
      renderWorktreeDetail()
      return
    }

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
        elements.worktreeList.append(createPanZoomViewport('tree', graph, 'graph-viewport'))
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

  function renderMateList() {
    const mate = state.mate
    if (!mate?.entries?.length) {
      const empty = document.createElement('div')
      empty.className = 'empty-sidebar'
      empty.textContent = mate?.collaborationEnabled
        ? '当前项目还没有写入任何成员绑定'
        : '多人模式尚未形成可见成员列表'
      elements.worktreeList.append(empty)
      return
    }
    mate.entries.forEach((entry) => {
      elements.worktreeList.append(buildMateCard(entry))
    })
  }

  function buildMateCard(entry) {
    const card = document.createElement('article')
    card.className = 'mate-card'
    if (entry.isCurrent) card.classList.add('current')
    if (entry.canManage) card.classList.add('manageable')

    const header = document.createElement('div')
    header.className = 'mate-card-header'

    const identity = document.createElement('div')
    identity.className = 'mate-card-identity'
    const title = document.createElement('div')
    title.className = 'mate-card-title'
    title.textContent = entry.displayName || entry.email || entry.userId || 'unknown-user'
    const subtitle = document.createElement('div')
    subtitle.className = 'mate-card-subtitle'
    subtitle.textContent = [entry.email || '-', entry.role, entry.status].filter(Boolean).join(' · ')
    identity.append(title, subtitle)

    const scope = document.createElement('div')
    scope.className = 'mate-card-scope'
    scope.textContent = entry.permissionNodeLabel || '未绑定节点'
    header.append(identity, scope)

    const body = document.createElement('div')
    body.className = 'mate-card-body'
    ;[
      `权限根: ${entry.permissionNodeLabel || '-'}`,
      `用户权限: ${(entry.allowedInterventions || []).join(', ') || '-'}`,
      `来源: ${entry.source}`,
      entry.bindingNote ? `备注: ${entry.bindingNote}` : '',
      entry.manageReason ? `管理限制: ${entry.manageReason}` : '',
    ].filter(Boolean).forEach((line) => {
      const row = document.createElement('div')
      row.className = 'mate-card-line'
      row.textContent = line
      body.append(row)
    })

    const actions = document.createElement('div')
    actions.className = 'mate-card-actions'
    if (entry.permissionNodeId) {
      const focusButton = document.createElement('button')
      focusButton.type = 'button'
      focusButton.className = 'ghost-button small'
      focusButton.textContent = '定位节点'
      focusButton.disabled = state.busy
      focusButton.addEventListener('click', () => {
        void selectNode(entry.permissionNodeId)
      })
      actions.append(focusButton)
    }
    if (entry.canIssueCode && entry.permissionNodeId) {
      const codeButton = document.createElement('button')
      codeButton.type = 'button'
      codeButton.className = 'ghost-button small'
      codeButton.textContent = '节点授权码'
      codeButton.disabled = state.busy
      codeButton.addEventListener('click', () => {
        const node = getWorktreeNode(entry.permissionNodeId)
        if (!node) {
          showStatusMessage('目标权限节点不存在', true)
          return
        }
        void openAuthorizationModal(node)
      })
      actions.append(codeButton)
    }
    if (entry.canRemoveBinding) {
      const removeButton = document.createElement('button')
      removeButton.type = 'button'
      removeButton.className = 'ghost-button small danger'
      removeButton.textContent = '移除绑定'
      removeButton.disabled = state.busy
      removeButton.addEventListener('click', () => {
        void removeMateBinding(entry)
      })
      actions.append(removeButton)
    }

    card.append(header, body)
    if (actions.childElementCount) card.append(actions)
    return card
  }

  async function removeMateBinding(entry) {
    if (!entry || state.busy || typeof desktop.mateAction !== 'function') return
    const confirmed = window.confirm(`确认移除 ${entry.displayName || entry.email || entry.userId} 的项目绑定？`)
    if (!confirmed) return
    try {
      const payload = await desktop.mateAction({
        action: 'remove-binding',
        userId: entry.userId || undefined,
        email: entry.email || undefined,
      })
      applyServerState(payload)
      renderAll()
      if (payload?.message) showStatusMessage(payload.message)
    } catch (error) {
      showStatusMessage(error instanceof Error ? error.message : String(error), true)
    }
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
    bindNodePermissionTooltip(button, node)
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

  function buildWorktreeGraph(nodeId, nodes, depth = 0) {
    const node = nodes[nodeId]
    if (!node) return null
    if (state.globalSearch && !subtreeMatchesWorktreeQuery(node, nodes)) return null

    const branch = document.createElement('div')
    branch.className = 'graph-branch'
    if (depth === 0) branch.classList.add('root')

    const portal = getNodePortalState(node)
    const alignment = readNodeAlignmentContract(node)
    const shell = document.createElement('div')
    shell.className = 'graph-node-shell'

    const dot = document.createElement('button')
    dot.type = 'button'
    dot.className = buildGraphNodeDotClass(node, portal, alignment, depth)
    dot.setAttribute('aria-label', `查看 ${node.name || node.id}`)
    dot.disabled = state.busy
    bindNodePermissionTooltip(dot, node)
    dot.addEventListener('mouseenter', () => {
      state.hoveredNodeId = node.id
    })
    dot.addEventListener('click', () => {
      state.nodeInspectorTab = 'info'
      void selectNode(node.id)
    })
    dot.addEventListener('contextmenu', (event) => openNodeContextMenu(event, node.id))

    const label = document.createElement('button')
    label.type = 'button'
    label.className = buildGraphNodeLabelClass(node, portal, alignment, depth)
    label.disabled = state.busy
    label.addEventListener('click', () => {
      state.nodeInspectorTab = 'info'
      void selectNode(node.id)
    })
    label.addEventListener('contextmenu', (event) => openNodeContextMenu(event, node.id))

    const title = document.createElement('span')
    title.className = 'graph-node-label-title'
    title.textContent = node.name || node.id

    const badges = document.createElement('div')
    badges.className = 'graph-node-label-badges'

    const status = document.createElement('span')
    status.className = `graph-node-mini-pill status-${String(node.progress?.status || 'pending').toLowerCase().replace(/[^a-z0-9-]/g, '-')}`
    status.textContent = formatNodeStatus(node)
    badges.append(status)

    if (portal) {
      const portalBadge = document.createElement('span')
      portalBadge.className = 'graph-node-mini-pill portal'
      portalBadge.textContent = `Portal ${formatPortalRelationLabel(portal)}`
      badges.append(portalBadge)
    }
    if (alignment) {
      const kgBadge = document.createElement('span')
      kgBadge.className = 'graph-node-mini-pill kg'
      kgBadge.textContent = 'KG'
      badges.append(kgBadge)
    }
    if (depth === 0) {
      const rootBadge = document.createElement('span')
      rootBadge.className = 'graph-node-mini-pill root'
      rootBadge.textContent = 'Root'
      badges.append(rootBadge)
    }

    const meta = document.createElement('span')
    meta.className = 'graph-node-label-meta'
    meta.textContent = buildGraphNodeSecondaryText(node, portal)

    label.append(title, meta)
    if (badges.childElementCount) label.append(badges)

    shell.append(dot, label)
    branch.append(shell)

    const visibleChildren = (node.childrenIds || [])
      .map((childId) => buildWorktreeGraph(childId, nodes, depth + 1))
      .filter(Boolean)
    if (visibleChildren.length) {
      const children = document.createElement('div')
      children.className = 'graph-children'
      visibleChildren.forEach((child) => children.append(child))
      branch.append(children)
    }

    return branch
  }

  function buildGraphNodeDotClass(node, portal, alignment, depth) {
    const classes = ['graph-node-dot']
    if (depth === 0) classes.push('root')
    if (portal) classes.push('portal')
    if (alignment) classes.push('aligned')
    if (node.id === state.selectedNodeId) classes.push('selected')
    if (node.id === state.snapshot?.focusedNodeId) classes.push('focused')
    const status = String(node.progress?.status || 'pending').toLowerCase()
    if (status) classes.push(`status-${status.replace(/[^a-z0-9-]/g, '-')}`)
    return classes.join(' ')
  }

  function buildGraphNodeLabelClass(node, portal, alignment, depth) {
    const classes = ['graph-node-label']
    if (depth === 0) classes.push('root')
    if (portal) classes.push('portal')
    if (alignment) classes.push('aligned')
    if (node.id === state.selectedNodeId) classes.push('selected')
    if (node.id === state.snapshot?.focusedNodeId) classes.push('focused')
    return classes.join(' ')
  }

  function buildGraphNodeSecondaryText(node, portal) {
    if (portal) return `${portal.status || 'pending-handshake'}${formatPortalEndpoint(portal) ? ` · ${formatPortalEndpoint(portal)}` : ''}`
    return agentModelLabel(node) || node.metadata?.agentProvider || agentLabel(node) || formatNodeStatus(node)
  }

  function createPanZoomViewport(key, content, extraClass) {
    const viewport = document.createElement('div')
    viewport.className = ['pan-zoom-viewport', extraClass].filter(Boolean).join(' ')

    const canvas = document.createElement('div')
    canvas.className = 'pan-zoom-content'
    if (key === 'tree') canvas.classList.add('tree-zoom-content')
    canvas.append(content)

    const hint = document.createElement('div')
    hint.className = 'pan-zoom-hint'
    hint.textContent = 'Ctrl+滚轮缩放 · 拖动画布移动 · 双击复位'

    viewport.append(canvas, hint)
    applyPanZoomTransform(canvas, getPanZoomState(key))
    wirePanZoomViewport(viewport, canvas, key)
    return viewport
  }

  function getPanZoomState(key) {
    if (!state.viewports[key]) state.viewports[key] = { scale: 1, x: 0, y: 0 }
    return state.viewports[key]
  }

  function applyPanZoomTransform(canvas, viewportState) {
    canvas.style.transform = `translate(${viewportState.x}px, ${viewportState.y}px) scale(${viewportState.scale})`
  }

  function clampPanZoomScale(value) {
    return Math.min(2.8, Math.max(0.32, value))
  }

  function isPanZoomInteractiveTarget(target) {
    return Boolean(target?.closest?.('button, input, textarea, select, a, [role="button"]'))
  }

  function wirePanZoomViewport(viewport, canvas, key) {
    viewport.addEventListener('wheel', (event) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      const viewportState = getPanZoomState(key)
      const rect = viewport.getBoundingClientRect()
      const beforeScale = viewportState.scale
      const nextScale = clampPanZoomScale(beforeScale * (event.deltaY < 0 ? 1.1 : 0.9))
      const pointerX = event.clientX - rect.left
      const pointerY = event.clientY - rect.top
      viewportState.x = pointerX - ((pointerX - viewportState.x) / beforeScale) * nextScale
      viewportState.y = pointerY - ((pointerY - viewportState.y) / beforeScale) * nextScale
      viewportState.scale = nextScale
      applyPanZoomTransform(canvas, viewportState)
    }, { passive: false })

    let drag = null
    viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || isPanZoomInteractiveTarget(event.target)) return
      const viewportState = getPanZoomState(key)
      drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: viewportState.x,
        originY: viewportState.y,
      }
      viewport.setPointerCapture?.(event.pointerId)
      viewport.classList.add('dragging')
    })
    viewport.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return
      const viewportState = getPanZoomState(key)
      viewportState.x = drag.originX + event.clientX - drag.startX
      viewportState.y = drag.originY + event.clientY - drag.startY
      applyPanZoomTransform(canvas, viewportState)
    })
    const finishDrag = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return
      viewport.releasePointerCapture?.(event.pointerId)
      viewport.classList.remove('dragging')
      drag = null
    }
    viewport.addEventListener('pointerup', finishDrag)
    viewport.addEventListener('pointercancel', finishDrag)
    viewport.addEventListener('dblclick', (event) => {
      if (isPanZoomInteractiveTarget(event.target)) return
      const viewportState = getPanZoomState(key)
      viewportState.scale = 1
      viewportState.x = 0
      viewportState.y = 0
      applyPanZoomTransform(canvas, viewportState)
    })
  }

  function renderWorktreeDetail() {
    elements.worktreeDetail.classList.toggle('graph-mode', state.worktreeView === 'graph')
    elements.worktreeDetail.classList.toggle('knowledge-mode', state.worktreeView === 'knowledge')
    if (state.worktreeView === 'graph') {
      renderGraphNodeInspector()
      return
    }
    if (state.worktreeView === 'mate') {
      renderMateDetail()
      return
    }
    if (state.worktreeView === 'knowledge') {
      renderKnowledgeGraphDetail()
      return
    }
    const tree = state.snapshot?.workTreeState
    const nodes = tree?.nodes || {}
    const node = getWorkbenchNode(nodes)
    elements.worktreeDetail.replaceChildren()
    if (!node) {
      elements.worktreeDetail.textContent = '切换到节点后，这里显示当前聚焦节点的节点权限。'
      return
    }

    const activeSession = getActiveSessionSummary()
    const title = document.createElement('div')
    title.className = 'worktree-detail-title'
    title.textContent = `节点权限 · ${node.name || node.id}`
    const grantedAreaLines = (node.grant?.workAreaIds || []).map((areaId, index) => `工作区 ${index + 1}: ${formatWorkAreaSummary(areaId)}`)
    const lines = [
      `节点 ID: ${node.id}`,
      `Desktop 选中: ${state.selectedNodeId || '-'}`,
      `Runtime 聚焦: ${state.snapshot?.focusedNodeId || '-'}`,
      `Session: ${activeSession ? `${activeSession.name} · ${activeSession.sessionEpoch}` : '未激活'}`,
      `Agent: ${agentLabel(node)}`,
      `模型: ${agentModelLabel(node) || 'unknown'}`,
      `Provider: ${node.metadata?.agentProvider || 'unknown'}`,
      `节点状态: ${formatNodeStatus(node)}`,
      `当前活跃工作区: ${node.id === state.snapshot?.focusedNodeId ? formatWorkAreaSummary(state.snapshot?.activeWorkAreaId) : '-'}`,
      `目标: ${node.goal || '-'}`,
      `摘要: ${node.progress?.summary || '-'}`,
      `节点能力: ${(node.grant?.capabilities || []).join(', ') || '-'}`,
      `工作区数量: ${(node.grant?.workAreaIds || []).length}`,
      ...(grantedAreaLines.length ? grantedAreaLines : ['工作区: -']),
    ]
    const portal = getNodePortalState(node)
    if (portal) {
      lines.push(
        `Portal: ${formatPortalRelationLabel(portal)} · ${portal.status || 'pending-handshake'} · link=${portal.linkId || '-'}`,
        `Portal endpoint: ${formatPortalEndpoint(portal) || '-'}`,
        `Portal mailbox: ${portal.mailboxSize || 100} 条 / box`,
      )
    }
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

  function renderGraphNodeInspector() {
    const nodes = state.snapshot?.workTreeState?.nodes || {}
    const node = getGraphWorkbenchNode(nodes)
    elements.worktreeDetail.replaceChildren()
    if (!node) {
      elements.worktreeDetail.textContent = '点击 Tree 中的圆形节点后，这里会显示该节点的完整信息与管理选项。'
      return
    }

    const title = document.createElement('div')
    title.className = 'worktree-detail-title'
    title.textContent = `节点面板 · ${node.name || node.id}`

    const tabs = document.createElement('div')
    tabs.className = 'node-inspector-tabs'
    ;[
      ['info', '信息'],
      ['manage', '管理'],
      ['knowledge', 'KG'],
    ].forEach(([key, label]) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'node-inspector-tab'
      if (state.nodeInspectorTab === key) button.classList.add('active')
      button.textContent = label
      button.addEventListener('click', () => {
        state.nodeInspectorTab = key
        renderWorktreeDetail()
      })
      tabs.append(button)
    })

    const panel = document.createElement('div')
    panel.className = 'node-inspector-panel'
    if (state.nodeInspectorTab === 'manage') {
      renderGraphNodeManagePanel(panel, node)
    } else if (state.nodeInspectorTab === 'knowledge') {
      renderGraphNodeKnowledgePanel(panel, node)
    } else {
      renderGraphNodeInfoPanel(panel, node)
    }

    elements.worktreeDetail.append(title, tabs, panel)
  }

  function renderGraphNodeInfoPanel(container, node) {
    const access = getCurrentAccountAccess(node)
    const portal = getNodePortalState(node)
    const alignment = readNodeAlignmentContract(node)
    const activeSession = getActiveSessionSummary()

    appendNodeInspectorCard(container, '节点信息', [
      `节点 ID: ${node.id}`,
      `节点状态: ${formatNodeStatus(node)}`,
      `当前 Session: ${activeSession ? `${activeSession.name} · ${activeSession.sessionEpoch}` : '未激活'}`,
      `Agent: ${agentLabel(node)}`,
      `模型: ${agentModelLabel(node) || 'unknown'}`,
      `Provider: ${node.metadata?.agentProvider || 'unknown'}`,
      `目标: ${node.goal || '-'}`,
      `摘要: ${node.progress?.summary || '-'}`,
      `工作区: ${(node.grant?.workAreaIds || []).map((areaId) => formatWorkAreaSummary(areaId)).join(' / ') || '-'}`,
      `节点能力: ${(node.grant?.capabilities || []).join(', ') || '-'}`,
    ])

    if (portal) {
      appendNodeInspectorCard(container, 'Portal', [
        `角色: ${formatPortalRelationLabel(portal)}`,
        `状态: ${portal.status || 'pending-handshake'}`,
        `Endpoint: ${formatPortalEndpoint(portal) || '-'}`,
        `Mailbox: ${portal.mailboxSize || 100} 条`,
      ])
    }

    appendNodeInspectorCard(container, '当前账号权限', [
      `账号: ${access?.accountLabel || state.snapshot?.accountLabel || '-'}`,
      `授权状态: ${access?.authorized ? (access.withinPermissionScope ? '在授权范围内' : '不在授权范围内') : '未授权'}`,
      `权限根: ${access?.permissionNodeLabel || '未授权'}`,
      `可读工作区: ${Number(access?.readableAreaCount || 0)}`,
      `有效能力: ${formatPermissionList(access?.effectiveCapabilities)}`,
      `用户权限: ${formatPermissionList(access?.allowedInterventions)}`,
      `可改模型: ${access?.canSelectModel ? '是' : '否'}`,
      ...(access?.reason ? [`说明: ${access.reason}`] : []),
    ])

    appendNodeInspectorCard(container, 'KG 摘要', [
      `对齐状态: ${alignment ? '已配置' : '未配置'}`,
      `Objective: ${alignment?.objective || node.goal || '-'}`,
      `Deliverables: ${(alignment?.task?.deliverables || []).length}`,
      `Attention: ${(alignment?.attentionPoints || []).length}`,
      `Checkpoints: ${(alignment?.checkpoints || []).length}`,
    ])
  }

  function renderGraphNodeManagePanel(container, node) {
    const portal = getNodePortalState(node)
    const alignment = readNodeAlignmentContract(node)
    appendNodeInspectorCard(container, '管理与编辑', [
      `Portal: ${portal ? `${formatPortalRelationLabel(portal)} · ${portal.status || 'pending-handshake'}` : '未启用'}`,
      `节点对齐: ${alignment ? '已配置' : '未配置'}`,
    ], [
      createNodeInspectorAction('基本配置', () => { void openNodeEditorModal(node, 'basic') }, state.busy),
      createNodeInspectorAction(portal ? 'Portal 属性' : '启用 Portal', () => { void openNodeEditorModal(node, 'portal') }, state.busy),
      createNodeInspectorAction('用户授权码', () => { void openAuthorizationModal(node) }, state.busy),
      createNodeInspectorAction('新增子节点', () => { void openChildNodeModal(node) }, state.busy),
      createNodeInspectorAction(alignment ? '编辑对齐' : '创建对齐', () => { void openKnowledgeGraphModal('alignment', node) }, state.busy || typeof desktop.knowledgeAction !== 'function'),
    ])
    appendInlinePortalEditor(container, node, portal)
    appendInlineGrantEditor(container, node)
    appendInlineAlignmentEditor(container, node, alignment)
  }

  function renderGraphNodeKnowledgePanel(container, node) {
    const rootNode = getWorktreeNode(state.snapshot?.workTreeState?.rootNodeId)
    const rootGraph = getRootKnowledgeGraphSnapshot()
    const alignment = readNodeAlignmentContract(node)

    appendNodeInspectorCard(container, '当前节点对齐', [
      `Objective: ${alignment?.objective || node.goal || '-'}`,
      `Deliverables: ${(alignment?.task?.deliverables || []).length}`,
      `Upstream: ${(alignment?.task?.upstreamInputs || []).length}`,
      `Downstream: ${(alignment?.task?.downstreamConsumers || []).length}`,
      `Attention: ${(alignment?.attentionPoints || []).length}`,
      `Checkpoints: ${(alignment?.checkpoints || []).length}`,
    ], [
      createNodeInspectorAction(alignment ? '编辑当前对齐' : '创建对齐', () => { void openKnowledgeGraphModal('alignment', node) }, state.busy || typeof desktop.knowledgeAction !== 'function'),
    ])

    const visual = buildKnowledgeGraphVisual(rootGraph, node.id)
    if (visual) {
      const visualCard = document.createElement('section')
      visualCard.className = 'node-inspector-card kg-visual-card'
      const heading = document.createElement('div')
      heading.className = 'node-inspector-card-title'
      heading.textContent = '完整 KG'
      visualCard.append(heading, visual)
      container.append(visualCard)
    }

    appendNodeInspectorCard(container, 'Root KG', [
      `Scenario: ${rootGraph?.scenario || rootNode?.goal || state.snapshot?.projectName || '-'}`,
      `Nodes: ${rootGraph?.nodes?.length || 0}`,
      `Edges: ${rootGraph?.edges?.length || 0}`,
      `最近更新: ${rootGraph?.updatedAt ? formatDateTime(rootGraph.updatedAt) : '未生成'}`,
    ], [
      createNodeInspectorAction('编辑 Root 图谱', () => { void openKnowledgeGraphModal('graph', rootNode) }, state.busy || !rootNode || typeof desktop.knowledgeAction !== 'function'),
      createNodeInspectorAction('完整 KG', () => { void openKnowledgeGraphModal('viewer', rootNode) }, state.busy || !rootNode),
    ])
  }

  function appendNodeInspectorCard(container, title, lines, actions) {
    const card = document.createElement('section')
    card.className = 'node-inspector-card'
    const heading = document.createElement('div')
    heading.className = 'node-inspector-card-title'
    heading.textContent = title
    const body = document.createElement('div')
    body.className = 'node-inspector-lines'
    lines.filter(Boolean).forEach((line) => {
      const item = document.createElement('div')
      item.className = 'node-inspector-line'
      item.textContent = line
      body.append(item)
    })
    card.append(heading, body)
    if (Array.isArray(actions) && actions.length) {
      const footer = document.createElement('div')
      footer.className = 'node-inspector-actions'
      actions.forEach((action) => footer.append(action))
      card.append(footer)
    }
    container.append(card)
  }

  function createNodeInspectorAction(label, onClick, disabled) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'ghost-button small'
    button.textContent = label
    button.disabled = !!disabled
    button.addEventListener('click', onClick)
    return button
  }

  function createInlineEditorCard(title) {
    const card = document.createElement('section')
    card.className = 'node-inspector-card inline-node-editor'
    const heading = document.createElement('div')
    heading.className = 'node-inspector-card-title'
    heading.textContent = title
    const body = document.createElement('div')
    body.className = 'inline-editor-grid'
    const actions = document.createElement('div')
    actions.className = 'node-inspector-actions'
    const message = document.createElement('div')
    message.className = 'inline-editor-message'
    card.append(heading, body, actions, message)
    return { card, body, actions, message }
  }

  function appendInlineField(container, label, field) {
    const wrapper = document.createElement('div')
    wrapper.className = 'inline-editor-field'
    const caption = document.createElement('span')
    caption.textContent = label
    wrapper.append(caption, field)
    container.append(wrapper)
    return field
  }

  function createTextInput(value = '') {
    const input = document.createElement('input')
    input.type = 'text'
    input.value = value || ''
    return input
  }

  function createNumberInput(value = '') {
    const input = document.createElement('input')
    input.type = 'number'
    input.min = '0'
    input.value = value ? String(value) : ''
    return input
  }

  function createInlineTextarea(value = '', rows = 3) {
    const textarea = document.createElement('textarea')
    textarea.rows = rows
    textarea.value = value || ''
    return textarea
  }

  function createRoleSelect(value = 'parallel') {
    const select = document.createElement('select')
    ;['parallel', 'parent', 'child'].forEach((role) => {
      const option = document.createElement('option')
      option.value = role
      option.textContent = role
      select.append(option)
    })
    select.value = value || 'parallel'
    return select
  }

  function appendInlinePortalEditor(container, node, portal) {
    const editor = createInlineEditorCard('Portal 直改')
    const disabled = state.busy || typeof desktop.nodeEditor !== 'function'
    const enabled = document.createElement('input')
    enabled.type = 'checkbox'
    enabled.checked = !!portal
    enabled.disabled = disabled
    const toggle = document.createElement('label')
    toggle.className = 'portal-enable-toggle inline'
    toggle.append(enabled, document.createTextNode('启用 Portal'))
    editor.body.append(toggle)

    const fields = document.createElement('div')
    fields.className = 'inline-editor-grid compact'
    const ip = appendInlineField(fields, 'IP / Host', createTextInput(portal?.ip || ''))
    const port = appendInlineField(fields, 'Port', createNumberInput(portal?.port || ''))
    const authCode = appendInlineField(fields, '授权码', createTextInput(portal?.userAuthorizationCode || ''))
    const mailboxSize = appendInlineField(fields, 'Mailbox', createNumberInput(portal?.mailboxSize || 100))
    const localRole = appendInlineField(fields, 'Role', createRoleSelect(portal?.localRole || 'parallel'))
    editor.body.append(fields)

    const syncDisabled = () => {
      ;[ip, port, authCode, mailboxSize, localRole].forEach((field) => {
        field.disabled = disabled || !enabled.checked
      })
      fields.classList.toggle('disabled', !enabled.checked)
    }
    enabled.addEventListener('change', syncDisabled)
    syncDisabled()

    const saveButton = createNodeInspectorAction('保存 Portal', async () => {
      const parsedPort = port.value ? Number.parseInt(port.value, 10) : null
      const parsedMailbox = mailboxSize.value ? Number.parseInt(mailboxSize.value, 10) : 100
      await saveInlineNodeEditor(editor.message, {
        action: 'apply-node',
        nodeId: node.id,
        portalEnabled: enabled.checked,
        portalIp: ip.value.trim(),
        portalPort: Number.isInteger(parsedPort) ? parsedPort : null,
        portalAuthorizationCode: authCode.value.trim(),
        portalMailboxSize: Number.isInteger(parsedMailbox) ? parsedMailbox : 100,
        portalLocalRole: localRole.value || 'parallel',
      })
    }, disabled)
    editor.actions.append(saveButton)
    container.append(editor.card)
  }

  function appendInlineGrantEditor(container, node) {
    const editor = createInlineEditorCard('节点权限直改')
    const disabled = state.busy || typeof desktop.nodeEditor !== 'function'
    const areas = Object.values(state.snapshot?.workTreeState?.areas || {})
    const selectedAreaIds = new Set(node.grant?.workAreaIds || [])
    const selectedCapabilities = new Set(node.grant?.capabilities || [])

    const areaGroup = document.createElement('div')
    areaGroup.className = 'inline-check-grid'
    areas.forEach((area) => {
      const item = createInlineCheckbox('grant-area', area.id, area.name || area.id, selectedAreaIds.has(area.id), disabled)
      areaGroup.append(item)
    })
    appendInlineField(editor.body, '工作区', areaGroup)

    const capabilityGroup = document.createElement('div')
    capabilityGroup.className = 'inline-check-grid compact'
    const capabilityOptions = [...new Set([...WORKTREE_CAPABILITY_OPTIONS, ...selectedCapabilities])]
    capabilityOptions.forEach((capability) => {
      const item = createInlineCheckbox('grant-capability', capability, capability, selectedCapabilities.has(capability), disabled)
      capabilityGroup.append(item)
    })
    appendInlineField(editor.body, '能力', capabilityGroup)

    const saveButton = createNodeInspectorAction('保存权限', async () => {
      await saveInlineNodeEditor(editor.message, {
        action: 'apply-node',
        nodeId: node.id,
        workAreaIds: selectedInlineCheckboxValues(areaGroup),
        capabilities: selectedInlineCheckboxValues(capabilityGroup),
      })
    }, disabled)
    editor.actions.append(saveButton, createNodeInspectorAction('完整授权', () => { void openNodeEditorModal(node, 'authorization') }, state.busy))
    container.append(editor.card)
  }

  function appendInlineAlignmentEditor(container, node, alignment) {
    const editor = createInlineEditorCard('KG 对齐直改')
    const disabled = state.busy || typeof desktop.knowledgeAction !== 'function'
    const base = alignment || buildSuggestedAlignmentContract(node)
    const objective = appendInlineField(editor.body, 'Objective', createInlineTextarea(base.objective || node.goal || '', 2))
    const deliverables = appendInlineField(editor.body, 'Deliverables', createInlineTextarea(formatLineList(base.task?.deliverables), 3))
    const upstream = appendInlineField(editor.body, 'Upstream', createInlineTextarea(formatLineList(base.task?.upstreamInputs), 2))
    const downstream = appendInlineField(editor.body, 'Downstream', createInlineTextarea(formatLineList(base.task?.downstreamConsumers), 2))
    const attention = appendInlineField(editor.body, 'Attention', createInlineTextarea(formatAttentionLines(base.attentionPoints), 3))
    const checkpoints = appendInlineField(editor.body, 'Checkpoints', createInlineTextarea(formatCheckpointLines(base.checkpoints), 3))
    ;[objective, deliverables, upstream, downstream, attention, checkpoints].forEach((field) => { field.disabled = disabled })

    const saveButton = createNodeInspectorAction('保存对齐', async () => {
      await saveInlineKnowledge(editor.message, {
        ...base,
        nodeId: node.id,
        objective: objective.value.trim() || node.goal || node.name || node.id,
        task: {
          ...(base.task || {}),
          summary: base.task?.summary || node.progress?.summary || node.goal || '',
          deliverables: collectLineList(deliverables.value),
          upstreamInputs: collectLineList(upstream.value),
          downstreamConsumers: collectLineList(downstream.value),
        },
        attentionPoints: buildAttentionPoints(attention.value, base.attentionPoints),
        checkpoints: buildCheckpoints(checkpoints.value, base.checkpoints, node.id),
        updatedAt: new Date().toISOString(),
      }, node.id)
    }, disabled)
    editor.actions.append(saveButton, createNodeInspectorAction('完整 KG 编辑', () => { void openKnowledgeGraphModal('alignment', node) }, disabled))
    container.append(editor.card)
  }

  function createInlineCheckbox(name, value, label, checked, disabled) {
    const wrapper = document.createElement('label')
    wrapper.className = 'inline-check'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.name = name
    input.value = value
    input.checked = checked
    input.disabled = disabled
    const text = document.createElement('span')
    text.textContent = label
    wrapper.append(input, text)
    return wrapper
  }

  function selectedInlineCheckboxValues(container) {
    return [...container.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value)
  }

  async function saveInlineNodeEditor(messageElement, payload) {
    try {
      messageElement.textContent = 'Saving...'
      messageElement.classList.remove('error')
      const response = await desktop.nodeEditor(payload)
      if (response?.state) applyServerState(response.state)
      renderAll()
      if (response?.message) showStatusMessage(response.message)
    } catch (error) {
      messageElement.textContent = error instanceof Error ? error.message : String(error)
      messageElement.classList.add('error')
    }
  }

  async function saveInlineKnowledge(messageElement, alignment, nodeId) {
    try {
      messageElement.textContent = 'Saving...'
      messageElement.classList.remove('error')
      const response = await desktop.knowledgeAction({ action: 'save-node-alignment', nodeId, alignment })
      applyServerState(response)
      renderAll()
      if (response?.message) showStatusMessage(response.message)
    } catch (error) {
      messageElement.textContent = error instanceof Error ? error.message : String(error)
      messageElement.classList.add('error')
    }
  }

  function formatLineList(values) {
    return Array.isArray(values) ? values.join('\n') : ''
  }

  function collectLineList(value) {
    return String(value || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  }

  function formatAttentionLines(values) {
    return Array.isArray(values)
      ? values.map((entry) => [entry.title, entry.summary].filter(Boolean).join(' :: ')).join('\n')
      : ''
  }

  function formatCheckpointLines(values) {
    return Array.isArray(values) ? values.map((entry) => entry.title).filter(Boolean).join('\n') : ''
  }

  function buildAttentionPoints(value, existing = []) {
    return collectLineList(value).map((line, index) => {
      const parts = line.split('::')
      const title = (parts.shift() || '').trim()
      const summary = parts.join('::').trim()
      const current = existing[index] || {}
      return {
        id: current.id || `attention-${index + 1}`,
        title,
        severity: current.severity || 'watch',
        summary: summary || current.summary || undefined,
        triggers: current.triggers || [],
        requiredActions: current.requiredActions || [],
        relatedNodeIds: current.relatedNodeIds || [],
        relatedAreaIds: current.relatedAreaIds || [],
      }
    })
  }

  function buildCheckpoints(value, existing = [], nodeId) {
    return collectLineList(value).map((title, index) => {
      const current = existing[index] || {}
      return {
        id: current.id || `checkpoint-${index + 1}`,
        title,
        cadence: current.cadence || 'manual',
        producerNodeId: current.producerNodeId || nodeId,
        consumerNodeIds: current.consumerNodeIds || [],
        requiredArtifacts: current.requiredArtifacts || [],
        blockedByAttentionIds: current.blockedByAttentionIds || [],
      }
    })
  }

  function getGraphWorkbenchNode(nodes) {
    return nodes[state.selectedNodeId] || nodes[state.snapshot?.focusedNodeId] || null
  }

  function renderMateDetail() {
    elements.worktreeDetail.replaceChildren()
    const mate = state.mate
    const title = document.createElement('div')
    title.className = 'worktree-detail-title'
    title.textContent = 'Mate · 项目成员'
    const body = document.createElement('div')
    body.className = 'worktree-detail-body'
    const lines = [
      `多人模式: ${mate?.collaborationEnabled ? 'enabled' : 'disabled'}`,
      `当前权限根: ${mate?.currentPermissionNodeLabel || '未授权'}`,
      `可管理成员: ${mate?.canManageMembers ? '是' : '否'}`,
      `已加入账号: ${mate?.entries?.length || 0}`,
      `待处理邀请: ${mate?.pendingInvites || 0}`,
      `协作入口: ${mate?.collaborationEndpoint || '-'}`,
    ]
    lines.forEach((line) => {
      const item = document.createElement('div')
      item.className = 'worktree-detail-line'
      item.textContent = line
      body.append(item)
    })
    elements.worktreeDetail.append(title, body)
  }

  function renderKnowledgeGraphList() {
    const tree = state.snapshot?.workTreeState
    const nodes = tree?.nodes || {}
    const rootId = tree?.rootNodeId || Object.keys(nodes)[0]
    const ordered = []
    if (rootId) collectNodes(rootId, nodes, ordered, 0)
    const rootNode = rootId ? nodes[rootId] : null
    const rootGraph = getRootKnowledgeGraphSnapshot()
    const alignedCount = ordered.filter(({ node }) => !!readNodeAlignmentContract(node)).length

    if (!state.globalSearch || knowledgeSummarySearchableText(rootNode, rootGraph, alignedCount, ordered.length).includes(state.globalSearch)) {
      elements.worktreeList.append(buildKnowledgeGraphSummaryCard(rootNode, rootGraph, alignedCount, ordered.length))
    }

    ordered.forEach(({ node }) => {
      const alignment = readNodeAlignmentContract(node)
      if (state.globalSearch && !knowledgeNodeSearchableText(node, alignment).includes(state.globalSearch)) return
      elements.worktreeList.append(buildKnowledgeAlignmentCard(node, alignment))
    })

    if (!elements.worktreeList.childElementCount) {
      const empty = document.createElement('div')
      empty.className = 'empty-sidebar'
      empty.textContent = state.globalSearch ? '没有匹配的知识图谱条目' : '当前项目还没有知识图谱条目'
      elements.worktreeList.append(empty)
    }
  }

  function buildKnowledgeGraphSummaryCard(rootNode, rootGraph, alignedCount, totalNodes) {
    const card = document.createElement('article')
    card.className = 'kg-card primary'

    const header = document.createElement('div')
    header.className = 'kg-card-header'
    const titleWrap = document.createElement('div')
    titleWrap.className = 'kg-card-title-wrap'
    const title = document.createElement('div')
    title.className = 'kg-card-title'
    title.textContent = `Root Graph · ${rootNode?.name || state.snapshot?.projectName || 'project'}`
    const meta = document.createElement('div')
    meta.className = 'kg-card-meta'
    meta.textContent = rootGraph?.scenario || rootNode?.goal || '尚未定义 scenario'
    titleWrap.append(title, meta)

    const pills = document.createElement('div')
    pills.className = 'kg-pill-row'
    ;[
      `nodes ${rootGraph?.nodes?.length || 0}`,
      `edges ${rootGraph?.edges?.length || 0}`,
      `align ${alignedCount}/${totalNodes}`,
    ].forEach((label) => {
      const pill = document.createElement('span')
      pill.className = 'kg-pill'
      pill.textContent = label
      pills.append(pill)
    })
    header.append(titleWrap, pills)

    const body = document.createElement('div')
    body.className = 'kg-card-body'
    ;[
      `最近更新: ${rootGraph?.updatedAt ? formatDateTime(rootGraph.updatedAt) : '未生成'}`,
      `同步模型: ${rootGraph?.metadata?.syncModel || 'append-only-portal-mailbox'}`,
      `分发模式: ${rootGraph?.metadata?.distributionModel || 'local-first-control-plane'}`,
      'presence 只保留瞬时 awareness，不写入持久图谱。',
    ].forEach((line) => {
      const item = document.createElement('div')
      item.className = 'kg-card-line'
      item.textContent = line
      body.append(item)
    })

    const actions = document.createElement('div')
    actions.className = 'kg-card-actions'

    const editButton = document.createElement('button')
    editButton.type = 'button'
    editButton.className = 'ghost-button small'
    editButton.textContent = '编辑 Root 图谱'
    editButton.disabled = state.busy || typeof desktop.knowledgeAction !== 'function'
    editButton.addEventListener('click', () => {
      void openKnowledgeGraphModal('graph', rootNode)
    })
    actions.append(editButton)

    const viewerButton = document.createElement('button')
    viewerButton.type = 'button'
    viewerButton.className = 'ghost-button small'
    viewerButton.textContent = '完整 KG'
    viewerButton.disabled = state.busy || !rootNode
    viewerButton.addEventListener('click', () => {
      void openKnowledgeGraphModal('viewer', rootNode)
    })
    actions.append(viewerButton)

    const syncButton = document.createElement('button')
    syncButton.type = 'button'
    syncButton.className = 'ghost-button small'
    syncButton.textContent = '从树同步'
    syncButton.disabled = state.busy || typeof desktop.knowledgeAction !== 'function'
    syncButton.addEventListener('click', () => {
      void syncKnowledgeGraphFromTree()
    })
    actions.append(syncButton)

    if (rootNode?.id) {
      const focusButton = document.createElement('button')
      focusButton.type = 'button'
      focusButton.className = 'ghost-button small'
      focusButton.textContent = '定位 Root'
      focusButton.disabled = state.busy
      focusButton.addEventListener('click', () => {
        void selectNode(rootNode.id)
      })
      actions.append(focusButton)
    }

    card.append(header, body, actions)
    return card
  }

  function buildKnowledgeAlignmentCard(node, alignment) {
    const card = document.createElement('article')
    card.className = 'kg-card'
    if (node.id === state.selectedNodeId) card.classList.add('selected')
    if (!alignment) card.classList.add('missing')

    const header = document.createElement('div')
    header.className = 'kg-card-header'
    const titleWrap = document.createElement('div')
    titleWrap.className = 'kg-card-title-wrap'
    const title = document.createElement('div')
    title.className = 'kg-card-title'
    title.textContent = node.name || node.id
    const meta = document.createElement('div')
    meta.className = 'kg-card-meta'
    meta.textContent = alignment?.objective || node.goal || '未配置 objective'
    titleWrap.append(title, meta)

    const scope = document.createElement('span')
    scope.className = 'kg-scope-pill'
    scope.textContent = alignment ? 'aligned' : 'draft'
    header.append(titleWrap, scope)

    const body = document.createElement('div')
    body.className = 'kg-card-body'
    ;[
      `Deliverables: ${(alignment?.task?.deliverables || []).length}`,
      `Upstream: ${(alignment?.task?.upstreamInputs || []).length} · Downstream: ${(alignment?.task?.downstreamConsumers || []).length}`,
      `Attention: ${(alignment?.attentionPoints || []).length} · Checkpoints: ${(alignment?.checkpoints || []).length}`,
      `状态: ${node.progress?.status || 'pending'} · ${node.progress?.summary || '暂无摘要'}`,
    ].forEach((line) => {
      const item = document.createElement('div')
      item.className = 'kg-card-line'
      item.textContent = line
      body.append(item)
    })

    const actions = document.createElement('div')
    actions.className = 'kg-card-actions'

    const editButton = document.createElement('button')
    editButton.type = 'button'
    editButton.className = 'ghost-button small'
    editButton.textContent = alignment ? '编辑对齐' : '创建对齐'
    editButton.disabled = state.busy || typeof desktop.knowledgeAction !== 'function'
    editButton.addEventListener('click', () => {
      void openKnowledgeGraphModal('alignment', node)
    })
    actions.append(editButton)

    const focusButton = document.createElement('button')
    focusButton.type = 'button'
    focusButton.className = 'ghost-button small'
    focusButton.textContent = '定位节点'
    focusButton.disabled = state.busy
    focusButton.addEventListener('click', () => {
      void selectNode(node.id)
    })
    actions.append(focusButton)

    card.addEventListener('click', () => {
      state.selectedNodeId = node.id
      renderWorktreeDetail()
      renderPermissions()
    })
    card.append(header, body, actions)
    return card
  }

  function renderKnowledgeGraphDetail() {
    elements.worktreeDetail.replaceChildren()
    const tree = state.snapshot?.workTreeState
    const nodes = tree?.nodes || {}
    const selectedNode = getWorkbenchNode(nodes)
    const alignment = selectedNode ? readNodeAlignmentContract(selectedNode) : null
    const graph = getRootKnowledgeGraphSnapshot()
    const totalNodes = Object.keys(nodes).length
    const alignedCount = Object.values(nodes).filter((node) => !!readNodeAlignmentContract(node)).length

    const title = document.createElement('div')
    title.className = 'worktree-detail-title'
    title.textContent = selectedNode ? `Knowledge Graph · ${selectedNode.name || selectedNode.id}` : 'Knowledge Graph · 项目视图'

    const body = document.createElement('div')
    body.className = 'worktree-detail-body'
    ;[
      `图谱规模: ${graph?.nodes?.length || 0} nodes / ${graph?.edges?.length || 0} edges`,
      `对齐覆盖: ${alignedCount}/${totalNodes}`,
      `当前 objective: ${alignment?.objective || selectedNode?.goal || '-'}`,
      `当前 Deliverables: ${(alignment?.task?.deliverables || []).length}`,
      `当前 Attention: ${(alignment?.attentionPoints || []).length} · Checkpoints: ${(alignment?.checkpoints || []).length}`,
      '分发参考: durable graph 走 local-first snapshot，presence 走 ephemeral awareness。',
      'Portal 同步建议: control plane 与 mailbox data plane 分离，允许 provider mesh 冗余链路。',
    ].forEach((line) => {
      const item = document.createElement('div')
      item.className = 'worktree-detail-line'
      item.textContent = line
      body.append(item)
    })
    const visual = buildKnowledgeGraphVisual(graph, selectedNode?.id)
    if (visual) elements.worktreeDetail.append(title, visual, body)
    else elements.worktreeDetail.append(title, body)
  }

  async function openKnowledgeGraphModal(mode, node) {
    if (!elements.knowledgeGraphModal || !elements.knowledgeGraphEditor || !elements.knowledgeGraphTitle || !elements.knowledgeGraphSummary) {
      showStatusMessage('KG 面板 DOM 未加载完整', true)
      return
    }
    if (mode !== 'viewer' && typeof desktop.knowledgeAction !== 'function') {
      showStatusMessage('当前桌面桥没有提供 knowledgeAction', true)
      return
    }
    const targetNode = mode === 'graph' || mode === 'viewer'
      ? getWorktreeNode(state.snapshot?.workTreeState?.rootNodeId)
      : node
    if (!targetNode) return
    state.knowledgeDialog = {
      mode,
      nodeId: targetNode.id,
    }
    hydrateKnowledgeGraphModal()
    renderKnowledgeGraphModal()
    elements.knowledgeGraphModal.hidden = false
  }

  function hydrateKnowledgeGraphModal() {
    const dialog = state.knowledgeDialog
    if (!dialog.mode) return
    const isGraphMode = dialog.mode === 'graph'
    const isViewerMode = dialog.mode === 'viewer'
    const targetNode = getWorktreeNode(dialog.nodeId)
    const alignment = targetNode ? readNodeAlignmentContract(targetNode) : null
    const rootGraph = getRootKnowledgeGraphSnapshot()
    const editorValue = isViewerMode
      ? (rootGraph || buildSuggestedKnowledgeGraphSnapshot())
      : isGraphMode
      ? (rootGraph || buildSuggestedKnowledgeGraphSnapshot())
      : (alignment || buildSuggestedAlignmentContract(targetNode))

    elements.knowledgeGraphTitle.textContent = isViewerMode
      ? `完整 KG · ${state.snapshot?.projectName || 'project'}`
      : isGraphMode
      ? `Root Graph · ${state.snapshot?.projectName || 'project'}`
      : `节点对齐 · ${targetNode?.name || dialog.nodeId}`
    elements.knowledgeGraphSubtitle.textContent = isViewerMode
      ? '只读查看当前 root knowledgeGraph 的完整快照。'
      : isGraphMode
      ? '编辑 root 节点 metadata.knowledgeGraph，或从当前 WorkTree 自动同步一版图谱。'
      : '编辑当前节点 metadata.alignmentContract，约束目标、交付物、注意点与 checkpoint。'
    elements.knowledgeGraphEditor.value = JSON.stringify(editorValue, null, 2)

    const summaryLines = isViewerMode
      ? buildKnowledgeGraphViewerSummaryLines(targetNode, rootGraph)
      : isGraphMode
      ? [
        `Scenario: ${rootGraph?.scenario || state.snapshot?.projectName || '-'}`,
        `Nodes: ${rootGraph?.nodes?.length || 0}`,
        `Edges: ${rootGraph?.edges?.length || 0}`,
        `Last updated: ${rootGraph?.updatedAt ? formatDateTime(rootGraph.updatedAt) : '未生成'}`,
      ]
      : [
        `Node: ${targetNode?.name || dialog.nodeId}`,
        `Objective: ${alignment?.objective || targetNode?.goal || '-'}`,
        `Deliverables: ${(alignment?.task?.deliverables || []).length}`,
        `Attention: ${(alignment?.attentionPoints || []).length} · Checkpoints: ${(alignment?.checkpoints || []).length}`,
      ]
    renderKnowledgeGraphSummary(summaryLines, isViewerMode || isGraphMode ? rootGraph : null)
    setModalMessage(
      elements.knowledgeGraphMessage,
      isViewerMode
        ? '只读模式。要改动图谱，请切到“编辑 Root 图谱”或“编辑当前对齐”。'
        : isGraphMode
          ? '可先同步，再做人工细化。'
          : '建议至少补齐 objective、deliverables 与 attentionPoints。',
      false,
    )
  }

  function renderKnowledgeGraphModal() {
    const isGraphMode = state.knowledgeDialog.mode === 'graph'
    const isViewerMode = state.knowledgeDialog.mode === 'viewer'
    elements.syncKnowledgeGraph.hidden = !isGraphMode
    elements.syncKnowledgeGraph.disabled = state.busy || !isGraphMode
    elements.knowledgeGraphEditor.disabled = state.busy
    elements.knowledgeGraphEditor.readOnly = isViewerMode
    elements.submitKnowledgeGraph.hidden = isViewerMode
    elements.submitKnowledgeGraph.disabled = state.busy || !state.knowledgeDialog.mode || isViewerMode
  }

  function buildKnowledgeGraphViewerSummaryLines(rootNode, rootGraph) {
    const nodes = rootGraph?.nodes || []
    const edges = rootGraph?.edges || []
    const sampleNodes = nodes.slice(0, 6).map((entry) => entry.title || entry.id).join(' · ')
    const sampleEdges = edges.slice(0, 5).map((entry) => `${entry.fromId} -> ${entry.toId}`).join(' · ')
    return [
      `Root: ${rootNode?.name || rootNode?.id || state.snapshot?.projectName || '-'}`,
      `Scenario: ${rootGraph?.scenario || '-'}`,
      `Nodes: ${nodes.length}`,
      `Edges: ${edges.length}`,
      `节点样本: ${sampleNodes || '-'}`,
      `边样本: ${sampleEdges || '-'}`,
      `最近更新: ${rootGraph?.updatedAt ? formatDateTime(rootGraph.updatedAt) : '未生成'}`,
    ]
  }

  function buildKnowledgeGraphVisual(rootGraph, selectedSourceNodeId) {
    const graphNodes = Array.isArray(rootGraph?.nodes) ? rootGraph.nodes.slice(0, 60) : []
    if (!graphNodes.length) return null
    const graphEdges = Array.isArray(rootGraph?.edges) ? rootGraph.edges : []
    const layouts = layoutKnowledgeGraphNodes(graphNodes)
    const layoutById = new Map(layouts.map((entry) => [entry.node.id, entry]))

    const visual = document.createElement('div')
    visual.className = 'kg-visual pan-zoom-viewport'
    const canvas = document.createElement('div')
    canvas.className = 'kg-visual-canvas pan-zoom-content'

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'kg-visual-svg')
    svg.setAttribute('viewBox', '0 0 100 100')
    svg.setAttribute('preserveAspectRatio', 'none')
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker')
    marker.setAttribute('id', 'kg-arrow')
    marker.setAttribute('markerWidth', '6')
    marker.setAttribute('markerHeight', '6')
    marker.setAttribute('refX', '5')
    marker.setAttribute('refY', '3')
    marker.setAttribute('orient', 'auto')
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    arrow.setAttribute('d', 'M0,0 L6,3 L0,6 Z')
    arrow.setAttribute('class', 'kg-visual-arrow')
    marker.append(arrow)
    defs.append(marker)
    svg.append(defs)

    graphEdges.forEach((edge) => {
      const fromLayout = layoutById.get(edge.fromId)
      const toLayout = layoutById.get(edge.toId)
      if (!fromLayout || !toLayout) return
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
      line.setAttribute('x1', String(fromLayout.x))
      line.setAttribute('y1', String(fromLayout.y))
      line.setAttribute('x2', String(toLayout.x))
      line.setAttribute('y2', String(toLayout.y))
      line.setAttribute('class', `kg-visual-edge kind-${cssToken(edge.kind)}`)
      line.setAttribute('marker-end', 'url(#kg-arrow)')
      svg.append(line)
    })

    canvas.append(svg)
    layouts.forEach((layout) => {
      const graphNode = layout.node
      const item = document.createElement('button')
      item.type = 'button'
      item.className = `kg-visual-node kind-${cssToken(graphNode.kind)} status-${cssToken(graphNode.status || 'draft')}`
      if (graphNode.sourceNodeId && graphNode.sourceNodeId === selectedSourceNodeId) item.classList.add('selected')
      item.style.left = `${layout.x}%`
      item.style.top = `${layout.y}%`
      const title = document.createElement('span')
      title.className = 'kg-visual-node-title'
      title.textContent = graphNode.title || graphNode.id
      const meta = document.createElement('span')
      meta.className = 'kg-visual-node-meta'
      meta.textContent = [graphNode.kind, graphNode.status || 'draft'].filter(Boolean).join(' · ')
      item.append(title, meta)
      if (graphNode.sourceNodeId && getWorktreeNode(graphNode.sourceNodeId)) {
        item.addEventListener('click', () => { void selectNode(graphNode.sourceNodeId) })
      } else {
        item.disabled = true
      }
      canvas.append(item)
    })
    const hint = document.createElement('div')
    hint.className = 'pan-zoom-hint'
    hint.textContent = 'Ctrl+滚轮缩放 · 拖动画布移动 · 双击复位'
    visual.append(canvas, hint)
    applyPanZoomTransform(canvas, getPanZoomState('kg'))
    wirePanZoomViewport(visual, canvas, 'kg')
    return visual
  }

  function layoutKnowledgeGraphNodes(graphNodes) {
    const buckets = new Map()
    graphNodes.forEach((graphNode, originalIndex) => {
      const bucket = KG_KIND_BUCKETS[graphNode.kind] ?? 2
      const entries = buckets.get(bucket) || []
      entries.push({ graphNode, originalIndex })
      buckets.set(bucket, entries)
    })
    const bucketKeys = [...buckets.keys()].sort((left, right) => left - right)
    const columnCount = Math.max(bucketKeys.length, 1)
    const bucketIndexByKey = new Map(bucketKeys.map((bucket, index) => [bucket, index]))

    return graphNodes.map((graphNode, originalIndex) => {
      const bucket = KG_KIND_BUCKETS[graphNode.kind] ?? 2
      const entries = buckets.get(bucket) || []
      const bucketPosition = entries.findIndex((entry) => entry.originalIndex === originalIndex)
      const columnIndex = bucketIndexByKey.get(bucket) ?? 0
      const x = columnCount === 1 ? 50 : 9 + (columnIndex / (columnCount - 1)) * 82
      const y = 11 + ((bucketPosition + 0.5) / Math.max(entries.length, 1)) * 78
      return { node: graphNode, x, y }
    })
  }

  function cssToken(value) {
    return String(value || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  }

  function renderKnowledgeGraphSummary(lines, graph) {
    elements.knowledgeGraphSummary.replaceChildren()
    lines.forEach((line) => {
      const item = document.createElement('div')
      item.className = 'kg-summary-line'
      item.textContent = line
      elements.knowledgeGraphSummary.append(item)
    })
    const visual = buildKnowledgeGraphVisual(graph, state.selectedNodeId)
    if (visual) elements.knowledgeGraphSummary.append(visual)
  }

  function closeKnowledgeGraphModal() {
    elements.knowledgeGraphModal.hidden = true
    state.knowledgeDialog = { mode: null, nodeId: null }
    elements.knowledgeGraphEditor.value = ''
    elements.knowledgeGraphEditor.readOnly = false
    elements.knowledgeGraphSummary.replaceChildren()
    elements.submitKnowledgeGraph.hidden = false
    setModalMessage(elements.knowledgeGraphMessage, '-')
  }

  async function submitKnowledgeGraph() {
    const dialog = state.knowledgeDialog
    if (state.busy || !dialog.mode || dialog.mode === 'viewer' || typeof desktop.knowledgeAction !== 'function') return
    const raw = String(elements.knowledgeGraphEditor.value || '').trim()
    let payloadValue = null
    if (raw) {
      try {
        payloadValue = JSON.parse(raw)
      } catch (error) {
        setModalMessage(elements.knowledgeGraphMessage, error instanceof Error ? error.message : String(error), true)
        return
      }
    }

    try {
      const response = dialog.mode === 'graph'
        ? await desktop.knowledgeAction({ action: 'save-root-graph', graph: payloadValue })
        : await desktop.knowledgeAction({ action: 'save-node-alignment', nodeId: dialog.nodeId, alignment: payloadValue })
      applyServerState(response)
      renderAll()
      hydrateKnowledgeGraphModal()
      renderKnowledgeGraphModal()
      if (response?.message) showStatusMessage(response.message)
      setModalMessage(elements.knowledgeGraphMessage, response?.message || '已保存知识图谱配置', false)
    } catch (error) {
      setModalMessage(elements.knowledgeGraphMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  async function syncKnowledgeGraphFromTree() {
    if (state.busy || typeof desktop.knowledgeAction !== 'function') return
    try {
      const response = await desktop.knowledgeAction({ action: 'sync-graph-from-tree' })
      applyServerState(response)
      renderAll()
      if (state.knowledgeDialog.mode === 'graph') {
        hydrateKnowledgeGraphModal()
        renderKnowledgeGraphModal()
      }
      if (response?.message) showStatusMessage(response.message)
      setModalMessage(elements.knowledgeGraphMessage, response?.message || '已按当前 WorkTree 同步知识图谱', false)
    } catch (error) {
      setModalMessage(elements.knowledgeGraphMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  function getRootKnowledgeGraphSnapshot() {
    const rootNode = getWorktreeNode(state.snapshot?.workTreeState?.rootNodeId)
    const raw = rootNode?.metadata?.knowledgeGraph
    return isKnowledgeGraphSnapshotLike(raw) ? cloneKnowledgeJson(raw) : null
  }

  function readNodeAlignmentContract(node) {
    const raw = node?.metadata?.alignmentContract
    return isAlignmentContractLike(raw) ? cloneKnowledgeJson(raw) : null
  }

  function buildSuggestedAlignmentContract(node) {
    if (!node) return {
      version: '0.1.0',
      scenario: state.snapshot?.projectName || 'knowledge-graph',
      objective: '',
      task: { summary: '', deliverables: [], upstreamInputs: [], downstreamConsumers: [] },
      attentionPoints: [],
      checkpoints: [],
      updatedAt: new Date().toISOString(),
    }
    return {
      version: '0.1.0',
      scenario: state.snapshot?.projectName || node.name || node.id,
      nodeId: node.id,
      objective: node.goal || node.name || node.id,
      task: {
        summary: node.progress?.summary || node.goal || '',
        deliverables: [],
        upstreamInputs: [],
        downstreamConsumers: [],
        definitionOfDone: [],
        relatedGraphNodeIds: [],
      },
      attentionPoints: [],
      checkpoints: [],
      updatedAt: new Date().toISOString(),
      metadata: { source: 'desktop-scaffold' },
    }
  }

  function buildSuggestedKnowledgeGraphSnapshot() {
    const rootNode = getWorktreeNode(state.snapshot?.workTreeState?.rootNodeId)
    return {
      version: '0.1.0',
      scenario: state.snapshot?.projectName || rootNode?.goal || rootNode?.name || 'knowledge-graph',
      nodes: [],
      edges: [],
      updatedAt: new Date().toISOString(),
      metadata: {
        distributionModel: 'local-first-control-plane',
        syncModel: 'append-only-portal-mailbox',
        presenceModel: 'ephemeral-awareness',
      },
    }
  }

  function knowledgeSummarySearchableText(rootNode, rootGraph, alignedCount, totalNodes) {
    return [
      rootNode?.name,
      rootNode?.goal,
      rootGraph?.scenario,
      rootGraph?.metadata?.distributionModel,
      rootGraph?.metadata?.syncModel,
      `align ${alignedCount}/${totalNodes}`,
    ].filter(Boolean).join(' ').toLowerCase()
  }

  function knowledgeNodeSearchableText(node, alignment) {
    return [
      node.name,
      node.id,
      node.goal,
      node.progress?.summary,
      alignment?.objective,
      ...(alignment?.task?.deliverables || []),
      ...(alignment?.task?.upstreamInputs || []),
      ...(alignment?.task?.downstreamConsumers || []),
      ...(alignment?.attentionPoints || []).map((entry) => `${entry.title} ${entry.summary || ''}`),
    ].filter(Boolean).join(' ').toLowerCase()
  }

  function isAlignmentContractLike(value) {
    return Boolean(value)
      && typeof value === 'object'
      && !Array.isArray(value)
      && typeof value.objective === 'string'
      && value.task
      && typeof value.task === 'object'
      && Array.isArray(value.attentionPoints)
      && Array.isArray(value.checkpoints)
  }

  function isKnowledgeGraphSnapshotLike(value) {
    return Boolean(value)
      && typeof value === 'object'
      && !Array.isArray(value)
      && Array.isArray(value.nodes)
      && Array.isArray(value.edges)
  }

  function cloneKnowledgeJson(value) {
    return JSON.parse(JSON.stringify(value))
  }

  function subtreeMatchesWorktreeQuery(node, nodes) {
    if (worktreeSearchableText(node).includes(state.globalSearch || '')) return true
    return (node.childrenIds || []).some((childId) => {
      const child = nodes[childId]
      return child ? subtreeMatchesWorktreeQuery(child, nodes) : false
    })
  }

  function worktreeSearchableText(node) {
    const portal = getNodePortalState(node)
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
      portal ? 'portal' : '',
      portal?.localRole,
      portal?.endpoint,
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
    const access = getCurrentAccountAccess(selected)
    elements.permissionNode.textContent = `${focusedLabel}节点: ${selected.name || selected.id}`
    const visibleCapabilities = access?.effectiveCapabilities || []
    ;(visibleCapabilities.length ? visibleCapabilities : [access?.authorized ? 'no-effective-capabilities' : '未授权']).forEach((capability) => {
      const chip = document.createElement('span')
      chip.className = 'chip'
      chip.textContent = capability
      elements.permissionChips.append(chip)
    })
    const readableAreas = access?.readableAreaCount ?? 0
    elements.permissionMeta.textContent = `账号=${access?.accountLabel || state.snapshot?.accountLabel || '-'} · 权限根=${access?.permissionNodeLabel || '未授权'} · 可读工作区=${readableAreas} · 用户权限=${formatPermissionList(access?.allowedInterventions)}`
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
    const runtimeUnavailable = Boolean(state.runtimeError)
    elements.sendButton.disabled = runtimeUnavailable || (state.busy ? state.stopRequested : archivedSession)
    elements.sendButton.textContent = state.busy ? (state.stopRequested ? 'Stopping' : 'Stop') : 'Send'
    elements.sendButton.classList.toggle('stop', state.busy)
    elements.promptInput.disabled = runtimeUnavailable
    elements.addAttachment.disabled = runtimeUnavailable || state.busy
    elements.clearAttachments.disabled = runtimeUnavailable || state.busy || !getAttachmentItems().length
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
      if (payload.runtimeError) showStatusMessage(`Runtime startup failed: ${payload.runtimeError}`, true)
    } catch (error) {
      pushClientError(error)
    }
  }

  async function selectNode(nodeId, sessionId) {
    if (!nodeId || state.busy) return
    try {
      state.nodeInspectorTab = 'info'
      state.selectedNodeId = nodeId
      state.hoveredNodeId = nodeId
      renderWorktreeDetail()
      renderPermissions()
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
      syncAppearanceStateFromSettings()
      renderAll()
      renderSettings()
      if (payload.runtimeError) showStatusMessage(`Runtime startup failed: ${payload.runtimeError}`, true)
      showStatusMessage(mode === 'new' ? '已切换到本地项目' : '已打开本地项目')
    } catch (error) {
      pushClientError(error)
    }
  }

  async function chooseProjectWindow(mode) {
    hideMenus()
    if (typeof desktop.openProjectWindow !== 'function') {
      showStatusMessage('当前桌面桥没有提供多开窗口能力', true)
      return
    }
    try {
      const payload = await desktop.openProjectWindow(mode)
      if (payload?.canceled) return
      const pidLabel = payload?.pid ? ` · pid ${payload.pid}` : ''
      showStatusMessage(`已在新 Pepa Shell 打开 ${payload?.projectPath || '项目'}${pidLabel}`)
    } catch (error) {
      pushClientError(error)
    }
  }

  async function openAgentHubWorkspace() {
    hideMenus()
    if (typeof desktop.agentHub !== 'function') {
      showStatusMessage('当前桌面桥没有提供 AgentHub 启动能力', true)
      return
    }
    try {
      const result = await desktop.agentHub({ action: 'open' })
      const pidLabel = result?.pid ? ` · pid ${result.pid}` : ''
      const externalLabel = result?.external ? ' · 已复用现有服务' : ''
      showStatusMessage(`AgentHub 已打开：${result?.url || '本地工作台'}${pidLabel}${externalLabel}`)
    } catch (error) {
      pushClientError(error)
    }
  }

  async function showMobileSyncAddress() {
    hideMenus()
    if (typeof desktop.mobileSync !== 'function') {
      showStatusMessage('当前桌面桥没有提供手机同步地址能力', true)
      return
    }
    try {
      const result = await desktop.mobileSync()
      const recommendedUrl = result?.recommendedUrl || result?.localUrl || ''
      const addressLines = Array.isArray(result?.addresses) && result.addresses.length
        ? result.addresses.map((entry) => `${entry.url} (${entry.interfaceName})`)
        : [result?.localUrl || '未发现局域网地址']
      showMobileSyncAddressModal(recommendedUrl, addressLines)
      showStatusMessage(result?.message || `手机同步地址：${recommendedUrl}`)
    } catch (error) {
      pushClientError(error)
    }
  }

  async function copyMobileSyncCode() {
    if (typeof desktop.mobileSyncCode !== 'function') {
      showStatusMessage('当前桌面桥没有提供离线同步码能力', true)
      return
    }
    try {
      const result = await desktop.mobileSyncCode()
      await copyText(result?.code || '')
      showStatusMessage(result?.message || '离线同步码已复制')
    } catch (error) {
      pushClientError(error)
    }
  }

  function showMobileSyncAddressModal(recommendedUrl, addressLines) {
    document.getElementById('mobileSyncAddressModal')?.remove()
    const backdrop = document.createElement('div')
    backdrop.id = 'mobileSyncAddressModal'
    backdrop.className = 'modal-backdrop mobile-sync-backdrop'
    const panel = document.createElement('section')
    panel.className = 'mobile-sync-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-label', '手机同步地址')

    const header = document.createElement('header')
    header.className = 'mobile-sync-header'
    const title = document.createElement('div')
    title.className = 'mobile-sync-title'
    title.textContent = '手机同步地址'
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'icon-button'
    close.setAttribute('aria-label', 'Close')
    close.textContent = '×'
    close.addEventListener('click', () => backdrop.remove())
    header.append(title, close)

    const hint = document.createElement('p')
    hint.className = 'mobile-sync-hint'
    hint.textContent = '手机端手动输入下面这个地址；推荐地址已复制到电脑剪贴板。'

    const inputRow = document.createElement('div')
    inputRow.className = 'mobile-sync-copy-row'
    const input = document.createElement('input')
    input.type = 'text'
    input.readOnly = true
    input.value = recommendedUrl
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'send-button small'
    copy.textContent = '复制'
    copy.addEventListener('click', async () => {
      await copyText(recommendedUrl)
      showStatusMessage(`已复制：${recommendedUrl}`)
      input.select()
    })
    inputRow.append(input, copy)

    const offlineRow = document.createElement('div')
    offlineRow.className = 'mobile-sync-copy-row'
    const offlineHint = document.createElement('input')
    offlineHint.type = 'text'
    offlineHint.readOnly = true
    offlineHint.value = 'WiFi blocked? Copy an offline sync code and import it on Android.'
    const offlineCopy = document.createElement('button')
    offlineCopy.type = 'button'
    offlineCopy.className = 'send-button small'
    offlineCopy.textContent = '同步码'
    offlineCopy.addEventListener('click', copyMobileSyncCode)
    offlineRow.append(offlineHint, offlineCopy)

    const listTitle = document.createElement('div')
    listTitle.className = 'mobile-sync-list-title'
    listTitle.textContent = '候选地址'
    const list = document.createElement('div')
    list.className = 'mobile-sync-address-list'
    addressLines.forEach((line) => {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'mobile-sync-address-row'
      row.textContent = line
      row.addEventListener('click', async () => {
        const url = String(line).split(/\s+\(/)[0]
        await copyText(url)
        showStatusMessage(`已复制：${url}`)
      })
      list.append(row)
    })

    const footer = document.createElement('p')
    footer.className = 'mobile-sync-hint'
    footer.textContent = '如果手机仍连不上，确认手机和电脑在同一 WiFi，并允许 Windows 防火墙中的专用网络通信。'

    panel.append(header, hint, inputRow, offlineRow, listTitle, list, footer)
    backdrop.append(panel)
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) backdrop.remove()
    })
    document.body.append(backdrop)
    input.focus()
    input.select()
  }

  async function saveProjectState() {
    hideMenus()
    try {
      state.settings = await desktop.saveProject(collectProjectPayload())
      syncAppearanceStateFromSettings()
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
    const currentNodeId = state.selectedNodeId || state.snapshot?.focusedNodeId || state.snapshot?.workTreeState?.rootNodeId || ''
    elements.collaborationSubtitle.textContent = `当前项目 ${state.snapshot?.projectName || '-'} · 当前节点 ${currentNodeId || '-'}`
    elements.collaborationServerCommand.value = 'open'
    elements.collaborationHostPort.value = ''
    elements.collaborationHostListen.value = ''
    elements.collaborationMapNodeId.value = currentNodeId
    elements.collaborationMapMode.value = 'whitelist'
    elements.collaborationMapPermissions.value = 'view read summarize delegate'
    elements.collaborationInviteLabel.value = 'teammate'
    elements.collaborationInviteRole.value = 'viewer'
    elements.collaborationInviteHours.value = '24'
    elements.collaborationJoinTarget.value = ''
    setModalMessage(elements.collaborationMessage, '先启动 Host，再映射节点并签发邀请；加入他人项目则直接在下方输入 join 目标。', false)
    renderCollaborationOverview()
    elements.collaborationModal.hidden = false
  }

  function closeCollaborationModal() {
    elements.collaborationModal.hidden = true
    setModalMessage(elements.collaborationMessage, '-', false)
  }

  function renderCollaborationList(container, lines) {
    if (!container) return
    container.replaceChildren()
    if (!Array.isArray(lines) || lines.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'collaboration-note'
      empty.textContent = '暂无记录'
      container.append(empty)
      return
    }
    lines.forEach((line) => {
      const item = document.createElement('div')
      item.className = 'collaboration-server-item'
      item.textContent = line
      container.append(item)
    })
  }

  function renderCollaborationOverview() {
    if (!elements.collaborationServerSummary) return
    const server = state.server
    if (!server) {
      elements.collaborationServerSummary.textContent = '当前项目还没有本地 root-service 状态。'
      elements.collaborationServerMeta.textContent = '执行 /server open 后，会打开独立 Root Service Terminal；这里显示的是整个项目的托管状态。'
      renderCollaborationList(elements.collaborationServerClients, [])
      renderCollaborationList(elements.collaborationServerUsers, [])
      return
    }

    const rootServerLabel = [server.rootServerName || 'local-root-server', server.rootServerId || '-'].join(' / ')
    elements.collaborationServerSummary.textContent = `${server.serverId} · ${server.phase} · ${rootServerLabel}`
    elements.collaborationServerMeta.textContent = [
      `Host PID ${server.hostProcessId}`,
      `在线客户端 ${server.onlineClients?.length || 0}`,
      `历史用户 ${server.historicalUsers?.length || 0}`,
      server.lastCommand ? `最近指令 ${server.lastCommand}` : '',
    ].filter(Boolean).join(' · ')
    renderCollaborationList(
      elements.collaborationServerClients,
      (server.onlineClients || []).map((client) => {
        const role = client.accountRole ? ` / ${client.accountRole}` : ''
        return `${client.label} · ${client.clientKind} · ${client.accountLabel}${role}`
      }),
    )
    renderCollaborationList(
      elements.collaborationServerUsers,
      (server.historicalUsers || []).map((user) => {
        const role = user.accountRole ? ` / ${user.accountRole}` : ''
        return `${user.accountLabel}${role} · online ${user.onlineClientCount}`
      }),
    )
  }

  async function runCollaborationCommand(command, successMessage) {
    if (!command || state.busy) return
    try {
      await submitCommand(command)
      setModalMessage(elements.collaborationMessage, successMessage || `已发送命令: ${command}`, false)
    } catch (error) {
      setModalMessage(elements.collaborationMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  async function runCollaborationStatus() {
    await runCollaborationCommand('/lan', '已请求刷新当前协作状态。')
  }

  async function refreshCollaborationServer() {
    await runCollaborationCommand('/server status', '已请求刷新当前本地 Server 状态。')
  }

  async function ensureCollaborationServer() {
    await runCollaborationCommand('/server open', '已请求打开当前项目的独立 Root Service Terminal。')
  }

  async function submitCollaborationServerCommand() {
    const raw = String(elements.collaborationServerCommand.value || '').trim()
    if (!raw) {
      setModalMessage(elements.collaborationMessage, '请输入一条协作或 server 指令。', true)
      return
    }
    const command = raw.startsWith('/') ? raw : `/server ${raw}`
    await runCollaborationCommand(command, `已提交指令: ${command}`)
  }

  async function hostCollaborationProject() {
    const port = String(elements.collaborationHostPort.value || '').trim()
    const listenHost = String(elements.collaborationHostListen.value || '').trim()
    const parts = ['/lan', 'host']
    if (port) parts.push(port)
    if (listenHost) parts.push(listenHost)
    await runCollaborationCommand(parts.join(' '), '已提交局域网协作 Host 启动命令。')
  }

  async function mapCollaborationNode() {
    const fallbackNodeId = state.selectedNodeId || state.snapshot?.focusedNodeId || state.snapshot?.workTreeState?.rootNodeId || ''
    const nodeId = toCommandToken(elements.collaborationMapNodeId.value || fallbackNodeId)
    const mode = elements.collaborationMapMode.value === 'blacklist' ? 'blacklist' : 'whitelist'
    const permissions = String(elements.collaborationMapPermissions.value || '')
      .split(/[\s,]+/)
      .map((entry) => entry.trim())
      .filter(Boolean)
    if (!nodeId) {
      setModalMessage(elements.collaborationMessage, '映射节点需要一个有效的节点 ID。', true)
      return
    }
    if (!permissions.length) {
      setModalMessage(elements.collaborationMessage, '请至少填写一个导出权限。', true)
      return
    }
    await runCollaborationCommand(`/lan map add ${nodeId} ${mode} ${permissions.join(' ')}`, `已提交节点 ${nodeId} 的协作映射命令。`)
  }

  async function inviteCollaborationAccess() {
    const label = toCommandToken(elements.collaborationInviteLabel.value || 'teammate')
    const role = elements.collaborationInviteRole.value === 'operator' ? 'operator' : 'viewer'
    const hours = Math.max(1, Number.parseInt(String(elements.collaborationInviteHours.value || '24'), 10) || 24)
    if (!label) {
      setModalMessage(elements.collaborationMessage, '邀请标签不能为空。', true)
      return
    }
    await runCollaborationCommand(`/lan invite ${label} ${role} ${hours}`, `已提交 ${label} 的协作邀请生成命令。`)
  }

  async function submitCollaborationJoin() {
    const target = String(elements.collaborationJoinTarget.value || '').trim()
    if (!target) {
      setModalMessage(elements.collaborationMessage, '请输入对方提供的协作入口或邀请 capsule。', true)
      return
    }
    const command = target.startsWith('/join ') ? target : `/join ${target}`
    await runCollaborationCommand(command, '已提交加入协作项目命令。')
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

  function openProjectPathContextMenu(event) {
    const projectPath = state.snapshot?.projectPath || ''
    if (!projectPath) return
    openPathContextMenu(event, projectPath, state.snapshot?.projectName || '项目路径')
  }

  function openPathContextMenu(event, targetPath, label) {
    if (!targetPath) return
    event.preventDefault()
    event.stopPropagation()
    state.contextMenu = { kind: 'path', targetId: targetPath }
    showContextMenu(event.clientX, event.clientY, [
      { action: 'open-path-in-manager', label: '在任务管理器中打开', title: label ? `${label} · ${targetPath}` : targetPath },
      { action: 'copy-path', label: '复制路径', title: targetPath },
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
      { action: 'manage-node', label: '管理节点' },
      { action: 'node-authorize', label: '节点授权' },
      { action: 'user-authorize-node', label: '用户授权码' },
      { action: suspended ? 'resume-node' : 'freeze-node', label: suspended ? '恢复节点' : '冻结节点' },
      { action: 'new-node-session', label: '新建 Session' },
      { action: 'export-node-memory', label: '导出 Node' },
    ]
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
    if (context.kind === 'path' && context.targetId) {
      void handlePathContextMenuAction(action, context.targetId)
      return
    }
    if (context.kind === 'current-model') {
      void handleCurrentModelMenuAction(action, value)
    }
  }

  async function handlePathContextMenuAction(action, targetPath) {
    if (!targetPath) return
    if (action === 'copy-path') {
      await copyText(targetPath)
      showStatusMessage('路径已复制')
      return
    }
    if (action === 'open-path-in-manager') {
      if (typeof desktop.openPath !== 'function') {
        showStatusMessage('当前桌面桥没有提供路径打开能力', true)
        return
      }
      await desktop.openPath(targetPath)
      showStatusMessage('已在任务管理器中打开路径')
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
    if (action === 'new-child-node') { await openChildNodeModal(node); return }
    if (action === 'manage-node') { await openNodeEditorModal(node, 'portal'); return }
    if (action === 'node-authorize') { await openNodeEditorModal(node, 'authorization'); return }
    if (action === 'user-authorize-node') { await openAuthorizationModal(node); return }
    if (action === 'freeze-node') { await runNodeScopedCommand(node.id, '/node freeze 手动冻结'); return }
    if (action === 'resume-node') { await runNodeScopedCommand(node.id, '/node resume 手动恢复'); return }
    if (action === 'new-node-session') { await newSessionForNode(node.id); return }
    if (action === 'export-node-memory') await exportNodeMemoryForNode(node.id)
  }

  function setModalMessage(element, message, isError) {
    if (!element) return
    element.textContent = message || '-'
    element.style.color = isError ? '#bd2f2f' : ''
  }

  function fillSelectOptions(select, options, selectedValue) {
    if (!select) return
    select.replaceChildren()
    options.forEach((option) => {
      const el = document.createElement('option')
      el.value = option.value
      el.textContent = option.label
      if (option.value === selectedValue) el.selected = true
      select.append(el)
    })
  }

  function renderToggleList(container, items, selectedValues, disabled) {
    if (!container) return
    container.replaceChildren()
    const selected = new Set(selectedValues || [])
    items.forEach((item) => {
      const label = document.createElement('label')
      label.className = 'authorization-toggle'
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.value = item.value
      input.checked = selected.has(item.value)
      input.disabled = !!disabled
      const copy = document.createElement('span')
      copy.className = 'authorization-toggle-copy'
      const text = document.createElement('span')
      text.textContent = item.label
      copy.append(text)
      if (item.hint) {
        const hint = document.createElement('small')
        hint.className = 'authorization-toggle-hint'
        hint.textContent = item.hint
        if (item.path) {
          hint.classList.add('openable-path')
          hint.title = item.path
          hint.addEventListener('contextmenu', (event) => openPathContextMenu(event, item.path, item.label))
        }
        copy.append(hint)
      }
      label.append(input, copy)
      container.append(label)
    })
  }

  function selectedToggleValues(container) {
    if (!container) return []
    return [...container.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value)
  }
  function formatPortalRoleLabel(role) {
    if (role === 'parent') return 'parent'
    if (role === 'child') return 'child'
    return 'para'
  }
  function isPortalConnected(portal) {
    return String(portal?.status || '').toLowerCase() === 'active'
  }
  function formatPortalRelationLabel(portal) {
    return isPortalConnected(portal) ? formatPortalRoleLabel(portal?.localRole) : 'discon'
  }
  function formatPortalEndpoint(portal) {
    return portal?.endpoint || [portal?.ip, portal?.port].filter(Boolean).join(':') || ''
  }
  function formatProgressLabel(node) {
    const status = node.progress?.status || 'unknown'
    const percent = typeof node.progress?.percent === 'number' ? `${node.progress.percent}%` : ''
    return percent ? `${status} ${percent}` : status
  }
  function getNodePortalState(node) {
    if (!node) return null
    const portal = node.metadata?.portal
    if (portal && typeof portal === 'object') {
      if (portal.enabled === false) return null
      return portal
    }
    if (node.metadata?.kind === 'portal-node' || node.metadata?.portalLinkId) {
      return {
        enabled: true,
        localRole: node.metadata?.portalRole || 'parallel',
        linkId: node.metadata?.portalLinkId || null,
        status: null,
        mailboxSize: 100,
      }
    }
    return null
  }
  function portalElements(kind) {
    return kind === 'child'
      ? {
        enabled: elements.childPortalEnabled,
        fields: elements.childPortalFields,
        ip: elements.childPortalIp,
        port: elements.childPortalPort,
        authorizationCode: elements.childPortalAuthorizationCode,
        mailboxSize: elements.childPortalMailboxSize,
        localRole: elements.childPortalLocalRole,
      }
      : {
        enabled: elements.nodePortalEnabled,
        fields: elements.nodePortalFields,
        ip: elements.nodePortalIp,
        port: elements.nodePortalPort,
        authorizationCode: elements.nodePortalAuthorizationCode,
        mailboxSize: elements.nodePortalMailboxSize,
        localRole: elements.nodePortalLocalRole,
      }
  }
  function setPortalFieldsAvailability(kind, canEdit) {
    const refs = portalElements(kind)
    const enabled = !!refs.enabled.checked
    ;[refs.ip, refs.port, refs.authorizationCode, refs.mailboxSize, refs.localRole].forEach((field) => {
      field.disabled = state.busy || !canEdit || !enabled
    })
    refs.fields.classList.toggle('disabled', !enabled || !canEdit)
  }
  function hydratePortalFields(kind, portal, canEdit) {
    const refs = portalElements(kind)
    refs.enabled.checked = !!portal?.enabled
    refs.ip.value = portal?.ip || ''
    refs.port.value = portal?.port ? String(portal.port) : ''
    refs.authorizationCode.value = portal?.userAuthorizationCode || ''
    refs.mailboxSize.value = String(portal?.mailboxSize || 100)
    refs.localRole.value = portal?.localRole || 'parallel'
    refs.enabled.disabled = state.busy || !canEdit
    setPortalFieldsAvailability(kind, canEdit)
  }
  function collectPortalPayload(kind) {
    const refs = portalElements(kind)
    const enabled = !!refs.enabled.checked
    const port = refs.port.value ? Number.parseInt(refs.port.value, 10) : null
    const mailboxSize = refs.mailboxSize.value ? Number.parseInt(refs.mailboxSize.value, 10) : 100
    return {
      portalEnabled: enabled,
      portalIp: refs.ip.value.trim(),
      portalPort: Number.isInteger(port) ? port : null,
      portalAuthorizationCode: refs.authorizationCode.value.trim(),
      portalMailboxSize: Number.isInteger(mailboxSize) ? mailboxSize : 100,
      portalLocalRole: refs.localRole.value || 'parallel',
    }
  }

  function resolveWorkAreaLocalPath(areaOrId) {
    if (!areaOrId) return ''
    if (typeof areaOrId === 'object' && typeof areaOrId.localPath === 'string' && areaOrId.localPath) return areaOrId.localPath
    const area = typeof areaOrId === 'string'
      ? state.snapshot?.workTreeState?.areas?.[areaOrId]
      : state.snapshot?.workTreeState?.areas?.[areaOrId.id] || areaOrId
    const localFile = area?.resources?.find((resource) => resource.type === 'local-file' && typeof resource.uri === 'string')
    return localFile?.uri || ''
  }

  function buildWorkAreaItems(areas) {
    return (areas || []).map((entry) => {
      const localPath = resolveWorkAreaLocalPath(entry)
      return {
        value: entry.id,
        label: `工作区 · ${entry.name}`,
        hint: localPath || `areaId=${entry.id}`,
        path: localPath,
      }
    })
  }

  function formatWorkAreaSummary(areaId) {
    if (!areaId) return '-'
    const area = state.snapshot?.workTreeState?.areas?.[areaId]
    if (!area) return areaId
    const localPath = resolveWorkAreaLocalPath(area)
    return localPath ? `${area.name} · ${localPath}` : `${area.name} · ${area.id}`
  }

  function formatUserPermissionLabel(permission) {
    const labels = {
      view: '查看',
      pause: '冻结节点',
      resume: '恢复节点',
      'revise-goal': '修改目标',
      'update-grant': '更新工作区',
      recycle: '回收节点',
      'user-authorize': '用户授权码',
      'node-authorize': '节点代理授权',
      approve: '批准',
    }
    return labels[permission] || permission
  }

  function consumeNodeEditorResponse(response, kind, focus = 'basic') {
    if (response?.state) applyServerState(response.state)
    if (kind === 'create-child') {
      state.childNodeDialog = { nodeId: response?.status?.nodeId || null, status: response?.status || null }
    } else {
      state.nodeEditorDialog = { nodeId: response?.status?.nodeId || null, status: response?.status || null, focus }
    }
    if (response?.message) showStatusMessage(response.message)
  }

  async function openChildNodeModal(parentNode) {
    if (!parentNode) return
    try {
      const response = await desktop.nodeEditor({ action: 'describe-create-child', nodeId: parentNode.id })
      consumeNodeEditorResponse(response, 'create-child')
      const status = state.childNodeDialog.status
      if (!status) return
      elements.childNodeSubtitle.textContent = `父节点 ${status.nodeName} · 可继承工作区 ${status.availableWorkAreas.length}`
      fillSelectOptions(
        elements.childModelSelect,
        (status.availableModels || []).map((entry) => ({ value: entry.id, label: `${entry.id} · ${entry.provider}` })),
        status.modelId || '',
      )
      renderToggleList(
        elements.childWorkAreaList,
        buildWorkAreaItems(status.availableWorkAreas),
        status.selectedWorkAreaIds || [],
        state.busy || !status.canCreateChild,
      )
      elements.childNodeName.value = ''
      elements.childAgentName.value = ''
      elements.childNodeGoal.value = `处理 ${status.nodeName} 的子任务`
      hydratePortalFields('child', { enabled: false, mailboxSize: 100, localRole: 'parallel' }, status.canCreateChild)
      setModalMessage(elements.childNodeMessage, status.canCreateChild ? '创建后会切到新节点。' : '当前账号没有创建子节点的权限。', !status.canCreateChild)
      elements.submitChildNode.disabled = state.busy || !status.canCreateChild
      elements.childNodeModal.hidden = false
    } catch (error) {
      pushClientError(error)
    }
  }

  function closeChildNodeModal() {
    elements.childNodeModal.hidden = true
    state.childNodeDialog = { nodeId: null, status: null }
    elements.childNodeName.value = ''
    elements.childAgentName.value = ''
    elements.childNodeGoal.value = ''
    elements.childModelSelect.replaceChildren()
    elements.childWorkAreaList.replaceChildren()
    hydratePortalFields('child', { enabled: false, mailboxSize: 100, localRole: 'parallel' }, true)
    setModalMessage(elements.childNodeMessage, '-')
  }

  async function submitChildNode() {
    const status = state.childNodeDialog.status
    if (!status || state.busy) return
    const selectedAreaIds = selectedToggleValues(elements.childWorkAreaList)
    if (!selectedAreaIds.length) {
      setModalMessage(elements.childNodeMessage, '请至少选择一个工作区。', true)
      return
    }
    try {
      const response = await desktop.nodeEditor({
        action: 'create-child',
        nodeId: status.nodeId,
        name: elements.childNodeName.value,
        goal: elements.childNodeGoal.value,
        agentName: elements.childAgentName.value,
        modelId: elements.childModelSelect.value,
        workAreaIds: selectedAreaIds,
        ...(elements.childPortalEnabled.checked ? collectPortalPayload('child') : { portalEnabled: false }),
      })
      consumeNodeEditorResponse(response, 'create-child')
      renderAll()
      closeChildNodeModal()
    } catch (error) {
      setModalMessage(elements.childNodeMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  async function openNodeEditorModal(node, focus = 'basic') {
    if (!node) return
    try {
      const response = await desktop.nodeEditor({ action: 'describe-node', nodeId: node.id })
      consumeNodeEditorResponse(response, 'modify', focus)
      hydrateNodeEditorFields(state.nodeEditorDialog.status)
      resetNodePortalHandshakeFields(state.nodeEditorDialog.status)
      renderNodeEditorModal()
      elements.nodeEditorModal.hidden = false
    } catch (error) {
      pushClientError(error)
    }
  }

  function hydrateNodeEditorFields(status) {
    if (!status) return
    fillSelectOptions(
      elements.nodeEditorModelSelect,
      (status.availableModels || []).map((entry) => ({ value: entry.id, label: `${entry.id} · ${entry.provider}` })),
      status.modelId || '',
    )
    elements.nodeEditorGoal.value = status.goal || ''
    renderToggleList(
      elements.nodeEditorWorkAreas,
      buildWorkAreaItems(status.availableWorkAreas),
      status.selectedWorkAreaIds || [],
      state.busy || !status.canAuthorizeNode,
    )
    renderToggleList(
      elements.nodeEditorCapabilities,
      (status.availableCapabilities || []).map((entry) => ({ value: entry, label: `能力 · ${entry}` })),
      status.selectedCapabilities || [],
      state.busy || !status.canAuthorizeNode,
    )
    elements.nodeAllowBash.checked = !!status.agentPermissions?.allowBash
    elements.nodeAllowFileWrite.checked = !!status.agentPermissions?.allowFileWrite
    elements.nodeAllowWebFetch.checked = !!status.agentPermissions?.allowWebFetch
    elements.nodeCanCreateChild.checked = !!status.agentPermissions?.canCreateChild
    elements.nodeApprovalPolicy.value = status.agentPermissions?.approvalPolicy || 'inherit'
    hydratePortalFields('node', status.portal || { enabled: false, mailboxSize: 100, localRole: 'parallel' }, status.canAuthorizeNode)
  }

  function resetNodePortalHandshakeFields(status) {
    elements.nodePortalLinkId.value = status?.portal?.linkId || ''
    elements.nodePortalPeerLinkId.value = ''
    elements.nodePortalHandshakeMinutes.value = '10'
    elements.nodePortalHandshakeChallenge.value = status?.portal?.handshake?.challenge || ''
    elements.nodePortalSharedSecret.value = ''
    elements.nodePortalHandshakeResponse.value = ''
    renderNodePortalHandshakePanel(status)
  }

  function renderNodeEditorModal() {
    const status = state.nodeEditorDialog.status
    if (!status) return
    const focusTitle = state.nodeEditorDialog.focus === 'authorization' ? '节点授权' : state.nodeEditorDialog.focus === 'portal' ? '管理节点' : '基本配置'
    elements.nodeEditorTitle.textContent = `${focusTitle} · ${status.nodeName}`
    elements.nodeEditorSubtitle.textContent = `父节点 ${status.parentNodeName || 'root'} · 用户权限根 ${state.snapshot?.permissionNodeLabel || '未授权'}`
    elements.nodeEditorGoal.disabled = state.busy || !status.canEditGoal
    elements.nodeEditorModelSelect.disabled = state.busy || !status.canEditModel
    elements.nodeAllowBash.disabled = state.busy || !status.canAuthorizeNode
    elements.nodeAllowFileWrite.disabled = state.busy || !status.canAuthorizeNode
    elements.nodeAllowWebFetch.disabled = state.busy || !status.canAuthorizeNode
    elements.nodeCanCreateChild.disabled = state.busy || !status.canAuthorizeNode
    elements.nodeApprovalPolicy.disabled = state.busy || !status.canAuthorizeNode
    elements.nodeAddWorkArea.disabled = state.busy || !status.canAddWorkArea
    elements.nodePortalEnabled.disabled = state.busy || !status.canAuthorizeNode
    setPortalFieldsAvailability('node', status.canAuthorizeNode)
    elements.nodePortalStatus.textContent = status.portal?.enabled
      ? `Portal ${formatPortalRelationLabel(status.portal)} · ${status.portal.status || 'pending-handshake'} · ${status.portal.linkId || 'no-link'}`
      : '未启用 Portal'
    renderNodePortalHandshakePanel(status)
    elements.submitNodeEditor.disabled = state.busy || (!status.canEditGoal && !status.canEditModel && !status.canAuthorizeNode)
    setModalMessage(
      elements.nodeEditorMessage,
      status.canAuthorizeNode ? '可以在同一窗口同时修改目标、模型、节点授权，并把本地目录加入工作区列表。Portal 握手也可以直接在下方完成。' : '当前账号只能修改其被授权的字段。',
      false,
    )
  }

  function renderNodePortalHandshakePanel(status) {
    if (!status) return
    const portal = status.portal || {}
    const handshake = portal.handshake || null
    const localLinkId = portal.linkId || ''
    const challenge = elements.nodePortalHandshakeChallenge.value.trim()
    const peerLinkId = elements.nodePortalPeerLinkId.value.trim()
    const sharedSecret = elements.nodePortalSharedSecret.value.trim()
    const response = elements.nodePortalHandshakeResponse.value.trim()
    const canStartOrVerify = Boolean(status.canAuthorizeNode && portal.enabled && localLinkId)

    elements.nodePortalLinkId.value = localLinkId
    elements.nodePortalHandshakeMinutes.disabled = state.busy || !canStartOrVerify
    elements.startNodePortalHandshake.disabled = state.busy || !canStartOrVerify
    elements.generateNodePortalResponse.disabled = state.busy || !peerLinkId || !challenge || !sharedSecret
    elements.verifyNodePortalHandshake.disabled = state.busy || !canStartOrVerify || !response || !sharedSecret

    if (!portal.enabled) {
      elements.nodePortalHandshakeStatus.textContent = '启用并保存 Portal 后，可在这里启动本端握手或替对端生成 response。'
      return
    }
    if (!localLinkId) {
      elements.nodePortalHandshakeStatus.textContent = '当前 Portal 还没有 Link ID，请先保存 Portal 配置。'
      return
    }
    if (handshake) {
      elements.nodePortalHandshakeStatus.textContent = `本端 ${localLinkId} · ${handshake.status}${handshake.expiresAt ? ` · 到期 ${handshake.expiresAt}` : ''}${handshake.rejectedReason ? ` · ${handshake.rejectedReason}` : ''}`
      return
    }
    elements.nodePortalHandshakeStatus.textContent = `本端 ${localLinkId} · 可启动握手；若你拿到对端的 linkId + challenge，也可直接在这里生成 response。`
  }

  function closeNodeEditorModal() {
    elements.nodeEditorModal.hidden = true
    state.nodeEditorDialog = { nodeId: null, status: null, focus: 'basic' }
    elements.nodeEditorGoal.value = ''
    elements.nodeEditorModelSelect.replaceChildren()
    elements.nodeEditorWorkAreas.replaceChildren()
    elements.nodeEditorCapabilities.replaceChildren()
    elements.nodeAllowBash.checked = false
    elements.nodeAllowFileWrite.checked = false
    elements.nodeAllowWebFetch.checked = false
    elements.nodeCanCreateChild.checked = false
    elements.nodeApprovalPolicy.value = 'inherit'
    elements.nodeAddWorkArea.disabled = false
    hydratePortalFields('node', { enabled: false, mailboxSize: 100, localRole: 'parallel' }, true)
    elements.nodePortalStatus.textContent = '未启用 Portal'
    elements.nodePortalLinkId.value = ''
    elements.nodePortalPeerLinkId.value = ''
    elements.nodePortalHandshakeMinutes.value = '10'
    elements.nodePortalHandshakeChallenge.value = ''
    elements.nodePortalSharedSecret.value = ''
    elements.nodePortalHandshakeResponse.value = ''
    elements.nodePortalHandshakeStatus.textContent = '保存 Portal 配置后，可在这里启动、生成和校验握手。'
    setModalMessage(elements.nodeEditorMessage, '-')
  }

  async function addLocalWorkAreaToNode() {
    const status = state.nodeEditorDialog.status
    if (!status || state.busy) return
    try {
      const picked = await desktop.pickDirectory()
      if (picked?.canceled || !picked?.filePath) return
      const response = await desktop.nodeEditor({
        action: 'add-work-area',
        nodeId: status.nodeId,
        workAreaPath: picked.filePath,
      })
      consumeNodeEditorResponse(response, 'modify', state.nodeEditorDialog.focus)
      hydrateNodeEditorFields(state.nodeEditorDialog.status)
      renderNodeEditorModal()
      renderAll()
    } catch (error) {
      setModalMessage(elements.nodeEditorMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  async function submitNodeEditor() {
    const status = state.nodeEditorDialog.status
    if (!status || state.busy) return
    try {
      const response = await desktop.nodeEditor({
        action: 'apply-node',
        nodeId: status.nodeId,
        goal: elements.nodeEditorGoal.value,
        modelId: elements.nodeEditorModelSelect.value,
        workAreaIds: selectedToggleValues(elements.nodeEditorWorkAreas),
        capabilities: selectedToggleValues(elements.nodeEditorCapabilities),
        allowBash: elements.nodeAllowBash.checked,
        allowFileWrite: elements.nodeAllowFileWrite.checked,
        allowWebFetch: elements.nodeAllowWebFetch.checked,
        canCreateChild: elements.nodeCanCreateChild.checked,
        approvalPolicy: elements.nodeApprovalPolicy.value,
        ...(status.canAuthorizeNode ? collectPortalPayload('node') : {}),
      })
      consumeNodeEditorResponse(response, 'modify', state.nodeEditorDialog.focus)
      hydrateNodeEditorFields(state.nodeEditorDialog.status)
      renderNodeEditorModal()
      renderAll()
    } catch (error) {
      setModalMessage(elements.nodeEditorMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  async function startNodePortalHandshake() {
    const status = state.nodeEditorDialog.status
    if (!status || state.busy) return
    try {
      const minutes = elements.nodePortalHandshakeMinutes.value
        ? Number.parseInt(elements.nodePortalHandshakeMinutes.value, 10)
        : 10
      const response = await desktop.nodeEditor({
        action: 'portal-handshake-start',
        nodeId: status.nodeId,
        portalHandshakeMinutes: minutes,
      })
      consumeNodeEditorResponse(response, 'modify', state.nodeEditorDialog.focus)
      hydrateNodeEditorFields(state.nodeEditorDialog.status)
      if (response?.portalHandshake?.challenge) elements.nodePortalHandshakeChallenge.value = response.portalHandshake.challenge
      renderNodeEditorModal()
      renderAll()
    } catch (error) {
      setModalMessage(elements.nodeEditorMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  async function generateNodePortalResponse() {
    const status = state.nodeEditorDialog.status
    if (!status || state.busy) return
    try {
      const response = await desktop.nodeEditor({
        action: 'portal-handshake-response',
        nodeId: status.nodeId,
        portalHandshakeLinkId: elements.nodePortalPeerLinkId.value,
        portalHandshakeChallenge: elements.nodePortalHandshakeChallenge.value,
        portalSharedSecret: elements.nodePortalSharedSecret.value,
      })
      consumeNodeEditorResponse(response, 'modify', state.nodeEditorDialog.focus)
      if (response?.portalHandshake?.response) elements.nodePortalHandshakeResponse.value = response.portalHandshake.response
      renderNodeEditorModal()
    } catch (error) {
      setModalMessage(elements.nodeEditorMessage, error instanceof Error ? error.message : String(error), true)
    }
  }

  async function verifyNodePortalHandshake() {
    const status = state.nodeEditorDialog.status
    if (!status || state.busy) return
    try {
      const response = await desktop.nodeEditor({
        action: 'portal-handshake-verify',
        nodeId: status.nodeId,
        portalHandshakeResponse: elements.nodePortalHandshakeResponse.value,
        portalSharedSecret: elements.nodePortalSharedSecret.value,
      })
      consumeNodeEditorResponse(response, 'modify', state.nodeEditorDialog.focus)
      hydrateNodeEditorFields(state.nodeEditorDialog.status)
      renderNodeEditorModal()
      renderAll()
    } catch (error) {
      setModalMessage(elements.nodeEditorMessage, error instanceof Error ? error.message : String(error), true)
    }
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
    const normalizedModel = normalizeModelCompareText(modelId)
    const normalizedDescription = normalizeModelCompareText(description)
    const hasDuplicateName = normalizedDescription.includes(normalizedModel)
    return {
      action: 'switch-current-model',
      value: modelId,
      label: description && !hasDuplicateName ? `${modelId} · ${description}` : modelId,
      title: buildModelHoverTitle(modelId, description),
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

  async function refreshSettingsState(showErrors) {
    if (typeof desktop.settings !== 'function') return
    try {
      state.settings = await desktop.settings()
      syncAppearanceStateFromSettings()
    } catch (error) {
      if (!showErrors) return
      const message = error instanceof Error ? error.message : String(error)
      showSettingsMessage(message, true)
      pushClientError(error)
    }
  }

  async function openSettings(tab) {
    hideMenus()
    elements.settingsModal.hidden = false
    setSettingsTab(tab || 'providers')
    await refreshSettingsState(false)
    renderSettings()
  }
  function closeSettings() { elements.settingsModal.hidden = true }

  async function openAuthorizationModal(node) {
    if (!node) return
    try {
      const response = await desktop.nodeAuthorization({ action: 'describe', nodeId: node.id })
      consumeAuthorizationResponse(response)
      elements.authorizationModal.hidden = false
      renderAuthorizationModal()
    } catch (error) {
      pushClientError(error)
    }
  }

  function closeAuthorizationModal() {
    elements.authorizationModal.hidden = true
    state.authorizationDialog = { nodeId: null, status: null, generatedCode: '' }
    elements.authorizationCodeInput.value = ''
    elements.generatedAuthorizationCode.value = ''
    elements.authorizationInterventionList.replaceChildren()
  }

  function consumeAuthorizationResponse(response) {
    if (response?.state) applyServerState(response.state)
    state.authorizationDialog.nodeId = response?.status?.nodeId || null
    state.authorizationDialog.status = response?.status || null
    state.authorizationDialog.generatedCode = response?.generatedCode || ''
    elements.generatedAuthorizationCode.value = state.authorizationDialog.generatedCode
    if (response?.message) showStatusMessage(response.message)
  }

  function renderAuthorizationModal() {
    const status = state.authorizationDialog.status
    if (!status) return
    elements.authorizationNodeTitle.textContent = `用户授权码 · ${status.nodeName || status.nodeId}`
    elements.authorizationSubtitle.textContent = `当前账号 ${status.accountLabel} · 用户权限根 ${status.permissionNodeLabel || '未授权'}`
    elements.authorizationVersionLabel.textContent = `Code version v${status.codeVersion}`
    renderAuthorizationSummary(status)
    renderAuthorizationInterventions(status)
    elements.generatedAuthorizationCode.value = state.authorizationDialog.generatedCode || ''
    elements.applyAuthorizationCode.disabled = state.busy || !status.canApplyCode
    elements.authorizationCodeInput.disabled = state.busy || !status.canApplyCode
    elements.generateAuthorizationCode.disabled = state.busy || !status.canGenerateCode
    elements.refreshAuthorizationCodes.disabled = state.busy || !status.canRefreshCodes
    if (!status.canApplyCode) {
      elements.authorizationCodeInput.placeholder = '当前账号已是 root 全权，授权码不会改变其权限'
    }
  }

  function renderAuthorizationSummary(status) {
    elements.authorizationSummary.replaceChildren()
    const rows = [
      ['节点', `${status.nodeName} · ${status.nodeId}`],
      ['当前账号', `${status.accountLabel} (${status.accountId})`],
      ['用户状态', status.accountAuthorized ? '已授权' : `未授权${status.accountAuthorizationReason ? ` · ${status.accountAuthorizationReason}` : ''}`],
      ['权限根', status.permissionNodeLabel || '未授权'],
      ['模型修改', status.canSelectModel ? '是' : '否'],
      ['用户发码', status.canGenerateCode ? '允许' : '不允许'],
      ['节点代理授权', (status.availableInterventions || []).includes('node-authorize') ? '允许' : '不允许'],
      ['刷新', status.canRefreshCodes ? '仅 root 可执行，当前允许' : '仅 root 可执行，当前不允许'],
    ]
    rows.forEach(([label, value]) => {
      const row = document.createElement('div')
      row.className = 'account-summary-row'
      const key = document.createElement('span')
      key.className = 'account-summary-key'
      key.textContent = label
      const body = document.createElement('span')
      body.className = 'account-summary-value'
      body.textContent = value
      row.append(key, body)
      elements.authorizationSummary.append(row)
    })
  }

  function renderAuthorizationInterventions(status) {
    elements.authorizationInterventionList.replaceChildren()
    ;(status.availableInterventions || []).forEach((capability) => {
      const label = document.createElement('label')
      label.className = 'authorization-toggle'
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.value = capability
      input.checked = capability === 'view'
      input.disabled = state.busy || !status.canGenerateCode
      const text = document.createElement('span')
      text.textContent = formatUserPermissionLabel(capability)
      label.append(input, text)
      elements.authorizationInterventionList.append(label)
    })
  }

  function getSelectedAuthorizationInterventions() {
    return [...elements.authorizationInterventionList.querySelectorAll('input[type="checkbox"]:checked')]
      .map((input) => input.value)
  }

  async function applyAuthorizationCode() {
    const status = state.authorizationDialog.status
    if (!status || state.busy) return
    try {
      const response = await desktop.nodeAuthorization({
        action: 'apply-code',
        nodeId: status.nodeId,
        code: elements.authorizationCodeInput.value,
      })
      consumeAuthorizationResponse(response)
      renderAll()
      renderAuthorizationModal()
    } catch (error) {
      showStatusMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function generateAuthorizationCode() {
    const status = state.authorizationDialog.status
    if (!status || state.busy) return
    try {
      const response = await desktop.nodeAuthorization({
        action: 'generate-code',
        nodeId: status.nodeId,
        allowedInterventions: getSelectedAuthorizationInterventions(),
      })
      consumeAuthorizationResponse(response)
      renderAuthorizationModal()
    } catch (error) {
      showStatusMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function refreshAuthorizationCodes() {
    const status = state.authorizationDialog.status
    if (!status || state.busy) return
    const confirmed = window.confirm('刷新后，之前发出的旧授权码会立即失效。是否继续？')
    if (!confirmed) return
    try {
      const response = await desktop.nodeAuthorization({
        action: 'refresh-codes',
        nodeId: status.nodeId,
      })
      consumeAuthorizationResponse(response)
      renderAuthorizationModal()
      renderAll()
    } catch (error) {
      showStatusMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  function setSettingsTab(tab) {
    document.querySelectorAll('[data-settings-tab]').forEach((button) => button.classList.toggle('active', button.dataset.settingsTab === tab))
    document.querySelectorAll('[data-settings-pane]').forEach((pane) => pane.classList.toggle('active', pane.dataset.settingsPane === tab))
  }

  function renderSettings() {
    if (!state.settings) return
    if (document.activeElement !== elements.providersEditor) elements.providersEditor.value = state.settings.providersText || ''
    if (document.activeElement !== elements.modelsEditor) elements.modelsEditor.value = state.settings.modelsText || ''
    renderPresetInventory('providers')
    renderPresetInventory('models')
    syncAppearanceInputs()
    if (document.activeElement !== elements.appearanceEditor) elements.appearanceEditor.value = state.settings.appearanceText || serializeAppearance(state.appearance)
    renderAccountSettings()
  }

  function getPresetEntries(kind) {
    if (!state.settings) return []
    return kind === 'providers'
      ? state.settings.providerProfiles || []
      : state.settings.modelProfiles || []
  }

  function presetControls(kind) {
    return kind === 'providers'
      ? {
          select: elements.providersPresetSelect,
          meta: elements.providersPresetMeta,
          viewer: elements.providersPresetViewer,
          apply: elements.applyProvidersPreset,
        }
      : {
          select: elements.modelsPresetSelect,
          meta: elements.modelsPresetMeta,
          viewer: elements.modelsPresetViewer,
          apply: elements.applyModelsPreset,
        }
  }

  function ensurePresetSelection(kind) {
    const entries = getPresetEntries(kind)
    const current = state.settingsPresetSelection[kind]
    if (entries.some((entry) => entry.name === current)) return current
    const fallback = entries[0]?.name || ''
    state.settingsPresetSelection[kind] = fallback
    return fallback
  }

  function renderPresetInventory(kind) {
    const entries = getPresetEntries(kind)
    const controls = presetControls(kind)
    const selectedName = ensurePresetSelection(kind)
    renderPresetDraft(kind)
    fillSelectOptions(
      controls.select,
      entries.length
        ? entries.map((entry) => ({ value: entry.name, label: entry.name }))
        : [{ value: '', label: '库存为空，请先保存当前配置' }],
      selectedName,
    )
    const selected = entries.find((entry) => entry.name === selectedName) || null
    if (controls.select) controls.select.disabled = state.busy || entries.length === 0
    if (controls.apply) controls.apply.disabled = state.busy || !selected
    if (controls.viewer) controls.viewer.value = selected?.jsonText || '{}\n'
    if (controls.meta) controls.meta.textContent = formatPresetMeta(selected)
  }

  function presetDraftControls(kind) {
    return kind === 'providers'
      ? {
          name: elements.providersPresetName,
          description: elements.providersPresetDescription,
        }
      : {
          name: elements.modelsPresetName,
          description: elements.modelsPresetDescription,
        }
  }

  function ensurePresetDraft(kind) {
    const draft = state.settingsPresetDraft[kind]
    if (!draft.name) draft.name = defaultPresetName(kind)
    if (!draft.description) draft.description = ''
    return draft
  }

  function renderPresetDraft(kind) {
    const draft = ensurePresetDraft(kind)
    const controls = presetDraftControls(kind)
    if (controls.name && document.activeElement !== controls.name) controls.name.value = draft.name
    if (controls.description && document.activeElement !== controls.description) controls.description.value = draft.description
  }

  function formatPresetMeta(entry) {
    if (!entry) return '当前库存为空。先保存当前项目配置到库存，再从这里查看和回放 JSON。'
    const lines = [entry.summary, `更新时间: ${formatTime(entry.updatedAt)}`]
    if (entry.lastSelectedAt) lines.push(`最近应用: ${formatTime(entry.lastSelectedAt)}`)
    if (entry.description) lines.push(entry.description)
    return lines.join('\n')
  }

  function handlePresetSelectionChange(kind) {
    const controls = presetControls(kind)
    state.settingsPresetSelection[kind] = controls.select?.value || ''
    renderPresetInventory(kind)
  }

  function handlePresetDraftInput(kind) {
    const controls = presetDraftControls(kind)
    state.settingsPresetDraft[kind] = {
      name: controls.name?.value || '',
      description: controls.description?.value || '',
    }
  }

  async function saveCurrentPreset(kind) {
    const controls = presetDraftControls(kind)
    const presetName = (controls.name?.value || ensurePresetDraft(kind).name || '').trim()
    if (!presetName) {
      showSettingsMessage('预设名不能为空', true)
      controls.name?.focus()
      return
    }
    const description = (controls.description?.value || ensurePresetDraft(kind).description || '').trim()
    const saved = await runPresetAction(kind, 'save-current', presetName, description || undefined)
    if (!saved) return
    state.settingsPresetSelection[kind] = presetName
    state.settingsPresetDraft[kind] = { name: presetName, description }
    renderSettings()
  }

  async function applyPresetSelection(kind) {
    const presetName = ensurePresetSelection(kind)
    if (!presetName) {
      showSettingsMessage('当前没有可应用的库存预设', true)
      return
    }
    await runPresetAction(kind, 'apply', presetName)
  }

  async function runPresetAction(kind, action, presetName, description) {
    try {
      const payload = await desktop.presetAction({ kind, action, presetName, description })
      applyServerState(payload)
      state.settingsPresetSelection[kind] = presetName
      renderSettings()
      renderAll()
      showSettingsMessage(payload.message || (action === 'apply' ? '预设已应用' : '预设已保存'))
      return true
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
      return false
    }
  }

  function defaultPresetName(kind) {
    const projectName = state.snapshot?.projectName || 'project'
    return `${projectName}-${kind}`
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
  }

  async function saveConfig(kind, options) {
    const editor = kind === 'providers'
      ? elements.providersEditor
      : kind === 'models'
        ? elements.modelsEditor
        : kind === 'appearance'
          ? elements.appearanceEditor
          : null
    const text = kind === 'project-theme'
      ? serializeProjectTheme(state.projectTheme)
      : editor?.value || ''
    const quietSuccess = Boolean(options?.quietSuccess)
    const preserveProjectTheme = kind === 'appearance' && options?.preserveProjectTheme !== false
    const projectThemeSnapshot = preserveProjectTheme ? normalizeProjectTheme(state.projectTheme) : null
    try {
      state.settings = await desktop.saveConfig(kind, text)
      if (kind === 'appearance') {
        if (projectThemeSnapshot && state.settings) {
          state.settings = {
            ...state.settings,
            projectThemeText: serializeProjectTheme(projectThemeSnapshot),
          }
        }
        syncAppearanceStateFromSettings()
      } else if (kind === 'project-theme') {
        syncAppearanceStateFromSettings()
      }
      if (!quietSuccess) showSettingsMessage(`${kind}.json saved`)
      if (kind === 'providers' || kind === 'models') {
        const payload = await desktop.state()
        applyServerState(payload)
        if (payload.runtimeError) showSettingsMessage(`Runtime startup failed: ${payload.runtimeError}`, true)
      }
      renderSettings()
      renderAll()
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function saveAppearanceSettings() {
    try {
      await saveConfig('appearance', { quietSuccess: true, preserveProjectTheme: true })
      await saveConfig('project-theme', { quietSuccess: true })
      await saveCurrentAccountTheme({ quietSuccess: true })
      showSettingsMessage('appearance saved')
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
          ['全局目录', accountState?.globalDir || '-'],
          ['账号文件', accountState?.dataFile || '-'],
          ['说明', '上方 Add/Login 只负责生成本地会话；下方 Saved accounts 有有效会话后可直接 Switch。'],
        ]
      : [
          ['使用中', '未选择账号'],
          ['全局目录', accountState?.globalDir || '-'],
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
    if (!Array.isArray(accountState?.accounts) || accountState.accounts.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'account-row'
      const message = document.createElement('div')
      message.className = 'account-row-meta'
      message.textContent = '当前没有已保存账号；账号数据文件仍保存在全局目录。'
      empty.append(message)
      elements.accountList.append(empty)
    }
    ;(accountState?.accounts || []).forEach((account) => {
      const row = document.createElement('div')
      row.className = `account-row${account.isPreferred ? ' active' : ''}`
      const copy = document.createElement('div')
      const title = document.createElement('div')
      title.className = 'account-row-title'
      const themeDot = document.createElement('span')
      themeDot.className = 'account-theme-dot'
      themeDot.style.background = resolveCurrentAccountThemeColor(account.user)
      const titleText = document.createElement('span')
      titleText.className = 'account-row-title-text'
      titleText.textContent = account.user.displayName
      title.append(themeDot, titleText)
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

  function consumeAuthResponse(payload) {
    if (!payload) return
    applyServerState(payload)
    if (payload.settings) {
      state.settings = payload.settings
      syncAppearanceStateFromSettings()
    }
    renderAll()
    renderSettings()
  }

  async function loginAccount(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = formData(form)
    try {
      const payload = await desktop.auth({ action: 'login', email: data.email, password: data.password })
      consumeAuthResponse(payload)
      if (form?.reset) form.reset()
      showSettingsMessage('Logged in')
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
      const payload = await desktop.auth({ action: 'register', displayName: data.displayName, email: data.email, password: data.password })
      consumeAuthResponse(payload)
      if (form?.reset) form.reset()
      showSettingsMessage('Account added')
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function logoutAccount() {
    try {
      const payload = await desktop.auth({ action: 'logout' })
      consumeAuthResponse(payload)
      showSettingsMessage('Logged out')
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
      const payload = await desktop.auth({ action: 'logout-account', userId: account.user.id })
      consumeAuthResponse(payload)
      showSettingsMessage('Account logged out')
    } catch (error) {
      showSettingsMessage(error instanceof Error ? error.message : String(error), true)
    }
  }

  async function switchAccount(userId) {
    try {
      const payload = await desktop.auth({ action: 'switch', userId })
      consumeAuthResponse(payload)
      showSettingsMessage('Account switched')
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
    hideHoverTooltipNow()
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
    applyAppearance(resolveEffectiveAppearance())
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
    state.projectTheme = normalizeProjectTheme({
      enabled: !!elements.projectThemeEnabled?.checked,
      accent: elements.projectThemeAccent?.value || DEFAULT_PROJECT_THEME.accent,
    })
    if (elements.projectThemeAccent) elements.projectThemeAccent.disabled = !state.projectTheme.enabled
    applyAppearance(resolveEffectiveAppearance())
    syncAppearanceEditor()
    queueAppearanceSave()
  }

  function updateAccountThemeFromInput() {
    state.accountThemeUserId = state.settings?.account?.current?.id || null
    state.accountThemeColor = isValidHexColor(elements.accountThemeColor?.value) ? elements.accountThemeColor.value : DEFAULT_ACCOUNT_THEME
    renderAccountCard()
    renderSettings()
    queueAppearanceSave()
  }

  function syncAppearanceInputs() {
    elements.themeMode.value = state.appearance.theme
    elements.accentColor.value = state.appearance.accent
    if (elements.projectThemeEnabled) elements.projectThemeEnabled.checked = !!state.projectTheme.enabled
    if (elements.projectThemeAccent) {
      elements.projectThemeAccent.value = state.projectTheme.accent
      elements.projectThemeAccent.disabled = !state.projectTheme.enabled
    }
    if (elements.accountThemeColor) {
      elements.accountThemeColor.value = state.accountThemeColor
      elements.accountThemeColor.disabled = !state.settings?.account?.current
    }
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

  function hydrateProjectTheme(text) {
    try {
      return normalizeProjectTheme(JSON.parse(text || '{}'))
    } catch {
      return { ...DEFAULT_PROJECT_THEME }
    }
  }

  function normalizeProjectTheme(value) {
    return {
      enabled: value?.enabled === true,
      accent: isValidHexColor(value?.accent) ? value.accent : DEFAULT_PROJECT_THEME.accent,
    }
  }

  function resolveEffectiveAppearance() {
    const appearance = normalizeAppearance(state.appearance)
    const projectTheme = normalizeProjectTheme(state.projectTheme)
    return projectTheme.enabled
      ? { ...appearance, accent: projectTheme.accent }
      : appearance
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

  function serializeProjectTheme(projectTheme) {
    return `${JSON.stringify(normalizeProjectTheme(projectTheme), null, 2)}\n`
  }

  function syncAppearanceEditor() {
    if (document.activeElement === elements.appearanceEditor) return
    elements.appearanceEditor.value = serializeAppearance(state.appearance)
  }

  function queueAppearanceSave() {
    window.clearTimeout(appearanceSaveTimer)
    appearanceSaveTimer = window.setTimeout(() => {
      elements.appearanceEditor.value = serializeAppearance(state.appearance)
      void (async () => {
        await saveConfig('appearance', { quietSuccess: true, preserveProjectTheme: true })
        await saveConfig('project-theme', { quietSuccess: true })
        await saveCurrentAccountTheme({ quietSuccess: true })
      })()
    }, 220)
  }

  async function saveCurrentAccountTheme(options) {
    const current = state.settings?.account?.current
    if (!current) return false
    const nextTheme = isValidHexColor(state.accountThemeColor) ? state.accountThemeColor : DEFAULT_ACCOUNT_THEME
    if (nextTheme === current.themeColor) return false
    const payload = await desktop.auth({ action: 'set-theme', themeColor: nextTheme })
    consumeAuthResponse(payload)
    if (!options?.quietSuccess) showSettingsMessage('account theme saved')
    return true
  }

  function collectProjectPayload() {
    return {
      providersText: elements.providersEditor.value || state.settings?.providersText || '{}\n',
      modelsText: elements.modelsEditor.value || state.settings?.modelsText || '{}\n',
      appearanceText: elements.appearanceEditor.value || serializeAppearance(state.appearance),
      projectThemeText: serializeProjectTheme(state.projectTheme),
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

  function agentLabel(node) {
    return node?.metadata?.agentName || node?.metadata?.agentId || node?.areaAgentId || node?.id || ''
  }
  function agentModelLabel(node) {
    return node?.metadata?.agentModelId || node?.metadata?.agentModelName || ''
  }
  function getCurrentAccountAccess(node) { return node?.metadata?.currentAccountAccess || null }
  function formatPermissionList(items) { return Array.isArray(items) && items.length ? items.join(', ') : '-' }
  function normalizeModelCompareText(value) {
    return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '')
  }
  function buildModelHoverTitle(modelId, description) {
    const normalizedModel = normalizeModelCompareText(modelId)
    const normalizedDescription = normalizeModelCompareText(description)
    if (!description || !modelId) return modelId || description || 'model'
    return normalizedDescription && normalizedDescription !== normalizedModel && !normalizedDescription.includes(normalizedModel)
      ? `${modelId} -> ${description}`
      : modelId
  }
  function bindNodePermissionTooltip(target, node) {
    target.removeAttribute('title')
    target.addEventListener('mouseenter', (event) => showHoverTooltip(buildNodePermissionTooltip(node), event))
    target.addEventListener('mousemove', moveHoverTooltip)
    target.addEventListener('mouseleave', hideHoverTooltip)
    target.addEventListener('click', hideHoverTooltipNow)
    target.addEventListener('contextmenu', hideHoverTooltipNow)
  }
  function showHoverTooltip(text, event) {
    if (!elements.hoverTooltip || !text) return
    if (hoverTooltipHideTimer) {
      window.clearTimeout(hoverTooltipHideTimer)
      hoverTooltipHideTimer = 0
    }
    state.hoverTooltip.visible = true
    state.hoverTooltip.text = text
    state.hoverTooltip.x = event?.clientX ?? state.hoverTooltip.x
    state.hoverTooltip.y = event?.clientY ?? state.hoverTooltip.y
    renderHoverTooltip(text)
    elements.hoverTooltip.hidden = false
    positionHoverTooltip(state.hoverTooltip.x, state.hoverTooltip.y)
  }
  function moveHoverTooltip(event) {
    if (!state.hoverTooltip.visible) return
    if (hoverTooltipHideTimer) {
      window.clearTimeout(hoverTooltipHideTimer)
      hoverTooltipHideTimer = 0
    }
    state.hoverTooltip.x = event.clientX
    state.hoverTooltip.y = event.clientY
    positionHoverTooltip(event.clientX, event.clientY)
  }
  function hideHoverTooltip() {
    if (hoverTooltipHideTimer) window.clearTimeout(hoverTooltipHideTimer)
    hoverTooltipHideTimer = window.setTimeout(() => {
      state.hoverTooltip.visible = false
      if (elements.hoverTooltip) elements.hoverTooltip.hidden = true
      hoverTooltipHideTimer = 0
    }, 120)
  }
  function hideHoverTooltipNow() {
    if (hoverTooltipHideTimer) {
      window.clearTimeout(hoverTooltipHideTimer)
      hoverTooltipHideTimer = 0
    }
    state.hoverTooltip.visible = false
    if (elements.hoverTooltip) elements.hoverTooltip.hidden = true
  }
  function renderHoverTooltip(text) {
    const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
    const [title, ...rows] = lines
    elements.hoverTooltip.replaceChildren()
    if (title) {
      const header = document.createElement('div')
      header.className = 'hover-tooltip-title'
      header.textContent = title
      elements.hoverTooltip.append(header)
    }
    rows.forEach((line) => {
      const row = document.createElement('div')
      row.className = 'hover-tooltip-row'
      const separatorIndex = line.indexOf(':')
      if (separatorIndex > 0) {
        const label = document.createElement('span')
        label.className = 'hover-tooltip-label'
        label.textContent = line.slice(0, separatorIndex + 1)
        const value = document.createElement('span')
        value.textContent = line.slice(separatorIndex + 1).trim()
        row.append(label, value)
      } else {
        const value = document.createElement('span')
        value.style.gridColumn = '1 / -1'
        value.textContent = line
        row.append(value)
      }
      elements.hoverTooltip.append(row)
    })
  }
  function positionHoverTooltip(x, y) {
    if (!elements.hoverTooltip || elements.hoverTooltip.hidden) return
    const gap = 14
    const offset = 18
    const rect = elements.hoverTooltip.getBoundingClientRect()
    let left = x + offset
    let top = y + offset
    if (left + rect.width > window.innerWidth - gap) left = Math.max(gap, x - rect.width - offset)
    if (top + rect.height > window.innerHeight - gap) top = Math.max(gap, window.innerHeight - rect.height - gap)
    elements.hoverTooltip.style.left = `${Math.max(gap, left)}px`
    elements.hoverTooltip.style.top = `${Math.max(gap, top)}px`
  }
  function buildNodePermissionTooltip(node) {
    const access = getCurrentAccountAccess(node)
    if (!node) return 'node'
    const portal = getNodePortalState(node)
    const alignment = readNodeAlignmentContract(node)
    const baseLines = [
      `${node.name || node.id}`,
      `状态: ${formatNodeStatus(node)}`,
      `Agent: ${agentLabel(node) || '-'}`,
      `模型: ${agentModelLabel(node) || '-'}`,
      `目标: ${node.goal || '-'}`,
      `摘要: ${node.progress?.summary || '-'}`,
    ]
    if (portal) {
      baseLines.push(
        `Portal: ${formatPortalRelationLabel(portal)} · ${portal.status || 'pending-handshake'}`,
        `Portal endpoint: ${formatPortalEndpoint(portal) || '-'}`,
      )
    }
    baseLines.push(`KG: ${alignment ? `${alignment.objective || 'aligned'} · ${(alignment.task?.deliverables || []).length} deliverables` : '未配置对齐'}`)
    if (!access) return baseLines.join('\n')
    const lines = [
      ...baseLines,
      `${access.accountLabel || '当前账号'} -> 权限`,
      `权限状态: ${access.authorized ? (access.withinPermissionScope ? '在授权范围内' : '不在授权范围内') : '未授权'}`,
      `权限根: ${access.permissionNodeLabel || '未授权'}`,
      `可读工作区: ${Number(access.readableAreaCount || 0)}`,
      `有效能力: ${formatPermissionList(access.effectiveCapabilities)}`,
      `用户权限: ${formatPermissionList(access.allowedInterventions)}`,
      `可改模型: ${access.canSelectModel ? '是' : '否'}`,
    ]
    if (access.reason) lines.push(`说明: ${access.reason}`)
    return lines.join('\n')
  }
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
    const access = getCurrentAccountAccess(node)
    if (typeof access?.canSelectModel === 'boolean') return access.canSelectModel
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
    const base = formatProgressLabel(node)
    const portal = getNodePortalState(node)
    return portal ? `PORTAL ${formatPortalRelationLabel(portal)} · ${base}` : base
  }
  function matchesTurn(turn, query) { return `${turn.role} ${turn.kind || ''} ${turn.mode || ''} ${turn.text || ''}`.toLowerCase().includes(query) }
  function initials(value) { return String(value || 'P').trim().slice(0, 2).toUpperCase() || 'P' }
  function formatDateTime(value) { return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) }
  function formatTime(value) { return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(value)) }

  init()
    .then(() => { window.__PEPA_RENDER_READY__ = true })
    .catch((error) => {
      window.__PEPA_RENDER_ERROR__ = error instanceof Error ? error.message : String(error)
      pushClientError(error)
    })
})()
