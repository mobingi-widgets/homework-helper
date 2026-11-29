const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hhe', {
  onModel: (fn) => ipcRenderer.on('editor', (_e, m) => fn(m)),
  act: (action, arg) => ipcRenderer.send('editor-ui', action, arg),
});
