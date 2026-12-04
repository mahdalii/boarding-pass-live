// Launcher dev: kadang variabel ELECTRON_RUN_AS_NODE=1 terbawa dari terminal,
// membuat Electron berjalan sebagai Node. Hapus dulu lalu jalankan binariesnya.
// Argumen pertama ke electron.exe harus path app ('.'), argumen Chromium menyusul.
delete process.env.ELECTRON_RUN_AS_NODE;
const { spawn } = require('node:child_process');
const electron = require('electron'); // path ke electron.exe
const args = ['.', ...process.argv.slice(2)];
const child = spawn(electron, args, { stdio: 'inherit' });
child.on('close', (code) => process.exit(code ?? 0));
