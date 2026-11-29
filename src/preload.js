const { contextBridge, ipcRenderer } = require('electron');

const api = {
  onFeed: (fn) => ipcRenderer.on('feed', (_e, data) => fn(data)),
  ui: (action, arg) => ipcRenderer.send('ui', action, arg),
  tip: (action, arg) => ipcRenderer.send('tipui', action, arg),
};
contextBridge.exposeInMainWorld('hh', api);
// shared/lock-ui.js finds the page's way to main as window.mangho || window.widget (the shared copy is not changed for
// a third app): the same functions under that name too
contextBridge.exposeInMainWorld('widget', { onFeed: api.onFeed, ui: api.ui });
