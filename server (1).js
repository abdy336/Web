// NOX HLS proxy (Render / Node 18+). Ulanyş: https://ADYŇYZ.onrender.com/?u=<link>
// Ätiýaç üçin Render > Environment: ALLOW=storage3.storagedomain.cfd  (diňe şu hostlara rugsat)
const http = require('http');
const { Readable } = require('stream');
const PORT = process.env.PORT || 3000;
const ALLOW = (process.env.ALLOW || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
  'Access-Control-Expose-Headers': '*'
};

http.createServer(async (req, res) => {
  const me = new URL(req.url, 'http://' + req.headers.host);
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (me.pathname === '/health') { res.writeHead(200, CORS); return res.end('ok'); }
  const target = me.searchParams.get('u');
  if (!target || !/^https?:\/\//i.test(target)) { res.writeHead(400, CORS); return res.end('u parametri gerek'); }
  try {
    if (ALLOW.length && !ALLOW.includes(new URL(target).hostname.toLowerCase())) {
      res.writeHead(403, CORS); return res.end('bu host rugsat edilmedi');
    }
    const h = { 'User-Agent': UA };
    if (req.headers.range) h.Range = req.headers.range;
    const r = await fetch(target, { headers: h, redirect: 'follow' });
    const ct = r.headers.get('content-type') || '';
    const self = (req.headers['x-forwarded-proto'] || 'https') + '://' + req.headers.host;

    if (/mpegurl/i.test(ct) || /\.m3u8(\?|$)/i.test(target)) {
      const base = new URL(r.url || target);
      const wrap = u => self + '/?u=' + encodeURIComponent(new URL(u, base).href);
      const out = (await r.text()).split('\n').map(line => {
        const t = line.trim();
        if (!t) return line;
        if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => 'URI="' + wrap(u) + '"');
        return wrap(t);
      }).join('\n');
      res.writeHead(r.status, { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl' });
      return res.end(out);
    }

    const hd = { ...CORS, 'Content-Type': ct || 'application/octet-stream' };
    for (const k of ['content-range', 'content-length', 'accept-ranges']) if (r.headers.get(k)) hd[k] = r.headers.get(k);
    res.writeHead(r.status, hd);
    if (!r.body) return res.end();
    const rs = Readable.fromWeb(r.body);
    req.on('close', () => { try { rs.destroy(); } catch (e) {} });
    rs.on('error', () => res.end());
    rs.pipe(res);
  } catch (e) {
    if (!res.headersSent) res.writeHead(502, CORS);
    res.end('proxy ýalňyşlygy');
  }
}).listen(PORT, () => console.log('HLS proxy ' + PORT));
