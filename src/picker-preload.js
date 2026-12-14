// 아이템 선택 (picker-ui.js): the RA picker page's window.widget - scenario(action, value) and onFeed(fn)
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  scenario: (action, value) => ipcRenderer.send('item-picker', action, value),
  onFeed: (receive) => ipcRenderer.on('item-picker-feed', (_e, value) => receive(value)),
});
