const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sessao', (a, ...x) => { const r = ipcRenderer.sendSync('sessao', a, ...x); if (r.erro) throw new Error(r.erro); return r.v; });
contextBridge.exposeInMainWorld('desk', {
  op: (nome, ...args) => { const r = ipcRenderer.sendSync('op', nome, args); if (r.e) throw new Error(r.e); return r.v; },
  erro: () => ipcRenderer.sendSync('erro'),
  pdf: (nome, rodape) => ipcRenderer.invoke('pdf', nome, rodape)
});
