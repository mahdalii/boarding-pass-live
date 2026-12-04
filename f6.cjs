const fs = require('fs');
let m = fs.readFileSync('electron/main.cjs', 'utf8');
const rep = (a, b) => { if (!m.includes(a)) throw new Error('miss: ' + a.slice(0, 60)); m = m.replace(a, b); };

// Tidak lagi menghapus username saat simulasi; hanya mengembalikan `demo`.
rep(`ipcMain.handle('bp:before-mode', (_e, { demo }) => {
  cfg.demo = !!demo;
  if (demo) cfg.username = ''; // simulasi tidak menyimpan username uji
  saveCfg();`, `ipcMain.handle('bp:before-mode', (_e, { demo }) => {
  // Username TIDAK dihapus: mode live membutuhkannya lagi saat ON dinyalakan.
  cfg.demo = !!demo;
  saveCfg();`);
// Data mode dari halaman diberi tanda supaya sinkron berikutnya tidak menulis ulang ke config.
rep(`  return { demo: cfg.demo, user: cfg.username || null };
});`, `  return { demo: cfg.demo, user: cfg.username || null, fromToggle: true };
});`);
rep("    const toUser = String(body.user || user || '').replace(/^@/, '') || null;", "XXX-NOT-HERE");
fs.writeFileSync('electron/main.cjs', m);
console.log('ok');
