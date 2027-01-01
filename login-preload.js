const { contextBridge, ipcRenderer } = require('electron');
const c = a => (...x) => ipcRenderer.invoke('conta', a, ...x);
contextBridge.exposeInMainWorld('conta', { entrar: c('entrar'), criar: c('criar'), confirmarChave: c('confirmarChave'), recuperar: c('recuperar'), email: c('email') });
