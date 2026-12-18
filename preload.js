const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  op: (nome, ...args) => { const r = ipcRenderer.sendSync('op', nome, args); if (r.e) throw new Error(r.e); return r.v; },
  erro: () => ipcRenderer.sendSync('erro'),
  pdf: nome => ipcRenderer.invoke('pdf', nome)
});
