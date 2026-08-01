/* 本地代理服务：前端只与本机同源通信，数据由本服务用 curl 抓取（绕过浏览器 Referer/CORS 限制）。
   启动：node server.js   访问：http://localhost:8765/ */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PORT = process.env.PORT || 8765;
const ROOT = __dirname;
const HTML = path.join(ROOT, 'index.html');
// 持仓持久化文件（本地为主的数据源，可由前端读写）
const HOLDINGS = path.join(ROOT, 'holdings.json');
// 持仓舆情生成器（实时抓取 F10 + 东方财富资讯）
const sentigen = require('./sentigen');

// 用 curl 抓取（本环境 curl 已配置代理，Node 直接发 https 易失败）
function fetchUrl(url, referer, timeout = 12) {
  try {
    return execFileSync('curl', [
      '-s', '--max-time', String(timeout),
      '-H', 'User-Agent: Mozilla/5.0',
      '-H', 'Referer: ' + (referer || ''),
      url
    ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  } catch (e) {
    // curl 失败（如网络）返回空串
    return '';
  }
}

// 优先原生 fetch（Node 18+ 自带），失败再回退 curl。返回文本；任何失败返回空串。
async function httpGet(url, referer, timeout = 12) {
  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), timeout * 1000);
    const r = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': referer || '' }
    });
    clearTimeout(to);
    if (r.ok) return await r.text();
    clearTimeout(to);
  } catch (e) { /* fallthrough to curl */ }
  return fetchUrl(url, referer, timeout);
}

function jp(str, cb) {
  // 提取 JSONP 包裹：try{cb({...})}catch(e){}
  const m = str.match(new RegExp(cb + '\\(([\\s\\S]*?)\\)\\s*catch'));
  if (m) {
    try { return JSON.parse(m[1]); } catch (e) {}
  }
  // 兜底：尝试直接 {...} 或 cb({...})
  const m2 = str.match(new RegExp(cb + '\\(([\\s\\S]*)\\)\\s*$'));
  if (m2) { try { return JSON.parse(m2[1]); } catch (e) {} }
  const m3 = str.match(/\{[\s\S]*\}/);
  if (m3) { try { return JSON.parse(m3[0]); } catch (e) {} }
  return null;
}

// ---- 各数据源 ----
function extractJSONP(raw, cb) {
  const i = raw.indexOf(cb + '(');
  if (i < 0) return null;
  const s = raw.indexOf('{', i);
  let k = -1;
  const c = raw.indexOf('}catch', i);
  if (c > -1) k = raw.lastIndexOf(');', c);   // cbN({...});}catch → 取 }catch 前的 );
  else k = raw.lastIndexOf(');');             // cbN({...});} → 取最后的 );
  if (s > -1 && k > s) {
    try { return JSON.parse(raw.slice(s, k)); } catch (e) {}
  }
  return null;
}

async function getNews() {
  const url = 'https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2509&num=30&page=1&callback=cbN';
  const raw = await httpGet(url, 'https://finance.sina.com.cn/');
  const j = extractJSONP(raw, 'cbN');
  const data = (j && j.result && j.result.data) || [];
  const items = data.filter(x => x && x.title).map(x => ({
    title: x.title || '',
    url: x.url || (x.turl || ''),
    intro: x.intro || x.summary || x.abstract || '',
    media_name: x.media_name || x.media || '',
    ctime: x.ctime || x.intime || x.time || '',
    keywords: Array.isArray(x.keywords) ? x.keywords.join(',') : (x.keywords || '')
  }));
  let tagged = items;
  try { if (sentigen.tagNews) tagged = sentigen.tagNews(items); } catch (e) {}
  return { ok: tagged.length > 0, items: tagged, total: tagged.length, ts: Date.now() };
}

async function getFund(code) {
  const url = `https://api.fund.eastmoney.com/f10/lsjz?fundCode=${code}&pageIndex=1&pageSize=2`;
  const raw = await httpGet(url, 'https://fundf10.eastmoney.com/');
  let j = null;
  try { j = JSON.parse(raw); } catch (e) { j = null; }
  const list = j && j.Data && j.Data.LSJZList;
  if (!list || !list.length) return { ok: false, code };
  const cur = list[0];
  const nav = parseFloat(cur.DWJZ);
  const chgPct = parseFloat(cur.JZZZL); // 当日涨跌%
  const date = cur.FSRQ;
  return { ok: true, code, nav, chgPct: isNaN(chgPct) ? null : chgPct, date };
}

// 天天基金盘中估值接口：单位净值(dwjz) + 日涨跌 + 盘中估算(gsz) + 估算涨跌(gszzl) + 时间(gztime)
// 这是「养基宝」同款数据源，单请求即可拿到净值与盘中估值，适合做净值速览页。
// 若 fundgz 不可达（部分网络环境屏蔽该域名），回退到东财 lsjz 取单位净值 + 日涨跌（无盘中估算）。
async function getNav(code) {
  const url = `https://fundgz.1234567.com.cn/js/${code}.js`;
  const raw = await httpGet(url, 'https://fundf10.eastmoney.com/');
  const m = raw.match(/jsonpgz\(([\s\S]*?)\)/);
  if (m) {
    let o = null;
    try { o = JSON.parse(m[1]); } catch (e) { o = null; }
    if (o) {
      const nav = parseFloat(o.dwjz);
      const estNav = parseFloat(o.gsz);
      const estChg = parseFloat(o.gszzl);
      const chgPct = parseFloat(o.jzzzl);
      return {
        ok: true, code,
        name: o.name || '',
        nav: isNaN(nav) ? null : nav,
        date: o.jzrq || '',
        chgPct: isNaN(chgPct) ? null : chgPct,
        estNav: isNaN(estNav) ? null : estNav,
        estChg: isNaN(estChg) ? null : estChg,
        estTime: o.gztime || ''
      };
    }
  }
  // 回退：东财 lsjz 取单位净值 + 日涨跌（无盘中估算）
  const f = await getFund(code);
  if (f && f.ok) {
    return { ok: true, code, name: '', nav: f.nav, date: f.date, chgPct: f.chgPct, estNav: null, estChg: null, estTime: '' };
  }
  return { ok: false, code };
}

// 近 N 日单位净值走势（用于养基宝式迷你走势线）
async function getNavHist(code, pageSize = 20) {
  const url = `https://api.fund.eastmoney.com/f10/lsjz?fundCode=${code}&pageIndex=1&pageSize=${pageSize}`;
  const raw = await httpGet(url, 'https://fundf10.eastmoney.com/');
  let j = null;
  try { j = JSON.parse(raw); } catch (e) { j = null; }
  const list = j && j.Data && j.Data.LSJZList;
  if (!list || !list.length) return { ok: false, code };
  const points = list
    .map(x => ({ date: x.FSRQ || '', nav: parseFloat(x.DWJZ) }))
    .filter(x => !isNaN(x.nav))
    .reverse(); // 按时间正序
  return { ok: true, code, points };
}

// ---- HTTP 服务 ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json; charset=utf-8' };

const server = http.createServer((req, res) => {
  // CORS：允许来自 file:// 或任意源的请求
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  // 禁止缓存，确保每次都拉取最新页面与数据（避免浏览器/CDN 展示旧版）
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const u = new URL(req.url, 'http://localhost:' + PORT);
  const p = u.pathname;

  if (p === '/api/news') {
    getNews().then(d => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(d));
    }).catch(e => {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, err: String(e) }));
    });
    return;
  }
  if (p === '/api/fund' || p === '/api/nav') {
    const code = (u.searchParams.get('code') || '').trim();
    if (!/^\d{6}$/.test(code)) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, err: 'bad code' })); return; }
    const fn = (p === '/api/fund') ? getFund : getNav;
    fn(code).then(d => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(d));
    }).catch(e => {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, err: String(e) }));
    });
    return;
  }
  if (p === '/api/navhist') {
    const code = (u.searchParams.get('code') || '').trim();
    if (!/^\d{6}$/.test(code)) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, err: 'bad code' })); return; }
    getNavHist(code).then(d => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(d));
    }).catch(e => {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, err: String(e) }));
    });
    return;
  }
  if (p === '/api/portfolio') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const d = JSON.parse(body);
          if (d && Array.isArray(d.data)) {
            fs.writeFileSync(HOLDINGS, JSON.stringify(d.data, null, 2));
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true, n: d.data.length }));
          } else { res.writeHead(400); res.end(JSON.stringify({ ok: false, err: 'bad payload' })); }
        } catch (e) { res.writeHead(400); res.end(JSON.stringify({ ok: false, err: String(e) })); }
      });
      return;
    }
    try {
      const arr = JSON.parse(fs.readFileSync(HOLDINGS, 'utf8'));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, data: arr }));
    } catch (e) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false }));
    }
    return;
  }
  if (p === '/api/sentiment') {
    try {
      sentigen.getSentiment(false).then(d => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(d));
      });
    } catch (e) { res.writeHead(500); res.end(JSON.stringify({ ok: false, err: String(e) })); }
    return;
  }
  if (p === '/api/sentiment/refresh') {
    try {
      const d = sentigen.generate();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(d));
    } catch (e) { res.writeHead(500); res.end(JSON.stringify({ ok: false, err: String(e) })); }
    return;
  }
  if (p === '/holdings.json' || p === '/portfolio.json' || p === '/news-baked.json') {
    const f = path.join(ROOT, p.slice(1));
    if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(fs.readFileSync(f)); return; }
  }
  if (p.startsWith('/reports/')) {
    const base = path.basename(p);
    if (base && base.indexOf('..') < 0) {
      const f = path.join(ROOT, 'reports', base);
      const ext = path.extname(f).toLowerCase();
      const mime = MIME[ext] || 'application/octet-stream';
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': mime }); res.end(fs.readFileSync(f)); return; }
    }
  }
  if (p === '/' || p === '/index.html' || p === '/workbench.html') {
    fs.readFile(HTML, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buf);
    });
    return;
  }
  res.writeHead(404); res.end('not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('基金投研代理服务已启动: http://localhost:' + PORT + '/');
});
