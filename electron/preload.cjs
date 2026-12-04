// Preload jendela aplikasi: jembatan aman ke main (tanpa akses Node di halaman).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bp', {
  // form pengaturan (dipakai jendela pengaturan sendiri maupun tombol di bar kontrol)
  submit: (payload) => ipcRenderer.send('bp:save-settings', payload),
  openSettings: () => ipcRenderer.send('bp:open-settings'),
  // dipanggil tombol ON/OFF SEBELUM POST /api/mode: main menulis config lebih dulu
  // lalu mengembalikan { demo, user } yang harus ikut dikirim ke server.
  prepareMode: ({ demo }) => ipcRenderer.invoke('bp:before-mode', { demo }),
});
