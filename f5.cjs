const fs = require('fs');
let m = fs.readFileSync('electron/main.cjs', 'utf8');
const rep = (s, a, b) => { if (!s.includes(a)) throw new Error('miss: ' + a.slice(0, 70)); return s.replace(a, b); };

// 1. config: SELALU kosongkan username saat simulasi (mencegah username uji tersimpan)
m = rep(m, `ipcMain.handle('bp:before-mode', (_e, { demo }) => {
  cfg.demo = !!demo;
  if (demo) cfg.username = ''; // simulasi tidak menyimpan username uji
  saveCfg();
  buildMenu();
  logFile('tombol mode -> ' + (demo ? 'DEMO' : 'LIVE'));
  return { demo: cfg.demo, user: cfg.username || null };
});`,
`// Mode yang diinginkan halaman; server hanya dikonfirmasi setelah config ditulis.
const pendingMode = { demo: null };
ipcMain.handle('bp:before-mode', (_e, { demo }) => {
  cfg.demo = !!demo;
  if (demo) cfg.username = ''; // simulasi tidak menyimpan username uji
  saveCfg();
  buildMenu();
  pendingMode.demo = cfg.demo;
  logFile('tombol mode -> ' + (demo ? 'DEMO' : 'LIVE'));
  return { demo: cfg.demo, user: cfg.username || null };
});
// Sesudah POST /api/mode dari halaman: config kembali ke mode CARA KERJA,
// supaya username live tidak terhapus oleh mode simulasi.
ipcMain.on('bp:mode-applied', (_e, { demo }) => {
  if (demo !== pendingMode.demo) return;
  if (demo) return; // logika server memakai username dulu; config tetap seperti semula
  saveCfg();
});`);

// 2. server: mode live memakai username terakhir yang tersimpan, walau config sementara dikosongkan
m = rep(m, "      const toUser = String(body.user || user || '').replace(/^@/, '') || null;",
"      // username dari config (main) atau dari sesi sebelumnya; body.user boleh null saat memilih LIVE\n      const toUser = String(body.user || body.lastUser || user || '').replace(/^@/, '') || null;");
fs.writeFileSync('electron/main.cjs', m);
console.log('main ok');
