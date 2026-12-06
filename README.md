# Sim Sandboxes

## Private Systems & Tooling

- **AI Workflow & Knowledge Base:** Maintain a Git-backed Markdown knowledge base shared across multiple AI assistants, with explicit context-handoff, staging, and approval rules, plus a tested JavaScript exporter that pins each snapshot to exact Git commits.
- **Source Verification Toolkit:** Built Python and JavaScript research utilities that track what was actually read, separate primary evidence from summaries and metadata, and preserve decision rationale, covered by regression tests for source handling, workflow routing, and feedback replay.
- **Course Progress & Migration:** Designed a checkpoint-based course tracker so new sessions can resume from the last confirmed state, later migrated into the shared knowledge base with original Git history preserved.

---

# 暗区跑商市场 · Darkzone Market

**以《暗区突围》市场为原型的浏览器模拟交易游戏——在二维战术仓库与动态盘口中，与 240 名自主 NPC 及接入 xAI Grok 的 AI 对手同场博弈。**

[![Local Play](https://img.shields.io/badge/Local_Play-Vite_%2B_React_Web_UI-f0a52b?style=for-the-badge)](darkzone-market/web/start-web.bat)
[![Engine](https://img.shields.io/badge/Engine-Zero_Dependency_TS-2dd4bf?style=for-the-badge)](darkzone-market/docs/protocol.md)
[![xAI Grok](https://img.shields.io/badge/AI_Integration-xAI_Grok_4.7-1f2937?style=for-the-badge)](darkzone-market/tools/ai.ts)

> **本地一键启动（无需任何 API 密钥或后端）**
>
> - **Windows 双击直开**：先构建引擎与前端（或在构建后直接双击 [`darkzone-market/web/start-web.bat`](darkzone-market/web/start-web.bat)），自动在本地拉起静态服务并打开中文试玩界面。
> - **命令行一键启动**（Node.js 24+）：
>   ```sh
>   cd darkzone-market && npm ci && npm run build && cd web && npm ci && npm run build && node serve-local.mjs
>   ```
>
> 默认中文界面并支持顶栏一键切换 English，打开即可在 30 秒内零门槛开局。

## 实机界面预览

| 主战场：动态盘口 · 分段价位深度 · 2D 战术仓库 |
| :---: |
| ![Darkzone Market 主界面与分段盘口深度](darkzone-market/docs/assets/overview-zh.png) |

| 4 名联络人兑换 · 战备流派与休战 · 上帝视角天灾台 | 接入 xAI Grok 模型 · 本地 Mock 兜底与实时对战 |
| :---: | :---: |
| ![联络人兑换、战备结算与天灾控制台](darkzone-market/docs/assets/contacts-disasters-zh.png) | ![接入 xAI Grok 模型面板](darkzone-market/docs/assets/grok-integration-zh.png) |

---

## 核心玩法与工程亮点

- **2D 网格战术仓库与 4×4 临时背包**：主仓随资产规模从 `10×10` 自动扩容至 `10×15`（总资金 65,000）与 `10×20`（总资金 100,000）；支持鼠标顺滑拖拽与实时绿/红落点预览、点击落格、键盘 `R` 旋转、方向键微调与确定性一键自动整理，直观显示「主仓 / 临时背包 / 在架挂单」三段共用容量。
- **1 轮「行动物资标」机制**：市场扫货或成交购入的物资带有 24 回合「行动物资标」（格子内高亮警示斜纹 + 锁定倒计时），洗白前不可再次上架或直卖，但**可直接用于联络人兑换与战备消耗**，彻底抑制零风险倒卖刷单。
- **点击展开分段盘口深度（`depthBands`）**：7 种暗区物资共享动态订单簿，点击任意物资即可展开横向分段价位柱状图，清晰区分买单/卖单深度，高亮标注**官方参考价所在档**与**玩家自己挂单所在档**，点击价位即可快速填单。
- **滑动官方参考价与阶梯上架费**：官方参考价按 20 回合去伪成交加权中位数平滑滑动；挂单前实时调用 `previewListing()`，明确区分**立即扣除、撤单不退的不退还阶梯上架费**（高于参考价 125%+ 阶梯加费）与**成交后扣税的净到手金额**。
- **战备消耗、领货流派与独立休战开关**：每 24 回合按分组错峰结算一次战备（结算前 4 回合锁定选择），可自由切换「拾荒跑量流 / 均衡跑商流 / 高价值搜货流」或开启「本轮休战（不消耗不领货）」，战报明确区分资金不足与满仓跳过。
- **5 项真人专属宏观天灾（上帝视角）**：随时触发 `CAPITAL_LEVY`（战时征缴）、`ATTRITION_SURGE`（高烈度战损）、`STATE_DUMP`（官仓平价放货）、`TEMP_TAX`（临时重税）、`SHORTAGE`（定向断供），面板直显**公账可用/封存/冻结资金**与**官仓 7 种物资真实可放货余量**。
- **零外部运行时依赖的纯整数确定性内核**：核心引擎位于 [`darkzone-market/src/`](darkzone-market/src/)，采用纯整数账本与价格时间优先撮合，通过 20 种子经济配平验证与万回合抗压守恒审计，支持一键校验账本与导出确定性 JSON 回放。

---

## 「接入 xAI Grok 模型」集成架构与实测战报

项目通过 [`grokIntegration`](darkzone-market/src/presentation/grok.ts) 预设与标准 Chat Completions 适配器（[`tools/ai.ts`](darkzone-market/tools/ai.ts)）接入 `xAI Grok`：

- **纯静态零配置兜底（Browser）**：浏览器前端默认启用「xAI Grok 接入模式 · 本地 Mock 兜底」（`mockPolicy` + `mockDecisionInterval = 24`），完全离线运行且**绝不在前端暴露或索要密钥**，点开即与 AI 对手同场冲榜。
- **协议级权限隔离**：AI 对手仅通过 `dispatchAI()` 提交交易、兑换、策略与休战指令，严禁触碰玩家仓库网格、时钟调速或 5 项真人专属天灾；外部模型输出经 `parseAIAction()` 严格白名单与安全整数校验，超时或异常自动跳过当回合。
- **本地 Node 实网对照（`XAI_API_KEY`）**：默认指向 `https://api.x.ai/v1/chat/completions` 与 `grok-4.7`（支持 `MARKET_AI_MODEL` / `MARKET_AI_BASE_URL` 覆盖）。

### `Seed 42` 同种子实测对照战报（360 回合 · 242 参与者）

执行 `npm run cli:benchmark -- --seed 42`（在 `darkzone-market/` 目录实测，初始资产 `60,022`）：

| 对照策略 / 角色 | 最终排名 | 保守总资产 | 净资产变化 | 期末可用现金 | 指令 / 成交特征 |
| --- | :---: | :---: | :---: | :---: | --- |
| `active`（主动择时跑商策略） | **#4 / 242** | **98,934** | **+38,912** | 89,399 | 42 条指令 · 35 笔直接成交 |
| `passive-supply`（仅领货不交易） | #74 / 242 | 69,194 | +9,172 | 12,036 | 0 条主动指令 · 仅靠周期补给 |
| `passive-rest`（全程休战躺平） | #147 / 242 | 59,932 | -90 | 30,000 | 1 条休战指令 · 无产出无损耗 |
| `xAI Grok`（Local Mock 兜底） | #190–192 / 242 | 55,475–58,077 | -1,945 ~ -4,547 | — | 12–14 条 AI 自主采样决策 |
| **240 NPC 中位数参考** | ~#121 / 242 | 62,798–66,684 | +2,776 ~ +6,662 | — | 错峰自主交易、换装与休战 |

---

## 本地运行与开发验证

需要 **Node.js 24+**。更多游戏指令与集成细节请见 [`darkzone-market/README.md`](darkzone-market/README.md) 与 [`darkzone-market/docs/protocol.md`](darkzone-market/docs/protocol.md)。

```sh
# 1. 构建无头市场内核并运行验证
cd darkzone-market
npm ci
npm run check:engine
npm test
npm run test:replay
npm run build

# 2. 启动正式前端 UI（Vite + React + TypeScript）
cd web
npm ci
npm run dev
# 或生产构建并一键启动本地静态服务（Windows 亦可直接双击 web/start-web.bat）
npm run build && node serve-local.mjs

# 3. 运行无头 CLI 与 xAI Grok 对照基准
cd ..
npm run cli:play -- --lang zh --mock-ai
npm run cli:benchmark -- --seed 42
# 配置密钥后运行真实 xAI Grok 4.7 对照：
# export XAI_API_KEY="your-key"
# npm run cli:benchmark -- --seed 42 --live-ai
```

---

<details>
<summary><strong>其他早期沙盒与归档项目（Visual CPU / Pathfinding / Orderbook Micro / V1 Archives）</strong></summary>

本仓库早期用于沉淀确定性模拟、寻路与微观撮合实验的独立沙盒和历史原型归档如下：

- **[Visual CPU Sandbox](visual-cpu-sandbox/)**：16 位虚拟指令集、汇编器与 8×8 像素显示器沙盒，支持单周期/单指令步进、断点调试与像素动画编译。
- **[Pathfinding Arena](pathfinding-arena/)**：A*、Dijkstra、BFS 与贪心最佳优先搜索同图同钟对比沙盒，支持地形权重编辑与随机种子复现。
- **[Orderbook Micro](orderbook-micro/)**：零依赖单文件订单簿微观撮合原型，用于演示市价扫盘时的平均成交价与流动性耗尽过程。
- **[Early Darkzone Market Prototype](archive/darkzone-market-antigravity-v1/)**：早期三物资浏览器市场原型与独立终端布局归档。
- **[Three-Asset Darkzone Market](archive/darkzone-market-codex-v1/)**：三物资共享整数账本、宏观冲击与凯利仓位对照归档版本（已迁移演进为当前七物资 `darkzone-market`）。

</details>
