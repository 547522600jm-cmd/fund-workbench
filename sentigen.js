/* 持仓舆情生成器（Node 自包含，复用 curl 通道，无需 Python）
   读取 holdings.json → 抓每只基金 F10 前十大重仓 → 聚合按权重排序
   → 对权重最高的 A 股逐只抓东方财富资讯 → 情绪分类 → 输出 sentiment.json
   导出：getSentiment(force)  Promise<obj>；readCache()  obj|null
*/
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = __dirname;
const HOLDINGS = path.join(ROOT, 'holdings.json');
const CACHE = path.join(ROOT, 'sentiment.json');

const POS = ['利好', '超预期', '增长', '突破', '中标', '合作', '扩产', '回购', '增持', '盈利', '上调', '大涨', '创新高', '签约', '获批', '订单', '扭亏', '预增', '新高', '涨停', '爆发', '景气', '回暖', '受益', '涨价'];
const NEG = ['利空', '暴雷', '减持', '下滑', '亏损', '退市', '处罚', '调查', '下调', '诉讼', '商誉减值', '封板', '跌停', '大跌', '重挫', '下挫', '折价', '违规', '承压', '萎缩', '过剩', '崩盘', '腰斩', '暴跌'];

// 行业/主题关键词：把持仓股与新闻归并到主题，做"主题级"匹配（宏观新闻很少点名个股）
// 说明：kws 同时含「主题词」（用于新闻匹配）与「持仓股名片段」（用于按名归行业），二者都参与子串匹配
const SECTOR_KW = [
  { s: '半导体/芯片', kws: ['半导体', '芯片', '集成电路', '晶圆', '光刻', '存储芯片', '封测', 'AI芯片', '算力芯片', 'MCU', '功率半导体', '源杰科技', '兆易创新', '海光信息', '芯原股份', '寒武纪', '北京君正', '普冉股份', '澜起科技', '中芯国际'] },
  { s: 'AI/算力/CPO', kws: ['人工智能', 'AIGC', '大模型', '算力', '光模块', 'CPO', '数据中心', '液冷', '服务器', '新易盛', '中际旭创', '光迅科技', '源杰科技', '盛科通信'] },
  { s: '半导体设备', kws: ['半导体设备', '光刻机', '刻蚀', '拓荆科技', '中科飞测', '芯源微', '华海清科', '北方华创', '中微公司', '精测电子', '富创精密'] },
  { s: 'PCB/电子元件', kws: ['PCB', '印制电路板', '电子元件', '电子材料', '铜箔', '覆铜板', '东山精密', '南亚新材', '生益科技', '鼎泰高科', '三环集团', '风华高科', '德福科技', '国际复材', '大族数控'] },
  { s: '网络通信', kws: ['通信', '5G', '光通信', '盛科通信', '永鼎股份'] },
  { s: '美股科技', kws: [] }, // 当前持仓无美股，仅占位（关键词留空避免误命中）
  { s: '新能源/有色', kws: [] },
  { s: '医药', kws: [] },
  { s: '消费', kws: [] },
  { s: '金融', kws: [] }
];
// 给个股按名称粗分主题（用于建立"组合持有主题"集合）
function stockSectors(name) {
  const out = [];
  for (const sec of SECTOR_KW) if (sec.kws.some(k => k && name.indexOf(k) >= 0)) out.push(sec.s);
  if (out.length === 0) out.push('其他');
  return out;
}

function fetchUrl(url, referer, timeout = 12) {
  try {
    return execFileSync('curl', [
      '-s', '--max-time', String(timeout),
      '-H', 'User-Agent: Mozilla/5.0',
      '-H', 'Referer: ' + (referer || ''),
      url
    ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  } catch (e) { return ''; }
}

function stripTags(s) { return String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); }

// 解析东方财富 JSONP（cb=jQuery）—— 按括号配对，取到最外层完整对象
function parseEM(raw) {
  const i = raw.indexOf('(');
  if (i < 0) return null;
  let depth = 0, started = false, end = -1;
  for (let k = i; k < raw.length; k++) {
    if (raw[k] === '{') { depth++; started = true; }
    else if (raw[k] === '}') { depth--; if (started && depth === 0) { end = k; break; } }
  }
  if (end < 0) return null;
  try { return JSON.parse(raw.slice(i + 1, end + 1)); } catch (e) { return null; }
}

function classify(title) {
  let p = 0, n = 0;
  for (const k of POS) if (title.indexOf(k) >= 0) p++;
  for (const k of NEG) if (title.indexOf(k) >= 0) n++;
  if (n > 0) return 'neg';
  if (p > 0) return 'pos';
  return 'neu';
}

// 抓单只基金前十大重仓股
function mHoldings(code) {
  const url = `https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=${code}&topline=10&year=2026&month=`;
  const raw = fetchUrl(url, 'https://fundf10.eastmoney.com/');
  const trs = raw.match(/<tr>[\s\S]*?<\/tr>/g) || [];
  const out = [];
  for (const tr of trs) {
    const tds = tr.match(/<td[^>]*>([\s\S]*?)<\/td>/g);
    if (!tds || tds.length < 7) continue;
    const codeM = tds[1].match(/\/unify\/r\/([^"'>]+)/);
    const nameM = tds[2].match(/>([^<]+)</);
    const wM = tds[6].match(/(\d+\.?\d*)%/);
    if (!codeM || !nameM || !wM) continue;
    const sc = codeM[1].trim().split('.').pop(); // 去掉市场前缀（如 1.603986 → 603986）
    if (!/^\d{6}$/.test(sc)) continue; // 仅 A 股
    out.push({ code: sc, name: stripTags(nameM[1]), weight: parseFloat(wM[1]) });
  }
  return out;
}

// 抓单只股票资讯（前 4 条）
function mNews(name) {
  const param = JSON.stringify({
    uid: '', keyword: name, type: ['cmsArticleWebOld'], client: 'web',
    clientType: 'web', clientVersion: 'curr',
    param: { cmsArticleWebOld: { searchScope: 'default', sort: 'default', pageIndex: 1, pageSize: 4, preTag: '', postTag: '' } }
  }, null, 0);
  const url = 'https://search-api-web.eastmoney.com/search/jsonp?cb=jQuery&param=' + encodeURIComponent(param);
  const raw = fetchUrl(url, 'https://so.eastmoney.com/');
  const j = parseEM(raw);
  const arts = (j && j.result && j.result.cmsArticleWebOld) || [];
  return arts.map(a => ({
    title: stripTags(a.title || ''),
    date: (a.date || '').slice(0, 10),
    media: a.mediaName || ''
  })).filter(x => x.title);
}

function readCache() {
  try {
    if (fs.existsSync(CACHE)) {
      const d = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
      if (d && d.total != null) return d;
    }
  } catch (e) {}
  return null;
}

// 聚合持仓基金的 A 股前十大重仓，按权重排序取前 30，附持有该股的基金代码列表
function computeRanked() {
  let funds = [];
  try { funds = JSON.parse(fs.readFileSync(HOLDINGS, 'utf8')); } catch (e) { funds = []; }
  const codes = (funds.map(f => f.c || f.code).filter(Boolean));
  const map = {};
  for (const code of codes) {
    let hs;
    try { hs = mHoldings(code); } catch (e) { hs = []; }
    for (const h of hs) {
      if (!/^\d{6}$/.test(h.code)) continue; // 仅 A 股
      if (!map[h.code]) map[h.code] = { code: h.code, name: h.name, weight: 0, funds: [] };
      map[h.code].weight += h.weight;
      if (!map[h.code].funds.includes(code)) map[h.code].funds.push(code);
    }
  }
  return Object.values(map).sort((a, b) => b.weight - a.weight).slice(0, 30);
}

let _uniCache = null;
// 读取持仓股全集（含持有基金），优先用 sentiment.json 缓存，避免每次新闻请求都重新抓 F10
function getUniverse() {
  if (_uniCache) return _uniCache;
  const c = readCache();
  if (c && Array.isArray(c.universe) && c.universe.length) { _uniCache = c.universe; return _uniCache; }
  return null;
}

// 给每条新闻打标：主题级匹配（行业关键词）+ 精确个股匹配
//  → 利好持仓(bull) / 利空持仓(bear) / 无影响(none)
function tagNews(items) {
  const uni = getUniverse();
  if (!uni || !uni.length || !Array.isArray(items)) return items;
  const heldSectors = new Set(uni.flatMap(u => u.sectors || []));
  return items.map(it => {
    const text = (it.title || '') + ' ' + (it.intro || '') + ' ' + (it.keywords || '');
    // 1) 精确个股命中
    const match = uni.filter(u =>
      (u.name && text.indexOf(u.name) >= 0) || (u.code && text.indexOf(u.code) >= 0)
    ).map(u => ({ name: u.name, code: u.code, funds: u.funds || [], sectors: u.sectors || [] }));
    // 2) 主题命中（新闻提到的、且组合持有该主题）
    const hitSecNames = SECTOR_KW.filter(sec => sec.kws.some(k => text.indexOf(k) >= 0)).map(sec => sec.s);
    const relSec = hitSecNames.filter(s => heldSectors.has(s));
    // 3) 方向判定
    const dir = classify(text); // 'pos' | 'neg' | 'neu'
    let tag = 'none';
    if (match.length || relSec.length) {
      if (dir === 'pos') tag = 'bull';
      else if (dir === 'neg') tag = 'bear';
      // dir==='neu' 且命中持仓主题/个股时，仍归为"无影响"（仅相关性，无明确多空信号）
    }
    return Object.assign({}, it, { tag, match, sectors: relSec });
  });
}

function generate() {
  const ranked = computeRanked();
  const universe = ranked.map(s => {
    const secs = stockSectors(s.name);
    return { code: s.code, name: s.name, weight: +s.weight.toFixed(2), funds: s.funds, sectors: secs };
  });
  _uniCache = universe;
  // 组合持有的主题集合（用于新闻主题级匹配）
  const heldSectors = new Set();
  universe.forEach(u => (u.sectors || []).forEach(s => heldSectors.add(s)));

  // 3. 逐股抓资讯 + 分类
  const POS_LIST = [], NEG_LIST = [], NEU_LIST = [];
  for (const s of ranked) {
    let news;
    try { news = mNews(s.name); } catch (e) { news = []; }
    if (!news.length) { s.cls = 'neu'; s.note = '近 30 日无显著资讯'; s.date = ''; NEU_LIST.push(s); continue; }
    // 给每条资讯打标签
    let best = null;
    for (const a of news) {
      a.cls = classify(a.title);
      // 优先取与股票整体判定一致且最新的
      if (!best || (a.cls !== 'neu' && best.cls === 'neu')) best = a;
      else if (a.cls === best.cls && a.date > best.date) best = a;
    }
    const anyNeg = news.some(a => a.cls === 'neg');
    const anyPos = news.some(a => a.cls === 'pos');
    s.cls = anyNeg ? 'neg' : (anyPos ? 'pos' : 'neu');
    const pick = news.find(a => a.cls === s.cls) || news[0];
    s.note = pick.title;
    s.date = pick.date;
    if (s.cls === 'neg') NEG_LIST.push(s);
    else if (s.cls === 'pos') POS_LIST.push(s);
    else NEU_LIST.push(s);
  }

  // 4. 风险点（数据驱动）
  const cross = ranked.filter(s => s.funds.length >= 3).sort((a, b) => b.funds.length - a.funds.length).slice(0, 4);
  const top = ranked[0];
  const risks = [];
  if (cross.length) {
    risks.push({ lv: 'hi', title: '交叉持仓集中', desc: `${cross.map(c => c.name).join('、')} 各被 ≥3 只基金重仓，单一个股黑天鹅会多基金同步受损。` });
  }
  if (top) {
    risks.push({ lv: 'md', title: '第一大 A 股暴露', desc: `${top.name}（${top.code}）合计权重 ${top.weight.toFixed(1)}%，其波动将显著影响组合净值。` });
  }
  if (NEG_LIST.length) {
    const names = NEG_LIST.slice(0, 4).map(s => s.name).join('、');
    risks.push({ lv: 'lo', title: '近期偏负面个股', desc: `共 ${NEG_LIST.length} 只重仓股近期舆情偏负面，重点：${names}。` });
  }

  const now = new Date();
  const data = {
    ts: now.getTime(),
    date: now.toISOString().slice(0, 10),
    total: ranked.length,
    pos: POS_LIST.length,
    neg: NEG_LIST.length,
    neu: NEU_LIST.length,
    negList: NEG_LIST.slice(0, 8).map(s => ({ name: s.name, code: s.code, note: s.note, date: s.date })),
    posList: POS_LIST.slice(0, 8).sort((a, b) => b.weight - a.weight).map(s => ({ name: s.name, code: s.code, note: s.note, date: s.date })),
    risks,
    universe,
    heldSectors: Array.from(heldSectors),
    source: '天天基金 F10（2026Q2）+ 东方财富资讯'
  };
  try { fs.writeFileSync(CACHE, JSON.stringify(data, null, 2)); } catch (e) {}
  return data;
}

async function getSentiment(force) {
  if (!force) {
    const c = readCache();
    if (c) return c;
  }
  return generate();
}

module.exports = { getSentiment, generate, readCache, getUniverse, tagNews, computeRanked };
