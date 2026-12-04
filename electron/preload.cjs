// Preload jendela pengaturan: jembatan aman ke main (tanpa akses Node di halaman).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bp', {
  submit: (payload) => ipcRenderer.send('bp:save-settings', payload),
});
