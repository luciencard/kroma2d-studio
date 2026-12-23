const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kromaAPI', {
  isElectron: true,
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  openImage: () => ipcRenderer.invoke('dialog:openImage'),
  openAudio: () => ipcRenderer.invoke('dialog:openAudio'),
  openModel3D: () => ipcRenderer.invoke('dialog:openModel3D'),
  openVideo: () => ipcRenderer.invoke('dialog:openVideo'),
  openProject: () => ipcRenderer.invoke('dialog:openProject'),
  saveFile: (opts) => ipcRenderer.invoke('dialog:saveFile', opts),
  selectFolder: (opts) => ipcRenderer.invoke('dialog:selectFolder', opts),
  writeFile: (payload) => ipcRenderer.invoke('fs:writeFile', payload),
  writeMultipleFiles: (payload) => ipcRenderer.invoke('fs:writeMultipleFiles', payload),
  openInExplorer: (targetPath) => ipcRenderer.invoke('fs:openInExplorer', targetPath),

  // Auto-save & prefs & cache
  autosaveWrite: (content) => ipcRenderer.invoke('autosave:write', content),
  autosaveRead: () => ipcRenderer.invoke('autosave:read'),
  autosaveClear: () => ipcRenderer.invoke('autosave:clear'),
  prefsRead: () => ipcRenderer.invoke('prefs:read'),
  prefsWrite: (prefs) => ipcRenderer.invoke('prefs:write', prefs),
  cacheClear: () => ipcRenderer.invoke('cache:clear'),

  // Video
  videoStart: (config) => ipcRenderer.invoke('video:start', config),
  videoPushFrame: (payload) => ipcRenderer.invoke('video:pushFrame', payload),
  videoFinish: (payload) => ipcRenderer.invoke('video:finish', payload),
  videoCancel: (sessionId) => ipcRenderer.invoke('video:cancel', sessionId),

  // User Assets & Local Plugins & Batch Folder Helpers
  listUserAssets: () => ipcRenderer.invoke('userAssets:list'),
  saveUserAsset: (asset) => ipcRenderer.invoke('userAssets:save', asset),
  deleteUserAsset: (id) => ipcRenderer.invoke('userAssets:delete', id),
  listPlugins: () => ipcRenderer.invoke('plugins:list'),
  savePlugin: (plugin) => ipcRenderer.invoke('plugins:save', plugin),
  deletePlugin: (id) => ipcRenderer.invoke('plugins:delete', id),
  listImagesInFolder: (folderPath) => ipcRenderer.invoke('batch:listImages', folderPath),
  readImageBase64: (filePath) => ipcRenderer.invoke('batch:readImage', filePath),

  // v6 : IA locale, coffre de ressources, codecs
  aiRun: (task, args, tag) => ipcRenderer.invoke('ai:run', { task, args, tag }),
  aiCancel: () => ipcRenderer.invoke('ai:cancel'),
  aiGpus: () => ipcRenderer.invoke('ai:gpus'),
  onAiProgress: (cb) => { const l = (_e, p) => cb(p); ipcRenderer.on('ai:progress', l); return () => ipcRenderer.removeListener('ai:progress', l); },
  onAiLog: (cb) => { const l = (_e, m) => cb(m); ipcRenderer.on('ai:log', l); return () => ipcRenderer.removeListener('ai:log', l); },
  modelsStatus: () => ipcRenderer.invoke('models:status'),
  modelsDownload: () => ipcRenderer.invoke('models:download'),
  modelsCancel: () => ipcRenderer.invoke('models:cancel'),
  modelsImport: (folder) => ipcRenderer.invoke('models:import', folder),
  onModelsProgress: (cb) => { const l = (_e, p) => cb(p); ipcRenderer.on('models:progress', l); return () => ipcRenderer.removeListener('models:progress', l); },
  vaultList: (rel) => ipcRenderer.invoke('vault:list', rel),
  vaultRead: (rel) => ipcRenderer.invoke('vault:read', rel),
  vaultSize: (rel) => ipcRenderer.invoke('vault:size', rel),
  vaultReadRange: (rel, start, end) => ipcRenderer.invoke('vault:readRange', rel, start, end),
  vaultSummary: () => ipcRenderer.invoke('vault:summary'),
  vaultCredits: () => ipcRenderer.invoke('vault:credits'),
  audioEncode: (p) => ipcRenderer.invoke('audio:encode', p),
  audioDecode: (p) => ipcRenderer.invoke('audio:decode', p),
  videoPickFrames: (p) => ipcRenderer.invoke('video:pickFrames', p),
  videoEncoders: () => ipcRenderer.invoke('video:encoders'),

  // MCP
  mcpStatus: () => ipcRenderer.invoke('mcp:status'),
  mcpStart: (port) => ipcRenderer.invoke('mcp:start', port),
  mcpStop: () => ipcRenderer.invoke('mcp:stop'),
  mcpListClients: () => ipcRenderer.invoke('mcp:clients'),
  mcpConnectClient: (clientId) => ipcRenderer.invoke('mcp:connect', clientId),
  mcpDisconnectClient: (clientId) => ipcRenderer.invoke('mcp:disconnect', clientId),
  mcpGetGenericConfigs: () => ipcRenderer.invoke('mcp:genericConfigs'),
  onMcpToolCall: (cb) => {
    const listener = (_event, req) => cb(req);
    ipcRenderer.on('mcp:tool-call', listener);
    return () => ipcRenderer.removeListener('mcp:tool-call', listener);
  },
  sendMcpToolResult: (payload) => ipcRenderer.send('mcp:tool-result', payload),
  onMcpLog: (cb) => {
    const listener = (_event, entry) => cb(entry);
    ipcRenderer.on('mcp:log', listener);
    return () => ipcRenderer.removeListener('mcp:log', listener);
  },

  // v5.0 Collab LAN & Telemetry
  collabHost: (port) => ipcRenderer.invoke('collab:host', port),
  collabStop: () => ipcRenderer.invoke('collab:stop'),
  collabStatus: () => ipcRenderer.invoke('collab:status'),
  getSystemMemory: () => ipcRenderer.invoke('system:memory'),
});
