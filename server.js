// Boarding Pass LIVE — server
// TikTok LIVE -> state -> browser (OBS / HP / app) via WebSocket.
//
// Modes:
//   node server.js --demo                 viewer simulasi
//   node server.js --user @username       TikTok LIVE asli
//   node server.js --port 3100            ganti port
//
// Aturan kelas (kumulatif per sesi, tier tertinggi menang):
//   0 gift            -> EKONOMI
//   gift >= 1         -> BISNIS
//   coin >= 100       -> KRU KABIN
//   coin >= 500       -> PILOT / CO-PILOT

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// App (Electron) mengirim PORT lewat env; jalur CLI tetap bekerja.
export function startServer({ port = Number(process.env.PORT || 3000), user = null, demo = false } = {}) {
  const PORT = port;
  let FLIGHT = {
    code: process.env.FLIGHT || 'SL 753',
    gate: process.env.GATE || 'A8',
    dest: process.env.DEST || 'SEOUL',
    cap: Number(process.env.CAPACITY || 50),
  };
  // Rotasi kota tujuan tiap penerbangan selesai.
  const ROUTES = (process.env.DEST_LIST || 'SEOUL,JAKARTA,TOKYO,DUBAI,SINGAPORE,BANGKOK')
    .split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  let routeIdx = Math.max(0, ROUTES.indexOf(FLIGHT.dest));

  // Siklus: boarding -> (penuh) boardingFull -> takeoff -> reset & tujuan baru.
  // boardingFull = "BOARDING" (semua jalan naik ke pesawat), takeoff = pesawat terbang.
  const BOARDING_MS = Number(process.env.BOARDING_MS || 12000);
  const TAKEOFF_MS = Number(process.env.TAKEOFF_MS || 9000);
  let phase = 'boarding';   // boarding | full | takeoff
  let phaseUntil = 0;       // waktu (ms) fase full berakhir
  let flightNo = 0;
  let cycleTimer = null;

  // Pilot & co-pilot hanya 2 orang; kelebihannya turun jadi KRU KABIN.
  const MAX_PILOT = 2;
  // Terapkan batas ke semua pemain (dipanggil sebelum membaca tier)
  function enforcePilotCap() {
    const pilots = [...players.values()]
      .filter((p) => tierFor(p.diamonds, p.gifts).key === 'pilot')
      .sort((a, b) => b.diamonds - a.diamonds || a.joinedAt - b.joinedAt);
    pilots.forEach((p, i) => { p.tier = i < MAX_PILOT ? 'pilot' : 'crew'; });
    for (const p of players.values()) {
      const want = tierFor(p.diamonds, p.gifts).key;
      if (want !== 'pilot') p.tier = want;
    }
  }

  // ─── Tier ────────────────────────────────────────────────────────────────
  const TIERS = [
    { key: 'pilot',   min: 500, label: 'PILOT / CO-PILOT', short: 'PILOT', icon: '✈' },
    { key: 'crew',    min: 100, label: 'KRU KABIN',        short: 'KABIN', icon: '🍹' },
    { key: 'bisnis',  min: 1,   label: 'BISNIS',           short: 'BIZ',   icon: '🥂' },
    { key: 'ekonomi', min: 0,   label: 'EKONOMI',          short: 'ECO',   icon: '🧳' },
  ];
  const isDemo = () => demoMode;
  const tierFor = (diamonds, gifts) => {
    if (diamonds >= 500) return TIERS[0];
    if (diamonds >= 100) return TIERS[1];
    if (gifts > 0) return TIERS[2];
    return TIERS[3];
  };

  // ─── State ───────────────────────────────────────────────────────────────
  const players = new Map();
  const seatSeq = { pilot: 0, crew: 0, bisnis: 0, ekonomi: 0 };
  const seatLetters = 'ABCDEF';
  const seatFor = (tier) => {
    const i = seatSeq[tier]++;
    return `${Math.floor(i / 6) + 1}${seatLetters[i % 6]}`;
  };

  function upsertViewer({ id, name, avatar }) {
    const key = String(id);
    let p = players.get(key);
    if (!p) {
      p = {
        id: key, name: name || 'Guest',
        avatar: avatar || '', seat: '',
        coins: 0, gifts: 0, diamonds: 0, tier: 'ekonomi',
        joinedAt: Date.now(), promotedAt: 0,
      };
      players.set(key, p);
    } else {
      if (name) p.name = name;
      if (avatar) p.avatar = avatar;
    }
    return p;
  }

  function addGift({ id, name, avatar, diamond, repeat, price }) {
    if (phase !== 'boarding') return { player: players.get(String(id)) || { id, name, coins: 0 }, promoted: false, tier: TIERS[3], ignored: true };
    const p = upsertViewer({ id, name, avatar });
    const before = tierFor(p.diamonds, p.gifts).key;
    const n = Math.max(1, Number(repeat) || 1);
    p.coins += Number(price) || diamond * n;
    p.gifts += n;
    p.diamonds = (p.diamonds || 0) + diamond * n;
    const after = tierFor(p.diamonds, p.gifts); // tier dari diamond, bukan harga
    p.tier = after.key;
    if (before !== after.key && !p.seat) p.seat = seatFor(after.key);
    const promoted = before !== after.key;
    if (promoted) p.promotedAt = Date.now();
    enforcePilotCap();
    return { player: p, promoted, tier: TIERS.find((t) => t.key === p.tier) };
  }

  function gameState() {
    enforcePilotCap();
    const counts = { pilot: 0, crew: 0, bisnis: 0, ekonomi: 0 };
    let coins = 0;
    for (const p of players.values()) { counts[p.tier]++; coins += p.coins; }
    return {
      mode: isDemo() ? 'DEMO' : (user ? 'LIVE' : 'STANDBY'),
      phase, flightNo,
      phaseLeft: phase === 'full' ? Math.max(0, phaseUntil - Date.now()) : 0,
      // status koneksi TikTok untuk bar kontrol di jendela aplikasi
      tiktok: isDemo() ? null : { ok: !!tiktok.ok, user: user ? String(user).replace(/^@/, '') : '', error: tiktok.ok ? '' : (tiktok.error || 'menghubungkan…') },
      flight: FLIGHT,
      tiers: TIERS,
      counts,
      totalCoins: coins,
      boarded: players.size,
      // key: id demo berulang (demo-<slot>) -> tambah join time supaya tiap viewer unik
      players: [...players.values()].sort((a, b) => b.coins - a.coins || a.joinedAt - b.joinedAt)
        .map((p) => ({ ...p, key: p.id + ':' + p.joinedAt })),
    };
  }

  // ─── Avatar proxy ────────────────────────────────────────────────────────
  // TikTok menolak hotlink: gambar 404/403 bila Referer bukan tiktok.com,
  // dan URL-nya sering kedaluwarsa (x-expires). Jadi semua avatar lewat
  // /avatar?u=... supaya browser tidak pernah memuat langsung dari CDN.
  const avatarCache = new Map(); // key -> { buf, type, at }
  const AVATAR_TTL = 1000 * 60 * 60; // 1 jam

  function originOf(url) {
    try { return new URL(url).origin; } catch { return ''; }
  }

  async function fetchAvatar(url) {
    const key = crypto.createHash('sha1').update(url).digest('hex');
    const hit = avatarCache.get(key);
    if (hit && Date.now() - hit.at < AVATAR_TTL) return hit;

    // Hanya host CDN/akun TikTok yang boleh di-proxy (cegah proxy terbuka).
    const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    const allowed = /(^|\.)(tiktokcdn(-us|-eu|-com)?\.com|tiktokv\.com|ibyteimg\.com|tiktokcdn\.net|byteoversea\.com|byteimg\.com|randomuser\.me)$/;
    if (!allowed.test(host)) {
      throw new Error('host tidak diizinkan: ' + host);
    }

    const res = await fetch(url, {
      headers: {
        // Referer & UA yang sama dipakai halaman web TikTok -> CDN menerima.
        'referer': 'https://www.tiktok.com/',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
        'accept': 'image/avif,image/webp,image/png,image/jpeg,*/*',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('cdn ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    const entry = { buf, type: res.headers.get('content-type') || 'image/jpeg', at: Date.now() };
    avatarCache.set(key, entry);
    // batasi cache supaya app tidak membengkak setelah live panjang
    if (avatarCache.size > 800) avatarCache.delete(avatarCache.keys().next().value);
    return entry;
  }

  // ─── HTTP ─────────────────────────────────────────────────────────────────
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
      return;
    }
    if (url.pathname === '/api/state') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(gameState()));
      return;
    }
    if (url.pathname === '/avatar') {
      const target = url.searchParams.get('u');
      if (!target) { res.writeHead(400); res.end('missing u'); return; }
      try {
        const { buf, type } = await fetchAvatar(target);
        res.writeHead(200, {
          'content-type': type,
          'cache-control': 'public, max-age=3600',
          'access-control-allow-origin': '*',
        });
        res.end(buf);
      } catch (e) {
        res.writeHead(502, { 'content-type': 'text/plain' });
        res.end('avatar gagal: ' + e.message);
      }
      return;
    }
    // Alat uji/cari bug: simulasi join/gift dari terminal tanpa TikTok.
    //   POST /api/debug {"name":"Rina","gift":5}   (atau ?name=&gift= di GET)
    if (url.pathname === '/api/debug') {
      const q = url.searchParams;
      let body = {};
      if (req.method === 'POST') {
        const raw = await new Promise((ok) => { let b = ''; req.on('data', (c) => b += c); req.on('end', () => ok(b)); });
        try { body = JSON.parse(raw || '{}'); } catch {}
      }
      const name = body.name || q.get('name') || 'Tester';
      const id = body.id || q.get('id') || name.toLowerCase();
      const gift = Number(body.gift ?? q.get('gift') ?? 0);
      const avatar = body.avatar || q.get('avatar') || players.get(String(id))?.avatar || DEMO_AVATARS[Math.floor(Math.random() * DEMO_AVATARS.length)];
      const p = upsertViewer({ id, name, avatar });
      if (!p.seat) p.seat = seatFor(p.tier);
      pushJoin(p);
      if (gift > 0) pushGift(addGift({ id, name, avatar, diamond: gift, repeat: 1, price: gift * 100 }), 'Debug', 1);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, player: p }));
      return;
    }
    // Ganti mode dari tombol ON/OFF di jendela aplikasi.
    //   POST /api/mode {"demo":true|false, "user":"namaakun"}
    if (url.pathname === '/api/mode' && req.method === 'POST') {
      const raw = await new Promise((ok) => { let b = ''; req.on('data', (c) => b += c); req.on('end', () => ok(b)); });
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch {}
      const toDemo = body.demo !== false;
      // username dari body, jika tidak ada pakai username sesi berjalan
      const toUser = String(body.user || user || '').replace(/^@/, '') || null;
      // token CSRF sederhana: hanya izinkan dari origin lokal
      const origin = req.headers.origin || '';
      if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        res.writeHead(403); res.end('forbidden'); return;
      }
      const r = modeSwitch ? await modeSwitch({ demo: toDemo, user: toUser }) : { ok: false, error: 'server lama' };
      res.writeHead(r.ok ? 200 : 409, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(r));
      return;
    }
    if (url.pathname === '/api/shutdown') {
      res.writeHead(200); res.end('bye');
      setTimeout(() => process.exit(0), 100);
      return;
    }
    res.writeHead(404); res.end('not found');
  });

  const wss = new WebSocketServer({ server });
  const clients = new Set();
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'snapshot', state: gameState() }));
    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  const broadcast = (msg) => {
    const payload = JSON.stringify(msg);
    for (const ws of clients) if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  };
  const pushJoin = (p) => {
    broadcast({ type: 'join', player: p, tier: tierFor(p.diamonds, p.gifts) });
    afterChange();
  };
  const pushGift = (res, giftName, repeat) => {
    broadcast({ type: 'gift', player: res.player, tier: res.tier, promoted: res.promoted, giftName, repeat });
    afterChange();
  };
  const afterChange = () => {
    broadcast({ type: 'snapshot', state: gameState() });
    checkFull();
  };

  // ── Siklus penerbangan ──────────────────────────────────────────────────
  // Satu siklus hanya boleh berjalan sekali (join/gift paralel bisa masuk bersamaan).
  let cycleBusy = false;
  function checkFull() {
    if (cycleBusy || phase !== 'boarding' || players.size < FLIGHT.cap) return;
    cycleBusy = true;
    phase = 'full';
    phaseUntil = Date.now() + BOARDING_MS;
    console.log('[flight] ' + FLIGHT.code + ' penuh (' + players.size + ') -> BOARDING');
    broadcast({ type: 'phase', phase, ms: BOARDING_MS, flightNo });
    broadcast({ type: 'snapshot', state: gameState() });
    clearTimeout(cycleTimer);
    cycleTimer = setTimeout(depart, BOARDING_MS);
  }
  function depart() {
    if (phase !== 'full') return;
    phase = 'takeoff';
    broadcast({ type: 'phase', phase: 'takeoff', ms: TAKEOFF_MS, flightNo, dest: FLIGHT.dest });
    broadcast({ type: 'snapshot', state: gameState() });
    clearTimeout(cycleTimer);
    cycleTimer = setTimeout(resetFlight, TAKEOFF_MS);
  }
  function resetFlight() {
    // kembali ke nol: penumpang lama sudah berangkat
    players.clear();
    phase = 'boarding';
    for (const k of Object.keys(seatSeq)) seatSeq[k] = 0;
    flightNo++;
    routeIdx = (routeIdx + 1) % ROUTES.length;
    const dest = ROUTES[routeIdx] || FLIGHT.dest;
    FLIGHT = { ...FLIGHT, dest, code: 'SL ' + (700 + ((flightNo * 37) % 280)) };
    phase = 'boarding';
    phaseUntil = 0;
    cycleBusy = false;
    console.log('[flight] reset -> ' + FLIGHT.code + ' ke ' + dest);
    broadcast({ type: 'phase', phase: 'boarding', flightNo, flight: FLIGHT });
    broadcast({ type: 'snapshot', state: gameState() });
    checkFull();
  }

  // ─── Demo source ─────────────────────────────────────────────────────────
  // Foto wajah asli (bukan inisial) supaya pratinjau sama dengan live.
  // randomuser.me potret ini stabil di CDN & tidak butuh Referer TikTok.
  // Format: /portraits/men|women/<n>.jpg — campur supaya terasa seperti penonton nyata.
  const DEMO_AVATARS = Array.from({ length: 20 }, (_, i) => {
    const gender = i % 2 ? 'men' : 'women';
    const n = 10 + ((i * 13) % 80);
    return `https://randomuser.me/api/portraits/${gender}/${n}.jpg`;
  });
  const demoAvatars = (id) => DEMO_AVATARS[Math.abs(id) % DEMO_AVATARS.length];

  function startDemo() {
    const names = ['Rina', 'Bagas', 'Sinta', 'Dito', 'Ayu', 'Fajar', 'Nadia', 'Yoga', 'Mira', 'Kenzo', 'Laras', 'Bimo'];
    let i = 0;
    let timer = null;
    const tick = () => {
      const slot = i % 20;
      const id = 'demo-' + slot;
      const name = names[slot % names.length] + (slot >= names.length ? ' ' + (Math.floor(slot / names.length) + 1) : '');
      const avatar = demoAvatars(slot);
      if (phase === 'takeoff') { timer = setTimeout(tick, 700); return; } // penuh/terbang: tunda
      const r = Math.random();
      const existing = players.get(id);
      const remaining = FLIGHT.cap - players.size;
      const fillBias = remaining <= 12 ? 0.8 : 0.42;
      if (r < fillBias || !existing) {
        const p = upsertViewer({ id, name, avatar });
        if (!p.seat) p.seat = seatFor(p.tier);
        pushJoin(p);
      } else {
        let diamond, gift;
        if (r < 0.86) { diamond = 1 + Math.floor(Math.random() * 9); gift = 'Rose'; }
        else if (r < 0.97) { diamond = 40 + Math.floor(Math.random() * 90); gift = 'Drama Queen'; }
        else { diamond = 400 + Math.floor(Math.random() * 300); gift = 'Rocket'; }
        const res = addGift({ id, name, avatar, diamond, repeat: 1 });
        pushGift(res, gift, 1);
      }
      i++;
      const gap = FLIGHT.cap - players.size <= 12 ? 350 + Math.random() * 500 : 900 + Math.random() * 1600;
      timer = setTimeout(tick, gap);
    };
    tick();
    return () => clearTimeout(timer);
  }

  // ─── TikTok source ───────────────────────────────────────────────────────
  async function startTikTok(uniqueId) {
    let TikTokLiveConnection;
    try {
      ({ TikTokLiveConnection } = await import('tiktok-live-connector'));
    } catch {
      return { ok: false, error: 'tiktok-live-connector belum terpasang. Jalankan npm install.' };
    }

    const conn = new TikTokLiveConnection(uniqueId.replace(/^@/, ''), {
      processInitialData: false,
      enableExtendedGiftInfo: true,
    });

    const userOf = (d) => ({
      id: d.user?.id || d.userId || 'anon',
      name: d.user?.nickname || d.user?.displayId || 'Guest',
      // urutan kualitas: Large > Medium > Thumb. URL mentah; client lewat /avatar.
      avatar: d.user?.avatarLarge?.urlList?.[0]
           || d.user?.avatarMedium?.urlList?.[0]
           || d.user?.avatarThumb?.urlList?.[0] || '',
    });

    conn.on('member', (d) => {
      if (d.action && d.action !== 1 && d.action !== 3) return;
      const p = upsertViewer(userOf(d));
      if (!p.seat) p.seat = seatFor(p.tier);
      pushJoin(p);
    });

    conn.on('gift', (d) => {
      if (!d.repeatEnd) return; // combo: hanya akhir yang dibayar
      // Coin = nilai gift asli di TikTok (diamond × 100), bucket = jumlah diamond
      // (dipakai tier "gift ≥ 1"). Diamond di-clamp >= 1 supaya tak ada gift lunak.
      const diamond = Math.max(1, Number(d.gift?.diamondCount) || 1);
      const repeat = Math.max(1, Number(d.repeatCount) || 1);
      const res = addGift({
        ...userOf(d),
        diamond: diamond * repeat,
        repeat: 1,
        price: diamond * repeat * 100,
      });
      pushGift(res, d.gift?.name || 'Gift', d.repeatCount || 1);
    });

    conn.on('disconnected', () => console.log('[tiktok] terputus'));
    conn.on('error', (e) => console.log('[tiktok] error:', e?.message || e));

    try {
      const st = await conn.connect();
      console.log(`[tiktok] tersambung @${uniqueId} roomId ${st.roomId}`);
      return { ok: true, roomId: st.roomId, conn };
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    }
  }

  let stopDemo = null;
  let tiktok = { ok: false, error: 'menunggu' };
  // referensi milik startServer (demo/user bisa berubah saat ganti mode)
  let modeSwitch = null; // dipakai route /api/mode
  let demoMode = demo;

  // ready: resolve setelah port benar-benar LISTENING / close selesai.
  // Penting untuk app desktop: cek "port kosong" lalu listen harus berurutan.
  const ready = new Promise((ok, bad) => {
    server.once('error', bad);
    server.listen(PORT, () => {
      server.off('error', bad);
      const p = server.address().port;
      console.log(`[server] http://localhost:${p}`);
      if (isDemo()) stopDemo = startDemo();
      else if (user) startTikTok(user).then((r) => { tiktok = r; });
      ok();
    });
  });
  ready.catch((e) => console.error('[server] listen gagal:', e.message));

  // Ganti mode TANPA mematikan server/port: sumber data diganti in-place,
  // state dikosongkan, lalu client reload halaman. (TikTok memakai socket
  // panjang di HTTPS server, jadi tidak bisa restart server di tengah request.)
  async function switchMode({ demo: toDemo, user: toUser = user, signKey }) {
    if (toDemo && !demo) { /* demo tidak butuh username */ }
    if (!toDemo && !toUser) return { ok: false, needsSettings: true };

    // 1. matikan sumber lama
    if (stopDemo) { stopDemo(); stopDemo = null; }
    try { tiktok?.conn?.disconnect?.(); } catch {}
    tiktok = { ok: false, error: 'menunggu' };

    // 2. kosongkan state (viewer dari sesi lama tidak boleh tersisa)
    clearTimeout(cycleTimer);
    phase = 'boarding'; phaseUntil = 0;
    players.clear();
    for (const k of Object.keys(seatSeq)) seatSeq[k] = 0;

    // 3. nyalakan sumber baru
    demoMode = !!toDemo;
    user = toUser || null;
    if (demoMode) {
      stopDemo = startDemo();
      console.log('[server] mode -> DEMO');
    } else {
      startTikTok(user).then((r) => { tiktok = r; console.log('[server] mode -> LIVE', r.ok ? 'ok' : r.error); });
      console.log('[server] mode -> LIVE @' + user);
    }
    broadcast({ type: 'snapshot', state: gameState() });
    return { ok: true, mode: demoMode ? 'DEMO' : 'LIVE' };
  }

  const api = {
    ready,
    get port() { return server.address()?.port || PORT; },
    get url() { return `http://localhost:${this.port}`; },
    get tiktok() { return tiktok; },
    switchMode,
    close() {
      return new Promise((ok) => {
        if (stopDemo) stopDemo();
        clearTimeout(cycleTimer);
        try { tiktok.conn?.disconnect?.(); } catch {}
        for (const ws of clients) ws.terminate();
        wss.close();
        server.close(() => ok());
      });
    },
  };
  modeSwitch = switchMode;
  return api;
}

// ─── CLI mode: node server.js --demo | --user @nama | --port 3000 ─────────
const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  const args = process.argv.slice(2);
  const userIdx = args.indexOf('--user');
  const portIdx = args.indexOf('--port');
  const demo = args.includes('--demo') || process.env.DEMO === '1';
  const user = userIdx > -1 ? args[userIdx + 1] : (process.env.USERNAME || null);
  const port = portIdx > -1 ? Number(args[portIdx + 1]) : Number(process.env.PORT || 3000);
  if (!demo && !user) {
    console.log('  Tidak ada username TikTok. Jalankan: node server.js --user @nama  atau  node server.js --demo');
    process.exit(1);
  }
  startServer({ port, user, demo }).ready.catch(() => process.exit(1));
}
