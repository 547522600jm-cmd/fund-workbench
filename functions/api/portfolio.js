// Cloudflare Pages Function: /api/portfolio
// GET：返回仓库内置持仓快照（holdings.json）。
// POST：云端为只读，不写文件；浏览器端编辑已保存在 localStorage，这里仅确认成功。
export async function onRequest(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (context.request.method === 'POST') {
    return new Response(JSON.stringify({ ok: true, note: '云端为只读，编辑已保存在浏览器本地' }), { headers });
  }
  try {
    if (context.env && context.env.ASSETS) {
      const r = await context.env.ASSETS.fetch(new Request('http://assets/holdings.json'));
      if (r.ok) {
        const arr = await r.json();
        return new Response(JSON.stringify({ ok: true, data: arr }), { headers });
      }
    }
  } catch (e) { /* ignore */ }
  return new Response(JSON.stringify({ ok: false }), { headers });
}
