// Cloudflare Pages Function: /api/sentiment
// 返回已烘焙的持仓舆情快照（sentiment.json）。云端 Workers 不具备实时抓取 F10 的能力，
// 因此直接返回仓库内置快照；前端在无数据时会回退到内置兜底。
export async function onRequestGet(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  try {
    if (context.env && context.env.ASSETS) {
      const r = await context.env.ASSETS.fetch(new Request('http://assets/sentiment.json'));
      if (r.ok) {
        const d = await r.json();
        return new Response(JSON.stringify(d), { headers });
      }
    }
  } catch (e) { /* ignore */ }
  return new Response(JSON.stringify({ ok: false }), { headers });
}
