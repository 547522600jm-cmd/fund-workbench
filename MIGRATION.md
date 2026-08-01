# 基金投研工作台 · 跨电脑迁移指南

适用场景：在 **A 电脑** 已搭建好本工作台，要在 **B 电脑**（登录同一 WorkBuddy 账户）完整复现。

---

## 一、先分清「什么会自动同步，什么要手动搬」

WorkBuddy 登录同一账户时，**云端托管的部分天然同步**，无需复制：

| 组件 | 是否自动同步 | 说明 |
|------|------------|------|
| **云端链接（已发布应用）** | ✅ 自动 | 登录同账户 → 「设置 - 数据管理 - 我发布的应用」可见，URL 直接访问 `https://cdd6e30c79f34a62986b6b01202a6221.gz1.agentos-app.net`。**无需迁移。** |
| 云端页面里的数据 | ⚠️ 静态快照 | 云端是纯静态托管，不含 Node 后端。页面显示**离线快照**（持仓舆情 2026-07-30、三色新闻快照），不会实时刷新。 |
| **本地工作台本体（含实时后端）** | ❌ 手动 | `D:\fund-workbench` 目录在本地磁盘，不会跨设备同步，需手动打包复制（见下）。 |
| **自动化任务（20:30 定时分析）** | ❌ 手动 | 存于本地 SQLite，跨设备需重建（见 §四）。 |
| **工作记忆 / 项目偏好** | ❌ 手动（可选） | 当前工作区的 `.workbuddy/memory/` 不跨设备，新会话不会自动带（见 §五）。 |

**结论**：想要「完全复制」= 云端链接（已自动有）+ 本地目录手动搬 + 自动化重建（可选）。

---

## 二、迁移本地工作台（核心步骤）

1. **在 A 电脑**：将 `fund-workbench-migration.zip`（或整个 `fund-workbench` 目录）拷到 U 盘 / 网盘 / 微信文件传输助手。
2. **在 B 电脑**：解压到任意位置，例如仍放 `D:\fund-workbench`（或 `E:\mywork\fund-workbench` 均可）。
   - ⚠️ 代码用 `__dirname` 定位文件，**路径随意，无需改代码**。
3. **确保 B 电脑有 Node.js 22+**：
   - 若已装 Node 且在 PATH：直接用 `node server.js` 启动即可。
   - 若装了 WorkBuddy：它自带 managed node（`%USERPROFILE%\.workbuddy\binaries\node\versions\22.22.2\`），启动脚本会自动探测。
4. **启动**（二选一）：
   - 双击目录里的 `start-workbench.bat`（已升级为自动探测 node + 自身目录，跨电脑可用）。
   - 或命令行：`node server.js`，然后浏览器打开 `http://localhost:8765/`。
5. 浏览器访问 `http://localhost:8765/` → 看到带「更新资讯」按钮的工作台即成功。
   - 点「更新资讯」会调 `/api/sentiment/refresh` 实时重抓东财最新舆情；
   - 资讯区每条带 🔴利好 / 🟢利空 / ⚪无影响 三色徽标。

---

## 三、云端链接（已自动同步，B 电脑直接访问）

同账户登录后，云端应用始终在线：
- 打开 `https://cdd6e30c79f34a62986b6b01202a6221.gz1.agentos-app.net`
- 显示内置快照数据；若想让云端也实时更新，需把 `sentigen` 后端也部署上云（更大的改造，可另行安排）。

---

## 四、重建自动化任务（可选）

A 电脑的「A 股 20:30 定时持仓分析」存在本地数据库，不会随���户同步。在 B 电脑的 WorkBuddy 中重新创建：

- **名称**：基金持仓每日分析
- **类型**：recurring
- **rrule**：`FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=20;BYMINUTE=30`（周一至周五 20:30）
- **prompt（复制以下内容）**：
  > 读取 fund-workbench/holdings.json 与 portfolio.json，对当前持仓做一次每日复盘：1) 比对最新净值与权重变化；2) 调用 sentigen 刷新持仓舆情（run `node sentigen.js` 或调 /api/sentiment/refresh）；3) 输出风险点（集中度、单一行业暴露、偏负面个股）；4) 生成 reports/YYYY-MM-DD.md 报告。若当日非 A 股交易日则只做轻量提示。所有输出附风险提示，不预测精准点位、不给满仓建议。

---

## 五、迁移工作记忆（可选）

若希望 B 电脑的新会话也「记得」本项目的约定（如红涨绿跌、不预测点位、云端=快照等），把 A 电脑项目工作区的记忆复制过去：
- 源：`C:\Users\<A用户名>\WorkBuddy\<工作区ID>\.workbuddy\memory\`
- 目标：B 电脑对应工作区 `.workbuddy\memory\`
- 跨账户的**长期个人偏好**在 `~/.workbuddy/MEMORY.md`（用户级），若也需迁移同样复制即可。

---

## 六、文件清单（本目录即工作台本体）

```
fund-workbench/
├─ index.html          # 单文件工作台（**v2：分页导航 + 养基宝式净值页**，CSS/JS 全内联，无外部 CDN）
├─ server.js           # Node 后端：静态托管 + /api/portfolio /news /sentiment /sentiment/refresh /nav /navhist
├─ sentigen.js         # 舆情生成器：抓 F10 重仓 + 东财资讯，主题级情绪打标
├─ holdings.json       # 持仓基金列表（13 只）
├─ portfolio.json      # 组合快照
├─ sentiment.json      # 舆情缓存（含 universe / heldSectors）
├─ news-baked.json     # 离线新闻快照（含三色 tag）
├─ start-workbench.bat # 一键启动（已升级为路径无关）
├─ functions/          # Cloudflare Pages Functions（云端实时接口，Workers 原生 fetch）
│  ├─ api/news.js / nav.js / navhist.js / fund.js / sentiment.js / sentiment/refresh.js / portfolio.js
├─ wrangler.toml       # Cloudflare Pages 配置（pages_build_output_dir = "."）
├─ _headers            # 静态/接口缓存策略
├─ DEPLOY.md           # GitHub + Cloudflare 部署指南
├─ reports/            # 历史每日报告归档
└─ MIGRATION.md        # 本文件
```

> **v2 主要变化（2026-08-01）**
> 1. **分页导航**：顶部 Tab（总览 / 持仓明细 / 净值速览 / 风险检测 / 持仓舆情 / 备选建仓 / 基金资讯），点击才显示对应页面，不再一次性铺开。
> 2. **净值速览页（养基宝式）**：单位净值 + 日涨跌 + 盘中估算 + 估算时间 + 持仓盈亏 + 近 20 日迷你走势；交易时段（9:30–15:00 工作日）每 30 秒自动刷新，切到该页/页面重新可见时也会刷新。**修复了净值不自动更新的问题**。
> 3. **后端增强**：`server.js` 新增 `/api/nav`、`/api/navhist`（天天基金盘中估算，失败回退东财 lsjz），数据抓取改为 `fetch` 优先、`curl` 兜底，更健壮。
> 4. **可上云**：新增 `functions/`（Cloudflare Pages Functions）与 `wrangler.toml`、`_headers`，可直接部署到 GitHub + Cloudflare Pages，详见 `DEPLOY.md`。
>   云端为只读副本：净值/资讯能实时则实时，被数据源拦截则自动回退内置快照；舆情为烘焙快照；持仓编辑仅存浏览器本地。


> ⚠️ 风险提示：本工作台所有数据仅供个人参考，不构成投资建议。新闻情绪为关键词判定，可能误判，请以权威信源为准。
