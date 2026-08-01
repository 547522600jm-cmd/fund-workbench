// Cloudflare Pages Function: /api/nav?code=XXXXXX
// 养基宝式净值数据：天天基金盘中估算(fundgz) 优先，失败回退东财 lsjz 单位净值。
export async function onRequestGet(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  const url = new URL(context.request.url);
  const code = (url.searchParams.get('code') || '').trim();
  if (!/^\d{6}$/.test(code)) {
    return new Response(JSON.stringify({ ok: false, err: 'bad code' }), { status: 400, headers });
  }
  try {
    // 1) 天天基金盘中估算（养基宝同款）
    const gz = await fetch(`https://fundgz.1234567.com.cn/js/${code}.js`, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://fundf10.eastmoney.com/' }
    });
    const raw = await gz.text();
    const m = raw.match(/jsonpgz\(([\s\S]*?)\)/);
    if (m) {
      try {
        const o = JSON.parse(m[1]);
        if (o) {
          const nav = parseFloat(o.dwjz);
          const estNav = parseFloat(o.gsz);
          const estChg = parseFloat(o.gszzl);
          const chgPct = parseFloat(o.jzzzl);
          return new Response(JSON.stringify({
            ok: true, code, name: o.name || '',
            nav: isNaN(nav) ? null : nav, date: o.jzrq || '',
            chgPct: isNaN(chgPct) ? null : chgPct,
            estNav: isNaN(estNav) ? null : estNav,
            estChg: isNaN(estChg) ? null : estChg,
            estTime: o.gztime || ''
          }), { headers });
        }
      } catch (e) { /* fallthrough */ }
    }
    // 2) 回退：东财 lsjz（单位净值 + 日涨跌，无盘中估算）
    const ls = await fetch(`https://api.fund.eastmoney.com/f10/lsjz?fundCode=${code}&pageIndex=1&pageSize=2`, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://fundf10.eastmoney.com/' }
    });
    const lr = await ls.json();
    const list = lr && lr.Data && lr.Data.LSJZList;
    if (list && list.length) {
      const cur = list[0];
      const nav = parseFloat(cur.DWJZ);
      const chgPct = parseFloat(cur.JZZZL);
      return new Response(JSON.stringify({
        ok: true, code, name: '',
        nav: isNaN(nav) ? null : nav, date: cur.FSRQ || '',
        chgPct: isNaN(chgPct) ? null : chgPct,
        estNav: null, estChg: null, estTime: ''
      }), { headers });
    }
    return new Response(JSON.stringify({ ok: false, code }), { headers });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, code, err: String(e) }), { headers });
  }
}
