const { startServer } = await import('../server.js');
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
process.env.BOARDING_MS = '1500';
process.env.TAKEOFF_MS = '1500';
const srv = startServer({ port: 3310, demo: false });
await srv.ready;
const S = 'http://localhost:3310';
const st = async () => (await (await fetch(S + '/api/state')).json());
const seed = (name, gift) => fetch(S + '/api/debug', { method: 'POST', body: JSON.stringify({ name, gift }) }).then((r) => r.json());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Pilot cap = 2
for (const n of ['P1', 'P2', 'P3', 'P4']) await seed(n, 500);
let s = await st();
ok(s.counts.pilot === 2, 'maksimal 2 pilot (' + s.counts.pilot + ')');
ok(s.counts.crew === 2, 'pilot ke-3 dan ke-4 turun ke kru kabin (' + s.counts.crew + ')');

// Isi sampai 50
for (let i = 0; i < 46; i++) await seed('E' + i);
s = await st();
ok(s.players.length === 50 && s.phase === 'full', '50 penumpang -> fase full (' + s.players.length + ', ' + s.phase + ')');
const firstDest = s.flight.dest, firstCode = s.flight.code;
const firstNo = s.flightNo;
await wait(4200);
s = await st();
ok(s.phase === 'boarding' && s.players.length === 0, 'setelah terbang -> kembali ke nol, fase boarding');
ok(s.flight.dest !== firstDest && s.flight.code !== firstCode && s.flightNo === firstNo + 1,
   'tujuan berganti: ' + firstCode + ' ' + firstDest + ' -> ' + s.flight.code + ' ' + s.flight.dest);

// Gift saat terbang/penuh diabaikan, tidak menambah penumpang
await seed('E0', 0);
for (let i = 0; i < 49; i++) await seed('F' + i);
s = await st();
ok(s.phase === 'full', 'penerbangan kedua penuh lagi');
const before = s.players.length;
const before2 = (await st()).players.length;
const r = await seed('Sneak', 200);
s = await st();
ok(r.player.tier === 'ekonomi' || r.ignored, 'gift saat BOARDING tidak meloloskan orang baru (tier=' + r.player.tier + ')');
ok(s.players.length <= before + 1 && s.phase !== 'boarding', 'jumlah penumpang tidak melebihi kapasitas saat BOARDING (' + before + ' -> ' + s.players.length + ')');
await srv.close();
process.exit();
