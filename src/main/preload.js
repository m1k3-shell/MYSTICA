'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mystica', {
  onOpen: (fn) => ipcRenderer.on('mystica:open', (_e, data) => fn(data)),
  onReset: (fn) => ipcRenderer.on('mystica:reset', () => fn()),
  onProgress: (fn) => ipcRenderer.on('mystica:progress', (_e, p) => fn(p)),
  plan: (job) => ipcRenderer.invoke('mystica:plan', job),
  run: (job) => ipcRenderer.invoke('mystica:run', job),
  cancel: () => ipcRenderer.send('mystica:cancel'),
  hover: (over) => ipcRenderer.send('mystica:hover', !!over),
  close: () => ipcRenderer.send('mystica:close'),
  support: () => ipcRenderer.send('mystica:support'),
  fit: (big) => ipcRenderer.send('mystica:fit', !!big),
  mute: (ids) => ipcRenderer.send('mystica:mute', ids),
  reveal: (p) => ipcRenderer.send('mystica:reveal', p),
  tool: (name) => ipcRenderer.send('mystica:tool', String(name)),
});
