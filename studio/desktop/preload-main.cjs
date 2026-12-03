/** Preload of the studio window: lets the Settings page manage the in-app accounts. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vsDesktop', {
  accounts: {
    list: () => ipcRenderer.invoke('vs-accounts-list'),
    add: (site, name) => ipcRenderer.invoke('vs-accounts-add', site, name),
    open: (id) => ipcRenderer.invoke('vs-accounts-open', id),
    close: (id) => ipcRenderer.invoke('vs-accounts-close', id),
    rename: (id, name) => ipcRenderer.invoke('vs-accounts-rename', id, name),
    remove: (id) => ipcRenderer.invoke('vs-accounts-remove', id),
  },
});
