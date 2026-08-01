# 基金投研工作台 · 部署到 GitHub + Cloudflare

本工作台是「单文件前端（index.html）+ Node 代理后端（server.js，本地用）」，并额外提供了
**Cloudflare Pages Functions**（`functions/` 目录）用于纯云端托管。两种运行方式共用同一份前端。

| 运行方式 | 数据 | 净值自动更新 | 实时舆情 | 持仓持久化 |
|---------|------|------------|---------|-----------|
| 本地 `node server.js`（推荐日常用） | 实时抓取东财/天天基金/新浪 | ✅ 实时（交易时段每 30 秒） | ✅ 实时（sentigen 抓 F10） | ✅ 写 `holdings.json` |
| Cloudflare Pages（云端只读副本） | Functions 实时抓接口；失败自动回退内置快照 | ✅ 实时（若 Cloudflare 边缘能访问数据源） | ⚠️ 烘焙快照 `sentiment.json` | ⚠️ 仅浏览器 localStorage（本机） |

> 结论：**日常看盘/分析用本地 `server.js`**；把项目推到 GitHub + Cloudflare 是为了「电脑关机也能用手机/任意设备打开只读副本」，
> 以及作为静态托管备份。净值自动更新在两种环境都具备（取决于网络能否访问数据源）。

---

## 一、本地运行（不变）

```bash
# 需要 Node.js 18+（WorkBuddy 自带 managed node 已满足）
node server.js
# 或双击 start-workbench.bat
```
浏览器打开 `http://localhost:8765/`。所有按钮（新增/加仓/减仓/资讯/净值刷新/舆情更新）均实时可用。

---

## 二、推送到 GitHub

```bash
cd fund-workbench
git init            # 若还没初始化
git add .
git commit -m "基金投研工作台：分页导航 + 养基宝式净值页 + Cloudflare Functions"
git remote add origin https://github.com/<你的用户名>/fund-workbench.git
git branch -M main
git push -u origin main
```

> 务必把 `functions/` 目录一并提交——它是云端实时接口的实现。
> `server.js` / `sentigen.js` 只在本地生效，云端用不到，但一起提交也无妨。

---

## 三、部署到 Cloudflare Pages

### 方式 A：Cloudflare 控制台（最省事，推荐）

1. 登录 <https://dash.cloudflare.com> → 左侧 **Workers & Pages** → **Create** → **Pages** → **Connect to Git**。
2. 授权并选择刚推送的 `fund-workbench` 仓库。
3. 构建配置：
   - **Framework preset**：`None`
   - **Build command**：**留空**
   - **Build output directory**：`.`（小数点，表示仓库根目录即为静态站点）
4. 点击 **Save and Deploy**。
5. 部署完成后会得到一个 `*.pages.dev` 域名；在 **Custom domains** 里可绑定自己的域名。

> Cloudflare 会自动识别 `functions/` 目录并在 `/api/*` 上挂载 Serverless Functions，
> `index.html` 作为静态站点根。`wrangler.toml` 里的 `pages_build_output_dir = "."` 与此对应。

### 方式 B：Wrangler CLI（命令行）

```bash
npm install -g wrangler
wrangler login
wrangler pages deploy . --project-name fund-workbench
```

本地用 Functions 预览（可选）：
```bash
npx wrangler pages dev . --compatibility-date 2024-11-01
```

---

## 四、净值自动更新在云端的注意事项（重要）

净值页依赖三个数据源，均来自中国大陆财经站点：

- 天天基金盘中估算 `fundgz.1234567.com.cn`（养基宝同款，单位净值 + 盘中估算）
- 东方财富 `api.fund.eastmoney.com/f10/lsjz`（单位净值 + 日涨跌 + 走势，作为回退）
- 新浪财经滚动新闻 `feed.mix.sina.com.cn`

Cloudflare 的边缘节点大多在境外，**这些站点可能对海外 IP 限流或拦截**：

- 若云端 Functions 能成功访问 → 净值/资讯实时更新，与本地一致。
- 若被拦截 → 前端会**自动回退**：资讯用内置快照 `news-baked.json`，舆情用内置兜底，净值页显示「— 暂无」。
  页面不会报错，只是变成只读快照。这与原 MIGRATION.md 描述的行为一致。

要让云端**稳定**实时，可选增强（超出本次范围）：
- 把 Functions 部署到 Cloudflare 的中国节点（需企业版/特定套餐）；
- 或用一台常开机器跑 `server.js`，把 Cloudflare 仅作静态前端 + 反代到你的机器（需配 `CNAME`/隧道）。

---

## 五、云端与本地的能力对照小结

- **看净值/资讯快照**：Cloudflare 开箱即用（失败自动回退）。
- **实时净值 / 实时舆情 / 持仓写入服务端**：用本地 `server.js`。
- **编辑持仓**：本地改的是服务端 `holdings.json`；云端改的只存浏览器 localStorage（换设备/清缓存会丢，需重新导出导入）。

---

## 六、文件清单（本目录即工作台本体）

```
fund-workbench/
├─ index.html            # 单文件前端（分页导航 + 净值页，CSS/JS 全内联，无外部 CDN）
├─ server.js             # 本地 Node 后端：静态托管 + /api/*（实时抓取，curl 兜底 fetch）
├─ sentigen.js           # 舆情生成器：抓 F10 重仓 + 东财资讯，主题级情绪打标（本地用）
├─ holdings.json         # 持仓基金列表（13 只，服务端数据源）
├─ portfolio.json        # 组合快照
├─ sentiment.json        # 舆情缓存（含 universe / heldSectors）
├─ news-baked.json       # 离线新闻快照（含三色 tag）
├─ start-workbench.bat   # 一键启动（路径无关）
├─ functions/            # Cloudflare Pages Functions（云端实时接口，Workers 原生 fetch）
│  ├─ api/news.js
│  ├─ api/nav.js         # 净值（养基宝式）
│  ├─ api/navhist.js     # 净值走势
│  ├─ api/fund.js        # 兼容别名
│  ├─ api/sentiment.js
│  ├─ api/sentiment/refresh.js
│  └─ api/portfolio.js
├─ wrangler.toml         # Cloudflare Pages 配置
├─ _headers              # 静态/接口缓存策略
├─ DEPLOY.md             # 本文件
├─ MIGRATION.md          # 跨电脑迁移指南
└─ reports/              # 历史每日报告归档
```

> ⚠️ 风险提示：本工作台所有数据仅供个人参考，不构成投资建议。新闻情绪为关键词判定，可能误判，请以权威信源为准。
