const state = {
  data: null,
  activeConversationId: null,
  quote: '',
  replyToMessageId: null,
  artifactDrafts: {},
  approvalDecisions: {},
  inspectedArtifact: null,
}

const el = {
  conversationList: document.getElementById('conversationList'),
  contactList: document.getElementById('contactList'),
  messageList: document.getElementById('messageList'),
  conversationTitle: document.getElementById('conversationTitle'),
  conversationMeta: document.getElementById('conversationMeta'),
  composerInput: document.getElementById('composerInput'),
  mentionBar: document.getElementById('mentionBar'),
  pinnedMessages: document.getElementById('pinnedMessages'),
  approvalQueue: document.getElementById('approvalQueue'),
  artifactInspector: document.getElementById('artifactInspector'),
  searchInput: document.getElementById('searchInput'),
  newGroup: document.getElementById('newGroup'),
  newSingle: document.getElementById('newSingle'),
  newConversationTitle: document.getElementById('newConversationTitle'),
  newConversationMode: document.getElementById('newConversationMode'),
  agentPicker: document.getElementById('agentPicker'),
  createConversation: document.getElementById('createConversation'),
  customAgentName: document.getElementById('customAgentName'),
  customAgentPrompt: document.getElementById('customAgentPrompt'),
  customAgentTools: document.getElementById('customAgentTools'),
  customAgentTags: document.getElementById('customAgentTags'),
  createAgent: document.getElementById('createAgent'),
  parallelWindows: document.getElementById('parallelWindows'),
  sendMessage: document.getElementById('sendMessage'),
  quoteLast: document.getElementById('quoteLast'),
  pinConversation: document.getElementById('pinConversation'),
  archiveConversation: document.getElementById('archiveConversation'),
  deployConversation: document.getElementById('deployConversation'),
}

init()

async function init() {
  await refresh()
  bind()
}

function bind() {
  el.sendMessage.addEventListener('click', sendMessage)
  el.composerInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) sendMessage()
  })
  el.newGroup.addEventListener('click', () => createConversation('group'))
  el.newSingle.addEventListener('click', () => createConversation('single'))
  el.createConversation.addEventListener('click', createConversationFromForm)
  el.newConversationMode.addEventListener('change', renderAgentPicker)
  el.createAgent.addEventListener('click', createAgent)
  el.quoteLast.addEventListener('click', quoteLastMessage)
  el.pinConversation.addEventListener('click', () => post(`/api/conversations/${activeConversation().id}/pin`, {}))
  el.archiveConversation.addEventListener('click', async () => {
    await post(`/api/conversations/${activeConversation().id}/archive`, { archived: true })
    const next = visibleConversations()[0]
    state.activeConversationId = next?.id || null
    render()
  })
  el.deployConversation.addEventListener('click', async () => {
    const response = await post('/api/deploy', { conversationId: activeConversation().id })
    state.data = response.state
    render()
  })
  el.searchInput.addEventListener('input', renderConversations)
}

async function refresh() {
  state.data = await get('/api/state')
  const requestedConversationId = new URLSearchParams(window.location.search).get('conversation')
  if (requestedConversationId && state.data.conversations.some((conversation) => conversation.id === requestedConversationId)) {
    state.activeConversationId = requestedConversationId
  }
  if (!state.activeConversationId) {
    state.activeConversationId = visibleConversations()[0]?.id || null
  }
  render()
}

async function createConversation(mode) {
  const selected = mode === 'single'
    ? [state.data.contacts[0]?.id].filter(Boolean)
    : state.data.contacts.map((contact) => contact.id)
  const response = await post('/api/conversations', {
    title: mode === 'single' ? '新的 Agent 单聊' : '新的 Agent 群聊',
    mode,
    agentIds: selected,
  })
  state.data = response.state
  state.activeConversationId = response.conversation.id
  render()
}

async function createConversationFromForm() {
  const mode = el.newConversationMode.value === 'single' ? 'single' : 'group'
  const agentIds = selectedAgentIds(mode)
  const response = await post('/api/conversations', {
    title: el.newConversationTitle.value || (mode === 'single' ? '新的 Agent 单聊' : '新的 Agent 群聊'),
    mode,
    agentIds,
  })
  state.data = response.state
  state.activeConversationId = response.conversation.id
  el.newConversationTitle.value = ''
  render()
}

async function createAgent() {
  const name = el.customAgentName.value.trim()
  if (!name) return
  const response = await post('/api/agents', {
    name,
    systemPrompt: el.customAgentPrompt.value,
    toolset: splitTokens(el.customAgentTools.value),
    capabilityTags: splitTokens(el.customAgentTags.value),
  })
  state.data = response.state
  el.customAgentName.value = ''
  el.customAgentPrompt.value = ''
  el.customAgentTools.value = ''
  el.customAgentTags.value = ''
  render()
}

async function sendMessage() {
  const text = el.composerInput.value.trim()
  if (!text) return
  el.sendMessage.disabled = true
  try {
    const response = await post('/api/messages', {
      conversationId: activeConversation().id,
      text,
      replyToMessageId: state.replyToMessageId || undefined,
      quote: state.quote || undefined,
    })
    state.data = response.state
    state.quote = ''
    state.replyToMessageId = null
    el.composerInput.value = ''
    render()
    el.messageList.scrollTop = el.messageList.scrollHeight
  } finally {
    el.sendMessage.disabled = false
  }
}

function selectedAgentIds(mode) {
  const selected = [...el.agentPicker.querySelectorAll('input[type="checkbox"]:checked')]
    .map((input) => input.value)
  if (selected.length > 0) return mode === 'single' ? selected.slice(0, 1) : selected
  const fallback = state.data.contacts.map((contact) => contact.id)
  return mode === 'single' ? fallback.slice(0, 1) : fallback
}

function splitTokens(value) {
  return String(value || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function quoteLastMessage() {
  const message = activeMessages().filter((entry) => entry.role !== 'system').at(-1)
  if (!message) return
  state.quote = message.text.slice(0, 240)
  el.composerInput.value = `引用：${state.quote}\n\n`
  el.composerInput.focus()
}

function render() {
  renderConversations()
  renderContacts()
  renderAgentPicker()
  renderMentionBar()
  renderHeader()
  renderPins()
  renderApprovals()
  renderParallelWindows()
  renderMessages()
}

function renderConversations() {
  const query = el.searchInput.value.trim().toLowerCase()
  const conversations = visibleConversations().filter((conversation) => {
    if (!query) return true
    if (conversation.title.toLowerCase().includes(query)) return true
    return state.data.messages.some((message) =>
      message.conversationId === conversation.id && message.text.toLowerCase().includes(query),
    )
  })
  el.conversationList.replaceChildren(...conversations.map((conversation) => {
    const node = document.createElement('article')
    node.className = `conversation${conversation.id === state.activeConversationId ? ' active' : ''}`
    node.innerHTML = `
      <div class="conversation-title">
        <span>${escapeHtml(conversation.title)}</span>
        <span>${conversation.pinned ? 'PIN' : conversation.mode}</span>
      </div>
      <div class="conversation-meta">${conversation.agentIds.length} agents · ${formatTime(conversation.updatedAt)}</div>
    `
    node.addEventListener('click', () => {
      state.activeConversationId = conversation.id
      const nextUrl = new URL(window.location.href)
      nextUrl.searchParams.set('conversation', conversation.id)
      window.history.replaceState(null, '', nextUrl)
      render()
    })
    return node
  }))
}

function renderContacts() {
  el.contactList.replaceChildren(...state.data.contacts.map((contact) => {
    const node = document.createElement('article')
    node.className = 'contact'
    node.innerHTML = `
      <div class="contact-title">
        <span>${contact.avatar} ${escapeHtml(contact.name)}</span>
        <span>${contact.platform}</span>
      </div>
      <div class="contact-meta">${escapeHtml(contact.description)}</div>
      <div class="contact-meta">${contact.capabilityTags.map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join(' ')}</div>
    `
    return node
  }))
}

function renderAgentPicker() {
  const mode = el.newConversationMode.value === 'single' ? 'single' : 'group'
  el.agentPicker.replaceChildren(...state.data.contacts.map((contact, index) => {
    const label = document.createElement('label')
    label.className = 'agent-option'
    label.innerHTML = `
      <input type="checkbox" value="${escapeHtml(contact.id)}" ${mode === 'group' || index === 0 ? 'checked' : ''} />
      <span class="agent-avatar">${escapeHtml(contact.avatar)}</span>
      <span>
        <strong>${escapeHtml(contact.name)}</strong>
        <small>${escapeHtml(contact.capabilityTags.join(' / '))}</small>
      </span>
    `
    const input = label.querySelector('input')
    input.addEventListener('change', () => {
      if (mode === 'single' && input.checked) {
        for (const other of el.agentPicker.querySelectorAll('input[type="checkbox"]')) {
          if (other !== input) other.checked = false
        }
      }
    })
    return label
  }))
}

function renderMentionBar() {
  const conversation = activeConversation()
  const contacts = state.data.contacts.filter((contact) => conversation.agentIds.includes(contact.id))
  el.mentionBar.replaceChildren(...contacts.map((contact) => {
    const button = document.createElement('button')
    button.className = 'mention-chip'
    button.textContent = `@${contact.name}`
    button.addEventListener('click', () => {
      el.composerInput.value = `${el.composerInput.value}${el.composerInput.value.endsWith(' ') || !el.composerInput.value ? '' : ' '}@${contact.name} `
      el.composerInput.focus()
    })
    return button
  }))
}

function renderParallelWindows() {
  const windows = visibleConversations().slice(0, 4)
  if (windows.length === 0) {
    el.parallelWindows.replaceChildren(emptyChip('暂无并行会话'))
    return
  }
  el.parallelWindows.replaceChildren(...windows.map((conversation) => {
    const messages = state.data.messages
      .filter((message) => message.conversationId === conversation.id && message.role !== 'system')
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .slice(-2)
    const node = document.createElement('button')
    node.className = `parallel-window${conversation.id === state.activeConversationId ? ' active' : ''}`
    node.innerHTML = `
      <strong>${escapeHtml(conversation.title)}</strong>
      <span>${conversation.mode} · ${conversation.agentIds.length} agents</span>
      <p>${escapeHtml(messages.at(-1)?.text.slice(0, 96) || '等待第一条消息')}</p>
    `
    node.addEventListener('click', () => {
      state.activeConversationId = conversation.id
      render()
    })
    return node
  }))
}

function renderHeader() {
  const conversation = activeConversation()
  const contacts = state.data.contacts.filter((contact) => conversation.agentIds.includes(contact.id))
  el.conversationTitle.textContent = conversation.title
  el.conversationMeta.textContent = `${conversation.mode === 'group' ? '群聊协作' : '单聊模式'} · ${contacts.map((contact) => contact.name).join(' · ')}`
}

function renderPins() {
  const conversation = activeConversation()
  const pinned = activeMessages().filter((message) => conversation.pinnedMessageIds.includes(message.id))
  if (pinned.length === 0) {
    el.pinnedMessages.replaceChildren(emptyChip('暂无 pin 消息'))
    return
  }
  el.pinnedMessages.replaceChildren(...pinned.map((message) => {
    const node = document.createElement('span')
    node.className = 'pin-chip'
    node.textContent = `${message.senderName}: ${message.text.slice(0, 32)}`
    return node
  }))
}

function renderApprovals() {
  const items = collectApprovalItems()
  if (items.length === 0) {
    el.approvalQueue.replaceChildren(emptyChip('暂无待确认项'))
    return
  }
  el.approvalQueue.replaceChildren(...items.map((item) => {
    const node = document.createElement('article')
    node.className = `approval-item ${state.approvalDecisions[item.key] || 'pending'}`
    node.innerHTML = `
      <div>
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.summary)}</p>
      </div>
      <div class="approval-actions"></div>
    `
    const actions = node.querySelector('.approval-actions')
    const decision = state.approvalDecisions[item.key]
    if (decision) {
      actions.append(emptyChip(decision === 'approved' ? '已批准' : '已驳回'))
    } else {
      actions.append(
        actionButton('批准', () => approveApprovalItem(item)),
        actionButton('驳回', () => rejectApprovalItem(item)),
      )
    }
    node.addEventListener('click', (event) => {
      if (event.target.closest('button')) return
      inspectArtifact(item.artifact)
    })
    return node
  }))
}

function collectApprovalItems() {
  const appliedDiffArtifactIds = new Set(activeMessages()
    .flatMap((message) => message.artifacts)
    .filter((artifact) => artifact.title === 'Diff 应用记录' && artifact.metadata?.artifactId)
    .map((artifact) => artifact.metadata.artifactId))
  return activeMessages()
    .flatMap((message) => message.artifacts.map((artifact) => ({ message, artifact })))
    .filter(({ artifact }) => {
      if ((artifact.actions || []).includes('apply-diff')) return !appliedDiffArtifactIds.has(artifact.id)
      if (artifact.type === 'deployment') return artifact.status === 'queued' || (artifact.actions || []).includes('deploy')
      return false
    })
    .map(({ message, artifact }) => ({
      key: `${message.id}:${artifact.id}:${artifact.type}`,
      kind: (artifact.actions || []).includes('apply-diff') ? 'diff' : 'deploy',
      title: (artifact.actions || []).includes('apply-diff') ? `应用 ${artifact.title}` : `部署 ${artifact.title}`,
      summary: artifact.summary,
      artifact,
    }))
}

async function approveApprovalItem(item) {
  if (item.kind === 'diff') {
    const response = await post('/api/apply-diff', {
      conversationId: activeConversation().id,
      artifactId: item.artifact.id,
      title: item.artifact.title,
      content: item.artifact.content || '',
    })
    state.data = response.state
  } else {
    const response = await post('/api/deploy', { conversationId: activeConversation().id })
    state.data = response.state
  }
  state.approvalDecisions[item.key] = 'approved'
  render()
}

function rejectApprovalItem(item) {
  state.approvalDecisions[item.key] = 'rejected'
  renderApprovals()
}

function renderMessages() {
  el.messageList.replaceChildren(...activeMessages().map((message) => {
    const node = document.createElement('article')
    node.className = `message ${message.role}`
    node.innerHTML = `
      <div class="message-head">
        <strong>${escapeHtml(message.senderName)}</strong>
        <span>${formatTime(message.createdAt)}</span>
      </div>
      ${message.quote ? `<blockquote>${escapeHtml(message.quote)}</blockquote>` : ''}
      <div class="message-text">${escapeHtml(message.text)}</div>
    `
    if (message.artifacts.length > 0) {
      const grid = document.createElement('div')
      grid.className = 'artifact-grid'
      grid.replaceChildren(...message.artifacts.map(renderArtifactCard))
      node.appendChild(grid)
    }
    const actions = document.createElement('div')
    actions.className = 'message-actions'
    actions.append(
      actionButton('回复', () => {
        state.replyToMessageId = message.id
        state.quote = `${message.senderName}: ${message.text.slice(0, 220)}`
        el.composerInput.value = `回复 ${message.senderName}：\n\n`
        el.composerInput.focus()
      }),
      actionButton('引用', () => {
        state.quote = message.text.slice(0, 240)
        state.replyToMessageId = null
        el.composerInput.value = `引用：${state.quote}\n\n`
        el.composerInput.focus()
      }),
      actionButton(message.pinned ? '取消 Pin' : 'Pin', async () => {
        const response = await post(`/api/messages/${message.id}/pin`, {
          conversationId: activeConversation().id,
          pinned: !message.pinned,
        })
        state.data = response.state
        render()
      }),
      actionButton('重新生成', async () => {
        const response = await post(`/api/messages/${message.id}/regenerate`, {
          conversationId: activeConversation().id,
        })
        state.data = response.state
        render()
      }),
    )
    node.appendChild(actions)
    return node
  }))
}

function renderArtifactCard(artifact) {
  const node = document.createElement('button')
  node.className = 'artifact-card'
  node.innerHTML = `
    <span class="artifact-type">${artifact.type}</span>
    <strong>${escapeHtml(artifact.title)}</strong>
    <p>${escapeHtml(artifact.summary)}</p>
  `
  node.addEventListener('click', () => inspectArtifact(artifact))
  return node
}

function inspectArtifact(artifact) {
  state.inspectedArtifact = artifact
  const key = artifactKey(artifact)
  const draft = normalizeArtifactDraft(key, artifact)
  const draftContent = draft.content
  const draftVersion = draft.version
  el.artifactInspector.className = 'artifact-inspector'
  el.artifactInspector.innerHTML = `
    <span class="artifact-type">${artifact.type}</span>
    <h3>${escapeHtml(artifact.title)}</h3>
    <div class="artifact-version">v${draftVersion} · ${(artifact.actions || []).join(' / ')}</div>
    <p>${escapeHtml(artifact.summary)}</p>
    ${artifact.url ? `<p><a href="${escapeHtml(artifact.url)}" target="_blank">${escapeHtml(artifact.url)}</a></p>` : ''}
    <div class="artifact-preview"></div>
    <div class="artifact-history"></div>
    <div class="artifact-actions"></div>
  `
  const preview = el.artifactInspector.querySelector('.artifact-preview')
  const history = el.artifactInspector.querySelector('.artifact-history')
  const actions = el.artifactInspector.querySelector('.artifact-actions')

  if (artifact.type === 'image' && artifact.url) {
    const image = document.createElement('img')
    image.className = 'artifact-image'
    image.alt = artifact.title
    image.src = artifact.url
    preview.appendChild(image)
  } else if (artifact.type === 'document') {
    renderDocumentPreview(preview, draftContent)
    preview.appendChild(createArtifactEditor(key, draftContent, draftVersion))
  } else if (artifact.type === 'ppt') {
    renderPptPreview(preview, draftContent)
    preview.appendChild(createArtifactEditor(key, draftContent, draftVersion))
  } else if (artifact.type === 'web-preview') {
    const frame = document.createElement('iframe')
    frame.title = artifact.title
    if (artifact.url?.startsWith('/agenthub-preview')) {
      frame.src = artifact.url
    } else if (artifact.url?.startsWith('/')) {
      frame.srcdoc = `<main style="font-family:Segoe UI,Arial;padding:24px"><h1>${escapeHtml(artifact.title)}</h1><p>${escapeHtml(artifact.summary)}</p><button style="padding:10px 14px">AgentHub Preview</button></main>`
    } else if (artifact.url) {
      frame.src = artifact.url
    }
    preview.appendChild(frame)
  } else if (artifact.content || artifact.language === 'diff' || artifact.type === 'code') {
    preview.appendChild(createArtifactEditor(key, draftContent, draftVersion))
  } else if (artifact.fileName) {
    preview.appendChild(emptyChip(`附件：${artifact.fileName}`))
  } else {
    preview.appendChild(emptyChip(artifact.status ? `状态：${artifact.status}` : '暂无可编辑内容'))
  }

  actions.append(
    actionButton('全屏', () => el.artifactInspector.classList.toggle('fullscreen')),
    actionButton('保存本地版本', () => {
      const editor = el.artifactInspector.querySelector('.artifact-editor')
      const nextContent = editor ? editor.value : draftContent
      saveArtifactVersion(key, artifact, nextContent)
      inspectArtifact(artifact)
    }),
    actionButton('复制', async () => {
      const editor = el.artifactInspector.querySelector('.artifact-editor')
      await navigator.clipboard?.writeText(editor ? editor.value : artifact.url || artifact.summary || '')
    }),
  )

  if (artifact.content || artifact.type === 'code' || artifact.type === 'diff' || artifact.type === 'document' || artifact.type === 'ppt') {
    actions.append(actionButton('引用选中', () => quoteArtifactSelection(artifact)))
  }

  if ((artifact.actions || []).includes('apply-diff')) {
    actions.append(actionButton('应用 Diff', async () => {
      const editor = el.artifactInspector.querySelector('.artifact-editor')
      const content = editor ? editor.value : artifact.content || ''
      const response = await post('/api/apply-diff', {
        conversationId: activeConversation().id,
        artifactId: artifact.id,
        title: artifact.title,
        content,
      })
      state.data = response.state
      preview.appendChild(emptyChip(`Diff 已写入：${response.savedPath || '本地安全应用记录'}`))
      render()
    }))
  }

  if ((artifact.actions || []).includes('deploy')) {
    actions.append(actionButton('部署', async () => {
      const response = await post('/api/deploy', { conversationId: activeConversation().id })
      state.data = response.state
      render()
    }))
  }

  if ((artifact.actions || []).includes('open-url') && artifact.url) {
    actions.append(actionButton('打开链接', () => window.open(artifact.url, '_blank', 'noopener')))
  }

  if ((artifact.actions || []).includes('download') || artifact.fileName) {
    actions.append(actionButton('下载', () => {
      window.location.href = artifact.url || '/api/source-package.zip'
    }))
  }

  renderArtifactHistory(history, artifact, key)
}

function createArtifactEditor(key, content, version) {
  const editor = document.createElement('textarea')
  editor.className = 'artifact-editor'
  editor.spellcheck = false
  editor.value = content
  editor.addEventListener('input', () => {
    const draft = state.artifactDrafts[key]
    state.artifactDrafts[key] = {
      content: editor.value,
      version,
      history: Array.isArray(draft?.history) ? draft.history : [],
    }
  })
  return editor
}

function normalizeArtifactDraft(key, artifact) {
  const draft = state.artifactDrafts[key]
  return {
    content: draft?.content ?? artifact.content ?? '',
    version: draft?.version ?? artifact.version ?? 1,
    history: Array.isArray(draft?.history) ? draft.history : [],
  }
}

function saveArtifactVersion(key, artifact, content) {
  const draft = normalizeArtifactDraft(key, artifact)
  const nextVersion = draft.version + 1
  state.artifactDrafts[key] = {
    content,
    version: nextVersion,
    history: [
      ...draft.history,
      {
        version: nextVersion,
        content,
        savedAt: new Date().toLocaleString(),
      },
    ].slice(-8),
  }
}

function renderArtifactHistory(container, artifact, key) {
  const draft = normalizeArtifactDraft(key, artifact)
  const title = document.createElement('div')
  title.className = 'artifact-history-title'
  title.textContent = '版本历史'
  if (draft.history.length === 0) {
    container.replaceChildren(title, emptyChip('暂无本地版本历史'))
    return
  }
  const list = document.createElement('div')
  list.className = 'artifact-history-list'
  list.replaceChildren(...draft.history.map((entry) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = entry.version === draft.version ? 'active' : ''
    button.innerHTML = `<strong>v${entry.version}</strong><span>${escapeHtml(entry.savedAt)}</span>`
    button.addEventListener('click', () => {
      state.artifactDrafts[key] = {
        content: entry.content,
        version: entry.version,
        history: draft.history,
      }
      inspectArtifact(artifact)
    })
    return button
  }))
  container.replaceChildren(title, list)
}

function renderDocumentPreview(container, content) {
  const article = document.createElement('article')
  article.className = 'document-preview'
  const lines = (content || '暂无文档内容').split('\n').filter((line) => line.trim())
  article.innerHTML = lines.map((line) => {
    if (line.startsWith('# ')) return `<h4>${escapeHtml(line.slice(2))}</h4>`
    if (line.startsWith('- ')) return `<p class="document-bullet">${escapeHtml(line.slice(2))}</p>`
    return `<p>${escapeHtml(line)}</p>`
  }).join('')
  container.appendChild(article)
}

function renderPptPreview(container, content) {
  const deck = document.createElement('div')
  deck.className = 'ppt-preview'
  const slides = (content || 'Slide 1: 暂无内容').split(/\n---\n/g)
  deck.replaceChildren(...slides.map((slide, index) => {
    const node = document.createElement('section')
    node.className = 'ppt-slide'
    const [title, ...body] = slide.split('\n').map((line) => line.trim()).filter(Boolean)
    node.innerHTML = `
      <span>Slide ${index + 1}</span>
      <strong>${escapeHtml(title || `Slide ${index + 1}`)}</strong>
      <p>${escapeHtml(body.join(' · ') || 'AgentHub demo step')}</p>
    `
    return node
  }))
  container.appendChild(deck)
}

function quoteArtifactSelection(artifact) {
  const editor = el.artifactInspector.querySelector('.artifact-editor')
  const content = editor ? editor.value : artifact.content || artifact.summary || ''
  const selected = editor && editor.selectionStart !== editor.selectionEnd
    ? editor.value.slice(editor.selectionStart, editor.selectionEnd)
    : content.slice(0, 600)
  state.quote = selected.trim().slice(0, 1000)
  el.composerInput.value = `请基于选中产物片段继续修改：\n${state.quote}\n\n`
  el.composerInput.focus()
}

function artifactKey(artifact) {
  return `${artifact.id}:${artifact.version || 1}`
}

function visibleConversations() {
  return [...state.data.conversations]
    .filter((conversation) => !conversation.archived)
    .sort((left, right) => {
      if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
      return right.updatedAt.localeCompare(left.updatedAt)
    })
}

function activeConversation() {
  return state.data.conversations.find((conversation) => conversation.id === state.activeConversationId) || visibleConversations()[0]
}

function activeMessages() {
  const conversation = activeConversation()
  if (!conversation) return []
  return state.data.messages
    .filter((message) => message.conversationId === conversation.id)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
}

function actionButton(label, onClick) {
  const button = document.createElement('button')
  button.textContent = label
  button.addEventListener('click', onClick)
  return button
}

function emptyChip(text) {
  const node = document.createElement('span')
  node.className = 'pin-chip'
  node.textContent = text
  return node
}

async function get(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(await response.text())
  return response.json()
}

async function post(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(await response.text())
  return response.json()
}

function formatTime(value) {
  return new Date(value).toLocaleString()
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
