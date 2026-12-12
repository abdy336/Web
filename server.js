// NOX HLS proxy (Render / Node 18+). Ulanyş: https://ADYŇYZ.onrender.com/?u=<link>
// Barlag: ...?u=<link>&debug=1  (serweriň jogabyny tekst görnüşinde görkezýär)
// Render > Environment: ALLOW=storage3.storagedomain.cfd (diňe şu hostlara rugsat), REFERER=https://sahypa.com/ (gerek bolsa)
const http = require('http');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const PORT = process.env.PORT || 3000;
const ALLOW = (process.env.ALLOW || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const REFERER = process.env.REFERER || '';
const TIKWM = process.env.TIKWM_BASE || 'https://www.tikwm.com';
const BUILTIN_OK = h => /(^|\.)tikwm\.com$/.test(h) || /(tiktokcdn|tiktokv|byteoversea|muscdn|ibytedtos|tiktok)\./.test(h);
const hostOk = h => !ALLOW.length || ALLOW.includes(h) || BUILTIN_OK(h);
const cache = new Map();            // /tt jogaplary 10 min
let lastCall = 0;                   // tikwm: sekuntda 1 haýyş
const throttle = async () => { const w = Math.max(0, lastCall + 1100 - Date.now()); lastCall = Date.now() + w; if (w) await new Promise(r => setTimeout(r, w)); };
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Expose-Headers': '*'
};

function sniff(b) {
  if (b.length >= 8 && b.slice(4, 8).toString() === 'ftyp') return 'video/mp4';
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  if (b.length >= 1 && b[0] === 0x47) return 'video/mp2t';
  return '';
}
const isPlaylist = b => b.slice(0, 16).toString('utf8').replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U');
const send = (res, code, headers, body) => { res.writeHead(code, { ...CORS, ...headers }); res.end(body); };

// ---- /mux?v=<wideo>&a=<ses> : wideo + ses faýlyny ffmpeg bilen bir MP4-e birleşdirýär (kodlamasyz, ýeňil) ----
let muxBusy = 0;
const MUX_MAX = Number(process.env.MUX_MAX || 1);
function mux(req, res, me) {
  const v = me.searchParams.get('v') || '', a = me.searchParams.get('a') || '';
  const nm = (me.searchParams.get('n') || 'film').replace(/[^\w\-. ]+/g, '_').slice(0, 80);
  const text = (code, t) => send(res, code, { 'Content-Type': 'text/plain; charset=utf-8' }, t);
  if (!/^https?:\/\//i.test(v) || !/^https?:\/\//i.test(a)) return text(400, 'v we a parametrleri gerek');
  try { if (!hostOk(new URL(v).hostname.toLowerCase()) || !hostOk(new URL(a).hostname.toLowerCase())) return text(403, 'bu host rugsat edilmedi'); }
  catch (e) { return text(400, 'ýalňyş link'); }
  if (muxBusy >= MUX_MAX) return text(429, 'Serwer meşgul (başga birleşdirme işleýär). Birnäçe minutdan synanyşyň.');
  muxBusy++;
  let ff = null, finished = false, killedByClient = false;
  const hdr = REFERER ? ['-headers', 'Referer: ' + REFERER + '\r\n'] : [];
  // HLS: ffmpeg 6/7 tanamadyk segment uzantylaryny (.jpg, .html, uzantysyz...) ret edýär -> hemmesine rugsat ber
  const HLS_OPTS = ['-allowed_extensions', 'ALL', '-allowed_segment_extensions', 'ALL', '-extension_picky', '0'];
  const isHlsU = u => /m3u8/i.test(u);
  const inp = u => ['-thread_queue_size', '512', ...hdr, ...(isHlsU(u) ? HLS_OPTS : []), '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-rw_timeout', '30000000', '-i', u];
  // sesiň görnüşine görä: AAC (ADTS) -> kodlamasyz+bsf; ýa-da kodlamasyz; iň soňunda aac-a öwür
  const MODES = [['copy', '-bsf:a', 'aac_adtstoasc'], ['copy'], ['aac', '-b:a', '160k']];
  const done = () => { if (!finished) { finished = true; muxBusy--; } };
  const run = mi => {
    const mode = MODES[mi];
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'http,https,tcp,tls,crypto', '-user_agent', UA,
      ...inp(v), ...inp(a), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', mode[0], ...mode.slice(1),
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1'];
    ff = spawn('ffmpeg', args);
    let started = false, err = '', pend = [], pendBytes = 0;
    const commit = () => {
      if (started) return; started = true;
      res.writeHead(200, { ...CORS, 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="' + nm + '.mp4"', 'Cache-Control': 'no-store' });
      pend.forEach(c => res.write(c)); pend = [];
    };
    ff.stderr.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
    ff.stdout.on('data', c => {
      if (!started) { pend.push(c); pendBytes += c.length; if (pendBytes >= 2 * 1024 * 1024) commit(); return; }
      if (!res.write(c)) { ff.stdout.pause(); res.once('drain', () => ff.stdout.resume()); }
    });
    ff.on('close', code => {
      if (killedByClient) return done();
      if (code !== 0 && !started) {                                   // ilkibaşda ýalňyşlyk — indiki usuly synanyş
        if (mi + 1 < MODES.length) return run(mi + 1);
        text(502, 'ffmpeg ýalňyşlygy: ' + (err.trim() || ('kod ' + code))); return done();
      }
      commit(); res.end(); done();
    });
    ff.on('error', e => { if (!res.headersSent) text(500, 'ffmpeg tapylmady: ' + e.message); done(); });
  };
  req.on('close', () => { if (!res.writableEnded && ff) { killedByClient = true; try { ff.kill('SIGKILL'); } catch (e) {} } });
  run(0);
}

http.createServer(async (req, res) => {
  const me = new URL(req.url, 'http://' + req.headers.host);
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (me.pathname === '/health') return send(res, 200, { 'Content-Type': 'text/plain' }, 'ok');
  if (me.pathname === '/tt') {
    const link = me.searchParams.get('url') || '';
    const self0 = (req.headers['x-forwarded-proto'] || 'https') + '://' + req.headers.host;
    if (!/^https?:\/\//i.test(link)) return send(res, 400, { 'Content-Type': 'application/json' }, JSON.stringify({ code: -1, msg: 'url gerek' }));
    const hit = cache.get(link);
    if (hit && hit.t > Date.now()) return send(res, 200, { 'Content-Type': 'application/json' }, hit.b);
    const wrapU = u => { if (!u) return u; const abs = new URL(u, TIKWM + '/').href; return self0 + '/?u=' + encodeURIComponent(abs); };
    let last = { code: -1, msg: 'Wideo tapylmady' };
    for (let k = 0; k < 3; k++) {
      try {
        await throttle();
        const r = k === 1
          ? await fetch(TIKWM + '/api/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'User-Agent': UA }, body: 'url=' + encodeURIComponent(link) + '&hd=1' })
          : await fetch(TIKWM + '/api/?hd=1&url=' + encodeURIComponent(link), { headers: { 'User-Agent': UA } });
        const j = await r.json();
        if (j && j.code === 0 && j.data) {
          const d = j.data;
          ['play', 'hdplay', 'wmplay', 'music', 'cover', 'origin_cover', 'dynamic_cover'].forEach(f => { if (d[f]) d[f] = wrapU(d[f]); });
          const b = JSON.stringify({ code: 0, data: d });
          cache.set(link, { t: Date.now() + 600000, b });
          return send(res, 200, { 'Content-Type': 'application/json' }, b);
        }
        last = j || last;
        if (!/limit/i.test(String((j && j.msg) || ''))) break;
        await new Promise(r => setTimeout(r, 1500));
      } catch (e) { last = { code: -1, msg: 'tikwm ýetip bolmady: ' + (e && e.message) }; }
    }
    return send(res, 200, { 'Content-Type': 'application/json' }, JSON.stringify(last));
  }
  if (me.pathname === '/mux') return mux(req, res, me);
  const target = me.searchParams.get('u');
  const debug = me.searchParams.get('debug');
  if (!target || !/^https?:\/\//i.test(target)) return send(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'u parametri gerek');
  try {
    if (!hostOk(new URL(target).hostname.toLowerCase()))
      return send(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'bu host rugsat edilmedi');

    const h = { 'User-Agent': UA, 'Accept': '*/*' };
    if (REFERER) { h.Referer = REFERER; try { h.Origin = new URL(REFERER).origin; } catch (e) {} }
    if (req.headers.range) h.Range = req.headers.range;
    const r = await fetch(target, { headers: h, redirect: 'follow' });
    const ct = r.headers.get('content-type') || '';
    const self = (req.headers['x-forwarded-proto'] || 'https') + '://' + req.headers.host;

    // ýalňyşlyk / barlag: serweriň näme diýenini görkez
    if (debug || !r.ok) {
      const buf = Buffer.from(await r.arrayBuffer());
      const txt = 'Upstream status: ' + r.status + '\nContent-Type: ' + ct + '\nContent-Length: ' + buf.length +
        '\nFirst bytes (hex): ' + buf.slice(0, 16).toString('hex') +
        '\nSniffed: ' + (sniff(buf) || (isPlaylist(buf) ? 'm3u8 playlist' : 'unknown')) +
        '\n\n' + buf.slice(0, 500).toString('utf8').replace(/[^\x09\x0a\x0d\x20-\x7e]/g, '.');
      return send(res, debug ? 200 : r.status, { 'Content-Type': 'text/plain; charset=utf-8' }, txt);
    }

    const looksM3u8 = /mpegurl/i.test(ct) || /\.m3u8(\?|$)/i.test(target);
    if (looksM3u8) {
      // başy 4 KB-a çenli oka: hakyky playlistmi ýa-da ikilik wideomy?
      const reader = r.body.getReader();
      const first = await reader.read();
      const head = Buffer.from(first.value || []);
      if (isPlaylist(head)) {
        const chunks = [head];
        for (;;) { const n = await reader.read(); if (n.done) break; chunks.push(Buffer.from(n.value)); }
        const base = new URL(r.url || target);
        const wrap = u => self + '/?u=' + encodeURIComponent(new URL(u, base).href);
        const out = Buffer.concat(chunks).toString('utf8').split('\n').map(line => {
          const t = line.trim();
          if (!t) return line;
          if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => 'URI="' + wrap(u) + '"');
          return wrap(t);
        }).join('\n');
        return send(res, 200, { 'Content-Type': 'application/vnd.apple.mpegurl' }, out);
      }
      // playlist däl — ýönekeý wideo faýly; ýaňy okalan bölegi bilen bile geçir
      const hd = { 'Content-Type': sniff(head) || ct || 'application/octet-stream' };
      for (const k of ['content-range', 'content-length', 'accept-ranges']) if (r.headers.get(k)) hd[k] = r.headers.get(k);
      res.writeHead(r.status, { ...CORS, ...hd });
      res.write(head);
      req.on('close', () => { try { reader.cancel(); } catch (e) {} });
      for (;;) { const n = await reader.read(); if (n.done) break; if (!res.write(Buffer.from(n.value))) await new Promise(ok => res.once('drain', ok)); }
      return res.end();
    }

    const hd = { 'Content-Type': ct || 'application/octet-stream' };
    for (const k of ['content-range', 'content-length', 'accept-ranges']) if (r.headers.get(k)) hd[k] = r.headers.get(k);
    res.writeHead(r.status, { ...CORS, ...hd });
    if (!r.body) return res.end();
    const rs = Readable.fromWeb(r.body);
    req.on('close', () => { try { rs.destroy(); } catch (e) {} });
    rs.on('error', () => res.end());
    rs.pipe(res);
  } catch (e) {
    if (!res.headersSent) send(res, 502, { 'Content-Type': 'text/plain; charset=utf-8' }, 'proxy ýalňyşlygy: ' + (e && e.message));
    else res.end();
  }
}).listen(PORT, () => console.log('HLS proxy ' + PORT));
