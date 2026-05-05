const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('pepaDesktop', {
  bootstrap: () => ipcRenderer.invoke('pepa:bootstrap'),
  state: () => ipcRenderer.invoke('pepa:state'),
  completions: (line) => ipcRenderer.invoke('pepa:completions', { line }),
  submit: (text, options) => ipcRenderer.invoke('pepa:submit', { text, ...(options || {}) }),
  stop: () => ipcRenderer.invoke('pepa:stop'),
  copy: (text) => ipcRenderer.invoke('pepa:copy', { text }),
  settings: () => ipcRenderer.invoke('pepa:settings'),
  saveConfig: (kind, text) => ipcRenderer.invoke('pepa:save-config', { kind, text }),
  saveProject: (payload) => ipcRenderer.invoke('pepa:save-project', payload),
  saveProjectAs: (payload) => ipcRenderer.invoke('pepa:save-project-as', payload),
  attachFiles: (paths) => ipcRenderer.invoke('pepa:attach-files', { paths }),
  pickAttachments: () => ipcRenderer.invoke('pepa:pick-attachments'),
  clearAttachments: () => ipcRenderer.invoke('pepa:clear-attachments'),
  removeAttachment: (attachmentId) => ipcRenderer.invoke('pepa:remove-attachment', { attachmentId }),
  getPathForFile: (file) => webUtils?.getPathForFile?.(file) || file?.path || '',
  returnTurn: (turnId) => ipcRenderer.invoke('pepa:return-turn', { turnId }),
  selectSession: (nodeId, sessionId) => ipcRenderer.invoke('pepa:select-session', { nodeId, sessionId }),
  newSession: (nodeId) => ipcRenderer.invoke('pepa:new-session', { nodeId }),
  archiveSession: () => ipcRenderer.invoke('pepa:archive-session'),
  exportMemory: (payload) => ipcRenderer.invoke('pepa:export-memory', payload),
  auth: (payload) => ipcRenderer.invoke('pepa:auth', payload),
  setMode: (mode) => ipcRenderer.invoke('pepa:set-mode', { mode }),
  setThinking: (thinkingMode) => ipcRenderer.invoke('pepa:set-thinking', { thinkingMode }),
  openProject: (mode) => ipcRenderer.invoke('pepa:open-project', { mode }),
  onRuntimeEvent: (listener) => {
    const handler = (_event, payload) => listener(payload)
    ipcRenderer.on('pepa:runtime-event', handler)
    return () => ipcRenderer.removeListener('pepa:runtime-event', handler)
  },
})