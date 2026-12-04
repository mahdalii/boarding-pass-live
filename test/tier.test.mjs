import { startServer } from '../server.js';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const srv = startServer({ port: 3109 });
await new Promise(r => setTimeout(r, 300));
const S = 'http://localhost:3109';
const seed = async (name, gift) => (await (await fetch(S + '/api/debug', { method: 'POST', body: JSON.stringify({ name, gift }) })).json()).player;
const get = async (name) => (await (await fetch(S + '/api/state')).json()).players.find(p => p.name === name);

let p = await seed('Rina');
ok(p.tier === 'ekonomi', 'join tanpa gift -> ekonomi');
p = await seed('Budi', 1);
ok(p.tier === 'bisnis' && p.coins === 100, 'gift 1 diamond -> bisnis, coin 100');
p = await seed('Sari', 100);
ok(p.tier === 'crew', 'diamond 100 -> kru kabin');
p = await seed('Joko', 499);
ok(p.tier === 'crew', 'diamond 499 -> kru (belum pilot)');
p = await seed('Joko', 1);
ok(p.tier === 'pilot', 'diamond 500 (kumulatif) -> pilot');
p = await seed('Joko', 1);
ok(p.tier === 'pilot', 'tier turun tidak terjadi, kursi tetap 1A');

const st = await (await fetch(S + '/api/state')).json();
ok(st.boarded === 4, 'boarded = jumlah viewer');
ok(st.counts.ekonomi === 1 && st.counts.bisnis === 1 && st.counts.crew === 1 && st.counts.pilot === 1, 'counts per tier ' + JSON.stringify(st.counts));

// avatar proxy: host asing ditolak
let r = await fetch(S + '/avatar?u=' + encodeURIComponent('https://evil.com/x.jpg'));
ok(r.status === 502, 'avatar host asing ditolak (' + r.status + ')');
r = await fetch(S + '/avatar?u=' + encodeURIComponent('https://randomuser.me/api/portraits/men/23.jpg'));
ok(r.status === 200 && (r.headers.get('content-type') || '').startsWith('image/'), 'avatar demo dimuat (' + r.status + ')');

srv.close();
process.exit();
