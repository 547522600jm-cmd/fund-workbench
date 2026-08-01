// Cloudflare Pages Function: /api/fund?code=XXXXXX
// 兼容别名：返回东财 lsjz 单位净值 + 日涨跌（无盘中估算）。
export async function onRequestGet(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  const url = new URL(context.request.url);
  const code = (url.searchParams.get('code') || '').trim();
  if (!/^\d{6}$/.test(code)) {
    return new Response(JSON.stringify({ ok: false, err: 'bad code' }), { status: 400, headers });
  }
  try {
    const ls = await fetch(`https://api.fund.eastmoney.com/f10/lsjz?fundCode=${code}&pageIndex=1&pageSize=2`, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://fundf10.eastmoney.com/' }
    });
    const lr = await ls.json();
    const list = lr && lr.Data && lr.Data.LSJZList;
    if (!list || !list.length) return new Response(JSON.stringify({ ok: false, code }), { headers });
    const cur = list[0];
    const nav = parseFloat(cur.DWJZ);
    const chgPct = parseFloat(cur.JZZZL);
    return new Response(JSON.stringify({
      ok: true, code,
      nav: isNaN(nav) ? null : nav, date: cur.FSRQ || '',
      chgPct: isNaN(chgPct) ? null : chgPct
    }), { headers });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, code, err: String(e) }), { headers });
  }
}
