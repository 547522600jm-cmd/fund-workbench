// Cloudflare Pages Function: /api/news
// 新浪财经滚动新闻（JSONP）。Workers 运行时用原生 fetch，无需 curl / 子进程。
// 注意：云端不依赖本地 sentigen 的情感打标（bull/bear），统一标 none；
// 前端仍会按持仓赛道关键词分组展示，体验一致。
export async function onRequestGet(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  try {
    const r = await fetch('https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2509&num=30&page=1&callback=cbN', {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://finance.sina.com.cn/' }
    });
    const raw = await r.text();
    const j = parseJSONP(raw, 'cbN');
    const data = (j && j.result && j.result.data) || [];
    const items = data.filter(x => x && x.title).map(x => ({
      title: x.title || '',
      url: x.url || (x.turl || ''),
      intro: x.intro || x.summary || x.abstract || '',
      media_name: x.media_name || x.media || '',
      ctime: x.ctime || x.intime || x.time || '',
      keywords: Array.isArray(x.keywords) ? x.keywords.join(',') : (x.keywords || ''),
      tag: 'none'
    }));
    if (!items.length) return new Response(JSON.stringify({ ok: false, items: [] }), { headers });
    return new Response(JSON.stringify({ ok: true, items, total: items.length, ts: Date.now() }), { headers });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, err: String(e) }), { headers });
  }
}

function parseJSONP(raw, cb) {
  const i = raw.indexOf(cb + '(');
  if (i < 0) {
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }
    return null;
  }
  const s = raw.indexOf('{', i);
  const c = raw.indexOf('}catch', i);
  const k = c > -1 ? raw.lastIndexOf(');', c) : raw.lastIndexOf(');');
  if (s > -1 && k > s) {
    try { return JSON.parse(raw.slice(s, k)); } catch (e) {}
  }
  const m = raw.match(new RegExp(cb + '\\(([\\s\\S]*)\\)\\s*$'));
  if (m) { try { return JSON.parse(m[1]); } catch (e) {} }
  return null;
}
