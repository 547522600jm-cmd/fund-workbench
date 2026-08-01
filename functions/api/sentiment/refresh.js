// Cloudflare Pages Function: /api/sentiment/refresh  (POST)
// 云端无法实时重抓 F10 舆情（无子进程/文件），返回已烘焙快照（与 /api/sentiment 一致）。
// 若需云端实时舆情，需要把 sentigen 逻辑改写成 Workers 兼容实现或接入 KV 缓存，属后续增强。
export async function onRequestPost(context) {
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
