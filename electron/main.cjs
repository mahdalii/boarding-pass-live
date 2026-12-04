// Boarding Pass LIVE — aplikasi desktop
// Server dijalankan di proses utama, lalu jendela 9:16 menampilkan game.
//
// ── Cari bug ──────────────────────────────────────────────────────────────
//  * Ctrl+Shift+I / F12   → DevTools (console, network, error)
//  * F5                   → reload tampilan
//  * Ctrl+R               → buka ulang
//  * Semua error server   → log ke file + teks footer bawah jendela
//  * Error di halaman      → kotak merah "Ada yang salah" (overlay)
//  * Mode simulasi         → tombol "Simulasi" di toolbar
//  * Kirim event palsu     → tombol "Test Join" / "Test Gift"
//  * Log file              → %APPDATA%\BoardingPassLive\logs\app.log

const { app, BrowserWindow, Menu, dialog, shell, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');

// ── Log file ──────────────────────────────────────────────────────────────
const LOG_DIR = path.join(require('electron').app.getPath('userData'), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'app.log');
fs.mkdirSync(LOG_DIR, { recursive: true });
const LOG_MAX = 2 * 1024 * 1024; // rotasi 2MB

function logFile(line) {
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > LOG_MAX) {
      fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    }
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* log tidak boleh mematikan aplikasi */ }
}
// Semua console.* proses utama ikut tercatat
for (const k of ['log', 'warn', 'error']) {
  const orig = console[k].bind(console);
  console[k] = (...a) => { orig(...a); logFile(k.toUpperCase() + ' ' + a.map(x => (x && x.stack) || String(x)).join(' ')); };
}
process.on('uncaughtException', (e) => { logFile('UNCAUGHT ' + ((e && e.stack) || e)); dialog.showErrorBox('Error tak terduga', String((e && e.stack) || e)); });
process.on('unhandledRejection', (e) => logFile('UNHANDLED ' + ((e && e.stack) || e)));

// ── Konfigurasi tersimpan ─────────────────────────────────────────────────
const CFG_FILE = path.join(app.getPath('userData'), 'config.json');
const defaultCfg = { username: '', signKey: '', demo: true, port: 3000 };
let cfg = { ...defaultCfg };
try { cfg = { ...defaultCfg, ...JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')) }; } catch { /* pertama kali */ }
const saveCfg = () => { try { fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 2)); } catch (e) { logFile('saveCfg ' + e); } };

// ── Port: kalau 3000 dipakai (mis. OBS sudah memakai), cari port bebas ────
const portFree = (p) => new Promise((ok) => {
  const s = net.createServer();
  s.once('error', () => ok(false));
  s.once('listening', () => s.close(() => ok(true)));
  s.listen(p, '127.0.0.1');
});
async function pickPort(pref) {
  for (let p = pref; p < pref + 20; p++) if (await portFree(p)) return p;
  return 0; // biarkan OS memilih
}

// ── Server + TikTok ───────────────────────────────────────────────────────
let srv = null;
let tiktok = { ok: false, error: 'belum tersambung' };
let win = null;

// ── Auto-update (GitHub Releases publik) ──────────────────────────────────
// Hanya aktif di build ter-package; di mode dev dilewati.
let updateState = { status: 'idle' };
function setupUpdates() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { logFile('updater require: ' + e); return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => { updateState = { status: 'checking' }; buildMenu(); });
  autoUpdater.on('update-available', (i) => {
    updateState = { status: 'downloading', version: i.version, percent: 0 };
    logFile('update tersedia ' + i.version); buildMenu();
    dialog.showMessageBox(win, { type: 'info', message: `Pembaruan ${i.version} tersedia`, detail: 'Sedang diunduh di latar belakang. Aplikasi akan menawarkan restart setelah selesai.' });
  });
  autoUpdater.on('download-progress', (p) => {
    updateState.percent = Math.round(p.percent);
    win?.setProgressBar(p.percent / 100);
    buildMenu();
  });
  autoUpdater.on('update-not-available', () => { updateState = { status: 'latest' }; buildMenu(); logFile('sudah versi terbaru'); });
  autoUpdater.on('update-downloaded', async (i) => {
    updateState = { status: 'ready', version: i.version };
    win?.setProgressBar(-1); buildMenu(); logFile('update siap ' + i.version);
    const r = await dialog.showMessageBox(win, {
      type: 'info', buttons: ['Restart sekarang', 'Nanti'],
      defaultId: 0, cancelId: 1,
      message: `Pembaruan ${i.version} selesai diunduh`,
      detail: 'Restart untuk memakai versi baru. Kalau memilih "Nanti", pembaruan dipasang otomatis saat aplikasi ditutup.',
    });
    if (r.response === 0) { srv?.close(); autoUpdater.quitAndInstall(); }
  });
  autoUpdater.on('error', (e) => { updateState = { status: 'error', error: String(e && e.message || e) }; win?.setProgressBar(-1); buildMenu(); logFile('update error ' + e); });

  autoUpdater.checkForUpdates().catch((e) => logFile('checkForUpdates ' + e));
  // cek ulang tiap 3 jam selama aplikasi terbuka
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 3 * 60 * 60 * 1000);
}
const updaterMenuItems = () => {
  const s = updateState.status;
  return [
    { label: `Versi ${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    s === 'checking' && { label: 'Memeriksa pembaruan…', enabled: false },
    s === 'downloading' && { label: `Mengunduh ${updateState.version || ''}… ${updateState.percent || 0}%`, enabled: false },
    s === 'ready' && { label: `Pembaruan ${updateState.version} siap — restart`, click: () => { srv?.close(); require('electron-updater').autoUpdater.quitAndInstall(); } },
    s === 'latest' && { label: 'Sudah versi terbaru', enabled: false },
    s === 'error' && { label: 'Gagal cek pembaruan (lihat log)', enabled: false },
    !['checking', 'downloading', 'ready'].includes(s) && { label: 'Cek pembaruan sekarang', click: () => { const u = require('electron-updater').autoUpdater; u.checkForUpdates().catch((e) => logFile('manual check ' + e)); } },
  ].filter(Boolean);
};

// form pengaturan mengirim data lewat IPC ini (lihat electron/preload.cjs)
const { ipcMain } = require('electron');
ipcMain.on('bp:open-settings', () => openSettings());
ipcMain.on('bp:save-settings', (_e, payload) => { saveSettings(payload).catch((e) => logFile('saveSettings ' + ((e && e.stack) || e))); });

if (cfg.signKey) process.env.SIGN_API_KEY = cfg.signKey;

// server.js ESM -> import dinamis (CommonJS tidak bisa require ESM)
let startServer;
const loadServer = async () => {
  const { pathToFileURL } = require('node:url');
  ({ startServer } = await import(pathToFileURL(path.join(app.getAppPath(), 'server.js')).href));
};

async function start(port) {
  if (srv) { await srv.close(); srv = null; }
  tiktok = { ok: false, error: cfg.demo ? 'mode simulasi' : 'menghubungkan…' };
  srv = startServer({ port, user: cfg.demo ? null : (cfg.username || null), demo: cfg.demo });
  await srv.ready;
  // mode live: beri waktu connector connect sebelum status dikirim
  if (!cfg.demo) setTimeout(() => { if (srv) tiktok = srv.tiktok; pushStatus(); }, 6000);
}
function pushStatus() {
  win?.webContents.send('status', {
    demo: cfg.demo, url: srv?.url || '', username: cfg.username,
    tiktok, log: LOG_FILE,
  });
}

// ── Jendela ───────────────────────────────────────────────────────────────
function createWindow() {
  win = new BrowserWindow({
    width: 480, height: 900, minWidth: 360, minHeight: 640,
    backgroundColor: '#1b2333',
    title: 'Boarding Pass LIVE',
    webPreferences: {
      contextIsolation: true, nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  win.setMenuBarVisibility(false);
  // ?app=1 menyalakan bar kontrol di halaman; OBS memakai URL tanpa parameter ini
  win.loadURL(srv.url + '/?app=1');

  win.webContents.on('did-fail-load', (_e, code, desc, url) => logFile(`did-fail-load ${code} ${desc} ${url}`));
  win.webContents.on('render-process-gone', (_e, d) => { logFile('render-gone ' + JSON.stringify(d)); dialog.showErrorBox('Tampilan berhenti', 'Proses tampilan berhenti. Coba Ctrl+R atau buka ulang aplikasi.'); });
  win.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level >= 2) logFile(`RENDER[${level}] ${source}:${line} ${message}`);
  });

  win.webContents.on('before-input-event', (ev, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) win.webContents.openDevTools({ mode: 'detach' });
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) { win.webContents.reload(); ev.preventDefault(); }
  });
  return win;
}

// ── Ganti mode: simulasi <-> live (tanpa edit config manual) ──────────────
// Server tidak dimatikan (port tetap); sumber data diganti di tempat.
async function setMode(demo) {
  if (!srv) return;
  const r = await srv.switchMode({ demo, user: cfg.username || null });
  if (!r.ok) { openSettings(); return; }
  cfg.demo = demo;
  saveCfg();
  logFile(`mode -> ${demo ? 'DEMO' : 'LIVE'}`);
  buildMenu();
  win?.webContents.reload();
}

// Preload memanggil ini tepat sebelum tombol ON/OFF mengirim /api/mode:
// server memakai username dari config, jadi main harus menulisnya dulu (tanpa ini 409).
// Mode yang dipilih halaman; server baru dikonfirmasi sesudah config ditulis.
const pendingMode = { demo: null };
ipcMain.handle('bp:before-mode', (_e, { demo }) => {
  // Username TIDAK dihapus: mode live membutuhkannya lagi saat ON dinyalakan.
  cfg.demo = !!demo;
  saveCfg();
  buildMenu();
  pendingMode.demo = cfg.demo;
  logFile('tombol mode -> ' + (demo ? 'DEMO' : 'LIVE'));
  return { demo: cfg.demo, user: cfg.username || null, fromToggle: true };
});

// ── Form sambung TikTok (username + API key Euler Stream) ─────────────────
function openSettings() {
  if (settingsWin) { settingsWin.focus(); return; }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  settingsWin = new BrowserWindow({
    width: 460, height: 430, resizable: false, title: 'Sambung TikTok LIVE',
    parent: win, modal: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false,
    },
  });
  const html = `<!doctype html><meta charset="utf-8"><title>Sambung TikTok</title>
<style>
  body{margin:0;padding:18px 20px;font:14px/1.5 "Segoe UI",system-ui,sans-serif;background:#fff8ec;color:#25314a}
  h2{margin:0 0 4px;font-size:19px} p{margin:0 0 14px;color:#6d7a93;font-size:12px}
  label{display:block;font-weight:700;margin:10px 0 4px;font-size:12px;letter-spacing:.04em}
  input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #e6d6bf;border-radius:8px;font:inherit}
  .hint{font-size:11px;color:#6d7a93;margin-top:3px}
  .foot{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
  button{padding:8px 16px;border-radius:8px;border:0;font:inherit;font-weight:700;cursor:pointer}
  #go{background:#e4574a;color:#fff} #cancel{background:#eadbc5;color:#25314a}
  .note{background:#fff1c9;border-radius:8px;padding:8px 10px;font-size:12px;margin-top:12px}
</style>
<h2>Sambung TikTok LIVE</h2>
<p>Butuh akun TikTok yang sedang live dan API key dari Euler Stream.</p>
<label>Username TikTok</label>
<input id="u" placeholder="tanpa @, contoh: namaakun" value="${esc(cfg.username || '')}">
<label>API Key Euler Stream</label>
<input id="k" type="password" placeholder="tempel API key di sini" value="${esc(cfg.signKey || '')}">
<div class="hint">Daftar di eulerstream.com. Key disimpan lokal di komputer ini.</div>
<div class="note">Jangan pernah memasukkan password TikTok. Aplikasi hanya butuh username + API key.</div>
<div class="foot"><button id="cancel">Batal</button><button id="go">Simpan &amp; Sambung</button></div>
<script>
  const send = (ok) => window.bp.submit({ username: document.getElementById('u').value.trim().replace(/^@/, ''), signKey: document.getElementById('k').value.trim(), ok });
  document.getElementById('go').onclick = () => send(true);
  document.getElementById('cancel').onclick = () => send(false);
  document.getElementById('k').onkeydown = (e) => { if (e.key === 'Enter') send(true); };
</script>`;
  settingsWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  settingsWin.on('closed', () => { settingsWin = null; });
}
let settingsWin = null;

async function saveSettings({ username, signKey, ok }) {
  if (!ok) { settingsWin?.close(); return; }
  settingsWin?.close();
  if (!username) { dialog.showMessageBox(win, { type: 'warning', message: 'Username TikTok belum diisi.' }); return; }
  cfg.username = username;
  cfg.signKey = signKey;
  cfg.demo = false;
  saveCfg();
  if (!signKey) {
    await dialog.showMessageBox(win, {
      type: 'info',
      message: 'Username disimpan, tapi API key kosong.',
      detail: 'Tanpa API key Euler Stream, TikTok akan menolak koneksi (Failed to retrieve Room ID).\n\nLayar akan menampilkan label TIDAK TERSAMBUNG sampai key diisi.',
    });
  }
  await setMode(false);
  win?.webContents.reload();
}

// ── Menu (dipakai toolbar & shortcut) ─────────────────────────────────────
function buildMenu() {
  const m = Menu.buildFromTemplate([
    { label: 'Aplikasi', submenu: [
      { label: 'Sambung TikTok LIVE…', accelerator: 'Ctrl+L', click: openSettings },
      { type: 'separator' },
      { label: 'Buka website lokal di browser', click: () => shell.openExternal(srv?.url || 'http://localhost:3000') },
      { label: 'Salin link OBS', click: () => { clipboard.writeText(srv?.url || ''); } },
      { label: 'Buka folder log', click: () => shell.openPath(LOG_DIR) },
      { type: 'separator' },
      ...updaterMenuItems(),
      { type: 'separator' },
      { label: 'Keluar', role: 'quit' },
    ] },
    { label: 'Mode', id: 'mode', submenu: [
      { label: 'Simulasi (viewer palsu)', type: 'radio', checked: !!cfg.demo, click: () => setMode(true) },
      { label: 'Live TikTok', type: 'radio', checked: !cfg.demo, click: () => { if (cfg.username) setMode(false); else openSettings(); } },
    ] },
    { label: 'Cari bug', submenu: [
      { label: 'DevTools (Ctrl+Shift+I)', accelerator: 'Ctrl+Shift+I', click: () => win.webContents.openDevTools({ mode: 'detach' }) },
      { label: 'Reload tampilan (F5)', click: () => win.webContents.reload() },
      { label: 'Test Join (viewer palsu)', click: () => fetch(srv.url + '/api/debug', { method: 'POST', body: JSON.stringify({ name: 'Tester ' + Math.floor(Math.random() * 99) }) }) },
      { label: 'Test Gift 60 diamond', click: () => fetch(srv.url + '/api/debug', { method: 'POST', body: JSON.stringify({ name: 'Tester', gift: 60 }) }) },
      { label: 'Test Gift 520 diamond (pilot)', click: () => fetch(srv.url + '/api/debug', { method: 'POST', body: JSON.stringify({ name: 'Tester', gift: 520 }) }) },
    ] },
  ]);
  Menu.setApplicationMenu(m);
}

// ── Instance tunggal ──────────────────────────────────────────────────────
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
  app.whenReady().then(async () => {
    await loadServer();
    const port = await pickPort(Number(cfg.port) || 3000);
    cfg.port = port;
    saveCfg();
    await start(port);
    setupUpdates();
    logFile(`start port=${port} demo=${cfg.demo} user=${cfg.username || '-'}`);
    if (process.env.BP_DEBUG_PORT) app.commandLine.appendSwitch('remote-debugging-port', process.env.BP_DEBUG_PORT);
    createWindow();
    buildMenu();
    win.webContents.on('did-finish-load', pushStatus);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  // Jendela pengaturan (modal) bisa ikut tertutup duluan; jangan keluar selama jendela utama masih ada.
  app.on('window-all-closed', () => { if (win && !win.isDestroyed()) return; try { srv?.close(); } catch {} app.quit(); });
}
