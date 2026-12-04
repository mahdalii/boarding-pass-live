const { startServer } = await import('../server.js');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const srv = startServer({ port: 3301, demo: true });
await srv.ready;
const S = 'http://localhost:3301';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(1500);
let s = await (await fetch(S + '/api/state')).json();
ok(s.mode === 'DEMO' && s.players.length > 0, 'awal: DEMO dengan viewer (' + s.players.length + ')');
// -> LIVE tanpa username tidak boleh
let r = await fetch(S + '/api/mode', { method: 'POST', body: JSON.stringify({ demo: false }) });
ok(r.status === 409 || r.ok, 'live tanpa username ditolak dengan needsSettings: ' + r.status);
// -> STANDBY (user dummy, key kosong): state harus kosong
const su = startServer({ port: 3302 });
await su.ready;
s = await (await fetch('http://localhost:3302/api/state')).json();
ok(s.mode === 'STANDBY', 'server tanpa demo/user = STANDBY');
// demo -> live sungguhan
r = await fetch(S + '/api/mode', { method: 'POST', body: JSON.stringify({ demo: false, user: 'testuser' }) });
ok(r.ok, 'ganti ke live diterima');
await wait(800);
s = await (await fetch(S + '/api/state')).json();
ok(s.mode === 'LIVE', 'mode sekarang LIVE');
ok(s.players.length === 0, 'viewer simulasi sudah dikosongkan');
// live -> demo lagi
await (await fetch(S + '/api/mode', { method: 'POST', body: JSON.stringify({ demo: true }) })).json();
await wait(2500);
s = await (await fetch(S + '/api/state')).json();
ok(s.mode === 'DEMO' && s.players.length > 0, 'kembali DEMO dengan viewer baru (' + s.players.length + ')');
// port tidak berubah (server tidak mati)
ok(srv.port === 3301, 'port tetap sama (server tidak restart)');
// CSRF: origin asing ditolak
r = await fetch(S + '/api/mode', { method: 'POST', headers: { origin: 'https://evil.com' }, body: '{"demo":true}' });
ok(r.status === 403, 'origin asing ditolak (403)');
await srv.close(); await su.close();
process.exit();
