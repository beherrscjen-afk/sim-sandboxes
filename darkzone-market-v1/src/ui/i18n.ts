import { createContext, useContext } from 'react';
import {
  AgentRole,
  AssetId,
  EventLevel,
  EventLogItem,
  GrokMode,
  LiquidityStatus,
  OrderReceipt,
  OrderStatus,
  RejectReason,
  ShockType,
  Side,
} from '../engine/index.ts';

export type Lang = 'zh' | 'en';

export type AutoPriceSourceKind =
  | 'ASK_WALL'
  | 'BID_WALL'
  | 'ASK_LEVEL'
  | 'BID_LEVEL'
  | 'BEST_BID'
  | 'LAST_REF';

export type AutoPriceRuleKind =
  | 'SELL_UNDERCUT'
  | 'BUY_UNDERCUT_ASK'
  | 'BUY_OUTBID_BID'
  | 'WALL_MINUS_1';

export interface AutoPriceHintInfo {
  rule: AutoPriceRuleKind;
  sourceKind: AutoPriceSourceKind;
  sourcePrice: number;
  targetPrice: number;
}

export function detectInitialLang(): Lang {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'en';
}

export interface I18nContextValue {
  lang: Lang;
  toggleLang: () => void;
  setLang: (lang: Lang) => void;
}

export const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  toggleLang: () => {},
  setLang: () => {},
});

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export const ASSET_I18N: Record<
  Lang,
  Record<AssetId, { short: string; name: string; category: string }>
> = {
  zh: {
    RELIC: { short: '密钥', name: '顶级密钥', category: '高风险稀缺资产' },
    CORE: { short: '核心', name: '战术核心', category: '中风险核心物资' },
    MEDS: { short: '医疗', name: '战地医疗包', category: '基础消耗品' },
  },
  en: {
    RELIC: { short: 'RELIC', name: 'Apex Keycard', category: 'High-Risk Scarce' },
    CORE: { short: 'CORE', name: 'Tactical Core', category: 'Mid-Risk Material' },
    MEDS: { short: 'MEDS', name: 'Combat Stim', category: 'Base Consumable' },
  },
};

export const UI_TEXT = {
  zh: {
    docTitle: '暗区市场 // 量化交易与宏观策略终端',
    brandTitle: '暗区市场 // 量化终端',
    tickPrefix: '周期',
    runPrefix: '轮次',
    play: '运行',
    pause: '暂停',
    reset: '重置',
    resetTitle: '使用确定性种子重置模拟',
    langSwitchLabel: '中文 / EN',
    grokMode: {
      GROK_LIVE: 'Grok 实盘',
      LOCAL_FALLBACK: '本地回退',
      LOCAL: '本地策略',
      OFF: 'AI 关闭',
    } as Record<GrokMode, string>,
    chart: {
      bid: '买一',
      ask: '卖一',
      spread: '价差',
      high: '最高',
      low: '最低',
      vol: '成交量',
      prodCons: '产 / 销',
      illiquid: '流动性枯竭',
      currency: 'CR',
    },
    book: {
      title: '五档盘口',
      top5: '买卖五档',
      price: '委托价',
      qty: '数量',
      cum: '累计',
      spread: '盘口价差',
      mid: '中间价',
      noAsks: '暂无卖盘挂单',
      noBids: '暂无买盘挂单',
      tick: '周期',
      execPrice: '成交价',
      tax: '税费',
      awaitingTrade: '等待首笔成交...',
      clickFillTip: '点击按暗区快捷规则自动定价并切至限价单',
      wallBadge: '主力墙',
      wallTip: '当前挂单量最大的主力档位；点击按暗区快捷规则定价',
    },
    macro: {
      title: '宏观监控 & 凯利对照',
      m2: '货币总量 (M2)',
      netMint: '净增发',
      cpiInfl: 'CPI 通胀 (50t)',
      cpiIdx: '物价指数',
      tradeTax: '交易税率',
      recycled: '已回流',
      gini: '基尼系数 (1秒)',
      dropRate: '爆率',
      treasuryCash: '公共财政现金',
      taxCollected: '累计税收',
      reserveStock: '战略库存储备',
      panicLevel: '恐慌等级',
      stockShort: { R: '秘', C: '核', M: '消' },
      liquidity: {
        HEALTHY: '流动性充沛',
        SUPPORTED: '财政托底中',
        STRESSED: '流动性紧张',
        EXHAUSTED: '流动性枯竭',
      } as Record<LiquidityStatus, string>,
      kellyTitle: '凯利公式 vs 激进仓位（同源随机抽样）',
      winProb: '胜率',
      edge: '净优势',
      metric: '指标',
      kellyHead: '凯利组 (上限25%)',
      aggroHead: '激进组 (满仓预算)',
      equity: '账户净值',
      maxDd: '最大回撤',
      bankrupt: '破产率',
      raidSkip: '出击/跳过',
    },
    godMode: {
      title: '上帝视角宏观冲击',
      bounded: '双向档位调控',
      stepDownTip: '降档回退 1 层',
      stepUpTip: '升档叠加 1 层',
      shocks: {
        QE_MINT: { title: '货币超发', desc: '+放水增发 / -缩表回笼' },
        DROP_HALVE: { title: '产出腰斩', desc: '按 50% 逐层削减/恢复爆率' },
        TAX_DOUBLE: { title: '交易税翻倍', desc: '税率双向翻倍（旧单保持锁定）' },
        PANIC_RUMOR: { title: '市场恐慌', desc: '双向调节抛压与做市价差' },
      } as Record<ShockType, { title: string; desc: string }>,
      tickUnit: 't',
      grokHeader: 'GROK 策略中枢',
      enable: '启用',
      disable: '停用',
      keyBtn: '密钥',
      keyTip: '仅内存存储 xAI API 配置',
      apiKeyPh: 'xAI API Key（仅存内存）',
      modelPh: '模型名',
      baseUrlPh: '接口 Base URL / 代理地址',
      save: '保存',
      actPrefix: '动作',
      liveLabel: '实盘',
    },
    ticket: {
      title: '玩家下单与持仓',
      pnl: '盈亏',
      buy: '买入',
      sell: '卖出',
      limit: '限价单',
      market: '市价单',
      price: '价格',
      mktPlaceholder: '市价扫盘',
      bidBtn: '买一',
      askBtn: '卖一',
      wallMinus1Btn: '大单-1',
      wallMinus1Tip: '按当前卖盘主力大单墙价格减 1 定价（无卖盘时降级取买一或最新价 - 1）',
      minus1Tip: '价格 -1',
      plus1Tip: '价格 +1',
      qty: '数量',
      maxBtn: '全仓',
      maxBuyTip: '按当前价格（含预估税费）填入可用资金最大可买整数份数',
      maxSellTip: '一键填入当前标的全部可用持仓',
      est: '预估',
      tax: '税费',
      ready: '等待提交委托单。',
      availCash: '可用资金',
      frozenCash: '冻结资金',
      totalEquity: '账户净值',
      openOrders: '当前挂单',
      holdSuffix: '持仓',
      colAsset: '标的',
      colSide: '方向',
      colPrice: '价格',
      colRem: '剩余',
      colTaxLock: '锁定税率',
      colAct: '操作',
      noOrders: '暂无玩家挂单。',
      cancelBtn: '撤单',
      filledLabel: '成交',
      remLabel: '剩余',
      status: {
        FILLED: '全成',
        PARTIAL: '部成',
        OPEN: '挂单中',
        CANCELLED: '已撤',
        REJECTED: '拒单',
      } as Record<OrderStatus, string>,
      reasons: {
        INVALID_PRICE: '委托价格无效',
        INVALID_QTY: '数量须为正整数',
        UNKNOWN_ACCOUNT: '未知账户',
        INSUFFICIENT_FUNDS: '可用资金不足',
        INSUFFICIENT_INVENTORY: '可用库存不足',
        MAX_OPEN_ORDERS: '达挂单上限',
        SELF_TRADE_PREVENTED: '拦截自成交',
        EMPTY_BOOK: '对手盘空盘',
        ORDER_NOT_FOUND: '订单不存在',
        UNAUTHORIZED_CANCEL: '无权撤单',
        OVERFLOW_GUARD: '金额超限',
      } as Record<RejectReason, string>,
    },
    feed: {
      eventsTitle: '系统与宏观事件流',
      leadersTitle: 'AGENT 净值排行 (1秒)',
      eventsTab: '事件流',
      leadersTab: '富豪榜',
      colAccount: '账户',
      colRole: '角色',
      colEquity: '总净值',
      levels: {
        INFO: '信息',
        WARN: '预警',
        SHOCK: '冲击',
        POLICY: '政策',
        TRADE: '成交',
      } as Record<EventLevel, string>,
      roles: {
        PLAYER: '玩家',
        MM: '做市商',
        RAIDER: '出击者',
        SCALPER: '倒爷',
        MOMENTUM: '动量客',
        TREASURY: '公共账户',
      } as Record<AgentRole, string>,
    },
  },
  en: {
    docTitle: 'DARKZONE // Quantitative Market Simulator',
    brandTitle: 'DARKZONE // MKT-SIM',
    tickPrefix: 'TICK',
    runPrefix: 'RUN',
    play: 'PLAY',
    pause: 'PAUSE',
    reset: 'RESET',
    resetTitle: 'Reset simulation with deterministic seed',
    langSwitchLabel: '中文 / EN',
    grokMode: {
      GROK_LIVE: 'GROK LIVE',
      LOCAL_FALLBACK: 'LOCAL FALLBACK',
      LOCAL: 'LOCAL POLICY',
      OFF: 'AI OFF',
    } as Record<GrokMode, string>,
    chart: {
      bid: 'Bid',
      ask: 'Ask',
      spread: 'Spread',
      high: 'High',
      low: 'Low',
      vol: 'Vol',
      prodCons: 'Prod/Cons',
      illiquid: 'ILLIQUID',
      currency: 'CR',
    },
    book: {
      title: 'L2 ORDER BOOK',
      top5: 'TOP 5 DEPTH',
      price: 'Price',
      qty: 'Qty',
      cum: 'Cum',
      spread: 'SPREAD',
      mid: 'MID',
      noAsks: 'No resting asks',
      noBids: 'No resting bids',
      tick: 'Tick',
      execPrice: 'Price',
      tax: 'Tax',
      awaitingTrade: 'Awaiting first trade...',
      clickFillTip: 'Click to auto-price in limit order ticket',
      wallBadge: 'WALL',
      wallTip: 'Main order wall (max qty); click to auto-price',
    },
    macro: {
      title: 'MACRO TELEMETRY & KELLY BENCHMARK',
      m2: 'Money Supply (M2)',
      netMint: 'Mint',
      cpiInfl: 'CPI Inflation (50t)',
      cpiIdx: 'CPI',
      tradeTax: 'Trade Tax',
      recycled: 'Recyc',
      gini: 'Gini Coeff (1s)',
      dropRate: 'Drop',
      treasuryCash: 'Treasury Cash',
      taxCollected: 'Tax',
      reserveStock: 'Reserve Stock',
      panicLevel: 'Panic',
      stockShort: { R: 'R', C: 'C', M: 'M' },
      liquidity: {
        HEALTHY: 'HEALTHY',
        SUPPORTED: 'SUPPORTED',
        STRESSED: 'STRESSED',
        EXHAUSTED: 'EXHAUSTED',
      } as Record<LiquidityStatus, string>,
      kellyTitle: 'KELLY VS AGGRESSIVE (IDENTICAL RNG)',
      winProb: 'Win',
      edge: 'Edge',
      metric: 'Metric',
      kellyHead: 'Kelly (Cap 25%)',
      aggroHead: 'Aggro (100% Budget)',
      equity: 'Equity',
      maxDd: 'Max DD',
      bankrupt: 'Bankrupt',
      raidSkip: 'Raid/Skip',
    },
    godMode: {
      title: 'GOD-MODE MACRO SHOCKS',
      bounded: 'BIDIRECTIONAL LEVELS',
      stepDownTip: 'Step down 1 level',
      stepUpTip: 'Step up 1 level',
      shocks: {
        QE_MINT: { title: 'QE Mint', desc: '+Mint / -QT cash contraction' },
        DROP_HALVE: { title: 'Drop ÷2', desc: 'Halve / restore loot drop yield' },
        TAX_DOUBLE: { title: 'Tax ×2', desc: '2x tax steps (old orders kept)' },
        PANIC_RUMOR: { title: 'Panic Rumor', desc: 'Adjust sell-off & MM spread' },
      } as Record<ShockType, { title: string; desc: string }>,
      tickUnit: 't',
      grokHeader: 'GROK POLICY GOVERNOR',
      enable: 'Enable',
      disable: 'Disable',
      keyBtn: 'Key',
      keyTip: 'Memory-only xAI API configuration',
      apiKeyPh: 'xAI API Key (RAM only)',
      modelPh: 'Model',
      baseUrlPh: 'Base URL / Proxy',
      save: 'Save',
      actPrefix: 'ACT',
      liveLabel: 'Live',
    },
    ticket: {
      title: 'PLAYER EXECUTION & PORTFOLIO',
      pnl: 'PnL',
      buy: 'BUY',
      sell: 'SELL',
      limit: 'LIMIT',
      market: 'MARKET',
      price: 'Price',
      mktPlaceholder: 'MKT SWEEP',
      bidBtn: 'Bid',
      askBtn: 'Ask',
      wallMinus1Btn: 'Wall-1',
      wallMinus1Tip: 'Price at largest ask wall - 1 (fallback: best bid or last - 1)',
      minus1Tip: 'Price -1',
      plus1Tip: 'Price +1',
      qty: 'Qty',
      maxBtn: 'MAX',
      maxBuyTip: 'Fill max affordable shares at current price (incl. est. tax)',
      maxSellTip: 'Fill all available holdings for this asset',
      est: 'Est',
      tax: 'Tax',
      ready: 'Ready to execute order.',
      availCash: 'Avail Cash',
      frozenCash: 'Frozen Cash',
      totalEquity: 'Total Equity',
      openOrders: 'Open Orders',
      holdSuffix: 'HOLD',
      colAsset: 'Asset',
      colSide: 'Side',
      colPrice: 'Price',
      colRem: 'Rem',
      colTaxLock: 'Tax Lock',
      colAct: 'Act',
      noOrders: 'No resting player orders.',
      cancelBtn: 'Cxl',
      filledLabel: 'Filled',
      remLabel: 'Rem',
      status: {
        FILLED: 'FILLED',
        PARTIAL: 'PARTIAL',
        OPEN: 'OPEN',
        CANCELLED: 'CANCELLED',
        REJECTED: 'REJECTED',
      } as Record<OrderStatus, string>,
      reasons: {
        INVALID_PRICE: 'INVALID_PRICE',
        INVALID_QTY: 'INVALID_QTY',
        UNKNOWN_ACCOUNT: 'UNKNOWN_ACCOUNT',
        INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
        INSUFFICIENT_INVENTORY: 'INSUFFICIENT_INVENTORY',
        MAX_OPEN_ORDERS: 'MAX_OPEN_ORDERS',
        SELF_TRADE_PREVENTED: 'SELF_TRADE_PREVENTED',
        EMPTY_BOOK: 'EMPTY_BOOK',
        ORDER_NOT_FOUND: 'ORDER_NOT_FOUND',
        UNAUTHORIZED_CANCEL: 'UNAUTHORIZED_CANCEL',
        OVERFLOW_GUARD: 'OVERFLOW_GUARD',
      } as Record<RejectReason, string>,
    },
    feed: {
      eventsTitle: 'SYSTEM & SHOCK LOG',
      leadersTitle: 'AGENT EQUITY RANK (1S)',
      eventsTab: 'Events',
      leadersTab: 'Top Agents',
      colAccount: 'Account',
      colRole: 'Role',
      colEquity: 'Equity',
      levels: {
        INFO: 'INFO',
        WARN: 'WARN',
        SHOCK: 'SHOCK',
        POLICY: 'POLICY',
        TRADE: 'TRADE',
      } as Record<EventLevel, string>,
      roles: {
        PLAYER: 'PLAYER',
        MM: 'MM',
        RAIDER: 'RAIDER',
        SCALPER: 'SCALPER',
        MOMENTUM: 'MOMENTUM',
        TREASURY: 'TREASURY',
      } as Record<AgentRole, string>,
    },
  },
} as const;

export function formatSubmitButtonLabel(
  side: Side,
  orderType: 'LIMIT' | 'MARKET',
  asset: AssetId,
  lang: Lang,
): string {
  if (lang === 'en') {
    return `${side} ${orderType} ${asset}`;
  }
  const typeZh = orderType === 'LIMIT' ? '限价' : '市价';
  const sideZh = side === 'BUY' ? '买入' : '卖出';
  return `${typeZh}${sideZh} ${ASSET_I18N.zh[asset].name}`;
}

export function formatReceiptBanner(receipt: OrderReceipt, lang: Lang): string {
  const t = UI_TEXT[lang].ticket;
  const st = t.status[receipt.status];
  const reasonStr = receipt.reason ? ` (${t.reasons[receipt.reason]})` : '';
  return `[${st}] ${t.filledLabel} ${receipt.filledQty}/${receipt.requestedQty} | ${t.remLabel} ${receipt.remainingQty}${reasonStr}`;
}

export function formatAutoPriceHint(info: AutoPriceHintInfo, lang: Lang): string {
  const srcLabels: Record<Lang, Record<AutoPriceSourceKind, string>> = {
    zh: {
      ASK_WALL: '卖盘主力墙',
      BID_WALL: '买盘主力墙',
      ASK_LEVEL: '卖档',
      BID_LEVEL: '买档',
      BEST_BID: '买一',
      LAST_REF: '最新价',
    },
    en: {
      ASK_WALL: 'Ask Wall',
      BID_WALL: 'Bid Wall',
      ASK_LEVEL: 'Ask',
      BID_LEVEL: 'Bid',
      BEST_BID: 'Best Bid',
      LAST_REF: 'Last',
    },
  };
  const src = srcLabels[lang][info.sourceKind];
  const srcPx = info.sourcePrice.toLocaleString('en-US');
  const tgtPx = info.targetPrice.toLocaleString('en-US');

  if (lang === 'zh') {
    if (info.rule === 'SELL_UNDERCUT') {
      return `已按${src} ${srcPx} 减1抢卖定价 → ${tgtPx}`;
    }
    if (info.rule === 'BUY_UNDERCUT_ASK') {
      return `已按${src} ${srcPx} 减1压价买 → ${tgtPx}`;
    }
    if (info.rule === 'BUY_OUTBID_BID') {
      return `已按${src} ${srcPx} 加1抢排队买 → ${tgtPx}`;
    }
    return `已按${src} ${srcPx} 减1定价 → ${tgtPx}`;
  }

  if (info.rule === 'SELL_UNDERCUT') {
    return `Auto-priced ${tgtPx} (${src} ${srcPx} - 1 undercut)`;
  }
  if (info.rule === 'BUY_UNDERCUT_ASK') {
    return `Auto-priced ${tgtPx} (${src} ${srcPx} - 1)`;
  }
  if (info.rule === 'BUY_OUTBID_BID') {
    return `Auto-priced ${tgtPx} (${src} ${srcPx} + 1 queue)`;
  }
  return `Wall-1 priced ${tgtPx} (${src} ${srcPx} - 1)`;
}

export function localizeGrokAction(action: string, lang: Lang): string {
  if (lang === 'en') return action;
  if (action === 'STANDBY') return '待命';
  if (action === 'DISABLED') return '已停用';
  if (action === 'HOLD') return '维持观望';
  if (action === 'NOOP') return '无操作';
  if (action === 'RECYCLE_TAX') return '税收回流';
  const supportMatch = action.match(/^TREASURY_SUPPORT\((RELIC|CORE|MEDS)\)$/);
  if (supportMatch) {
    return `财政托底(${ASSET_I18N.zh[supportMatch[1] as AssetId].short})`;
  }
  if (action === 'TREASURY_SUPPORT') return '财政托底';
  const taxMatch = action.match(/^ADJUST_TAX\(([+-]?\d+)bps\)$/);
  if (taxMatch) return `调税(${taxMatch[1]}bps)`;
  if (action === 'ADJUST_TAX_BPS') return '税率微调';
  if (action === 'TRIGGER_SHOCK') return '触发冲击';
  return action;
}

export function localizeGrokReason(reason: string, lang: Lang): string {
  if (lang === 'en') return reason;

  let m = reason.match(/^Local policy: macro balanced at tick (\d+)\.$/);
  if (m) return `本地策略：第 ${m[1]} 周期宏观指标均衡，维持当前参数。`;

  m = reason.match(/^Local policy: CPI inflation ([\d.-]+)% > 8%, tightening tax \+50 bps\.$/);
  if (m) return `本地策略：CPI 通胀 ${m[1]}% > 8%，上调交易税 +50 bps 抑制过热。`;

  m = reason.match(/^Local policy: easing friction -50 bps at tick (\d+) to stabilize turnover\.$/);
  if (m) return `本地策略：第 ${m[1]} 周期下调税率 -50 bps 以稳定市场流动性。`;

  m = reason.match(/^Local policy: (RELIC|CORE|MEDS) book thin \((\d+)t\)\.$/);
  if (m) return `本地策略：${ASSET_I18N.zh[m[1] as AssetId].name} 盘口趋薄（${m[2]} 周期），触发财政托底。`;

  m = reason.match(/^Local policy: Treasury cash ([\d,]+) CR recycled to Raiders\.$/);
  if (m) return `本地策略：公共财政留存 ${m[1]} CR 盈余，触发税收定向回流。`;

  if (reason === 'Local deterministic policy heuristic ready.') {
    return '本地确定性宏观策略中枢就绪。';
  }
  if (reason === 'Run reset; local policy heuristic active.') {
    return '模拟已重置；本地确定性策略运行中。';
  }
  if (reason === 'Run reset; live Grok awaiting next policy check.') {
    return '模拟已重置；等待下次 Grok 实盘策略轮询。';
  }
  if (reason.startsWith('AI Policy Governor disabled')) {
    return 'AI 宏观策略中枢已被手动停用。';
  }
  if (reason.startsWith('Live key loaded in memory')) {
    return 'API Key 已加载至内存，等待下次策略评估窗口。';
  }
  if (reason.startsWith('Memory API key updated')) {
    return '内存 API Key 已更新，等待实盘校验。';
  }
  if (reason.startsWith('Cleared API key')) {
    return '已清空内存 Key，切换为本地确定性策略规则。';
  }
  if (reason.startsWith('Running local deterministic policy rules')) {
    return '当前无 API Key，使用本地确定性策略规则运行。';
  }
  m = reason.match(/\[Fallback:\s*(.+)\]$/);
  if (m) {
    return `已自动回退本地策略（原因：${m[1]}）`;
  }
  return reason;
}

const SHOCK_NAME_ZH: Record<string, string> = {
  'QE Monetary Expansion': '货币超发',
  'Loot Drop Halved': '产出爆率腰斩',
  'Trade Tax Doubled': '交易税翻倍',
  'Market Panic Rumor': '市场恐慌谣言',
};

function localizeShockSource(src: string): string {
  if (src === 'USER') return '手动';
  if (src === 'GROK') return 'Grok';
  return '系统';
}

function localizeOrderResultMsg(msg: string): string {
  let m = msg.match(/^Filled (\d+) (RELIC|CORE|MEDS)\.$/);
  if (m) return `全部成交 ${m[1]} ${ASSET_I18N.zh[m[2] as AssetId].short}`;

  m = msg.match(/^Resting (\d+) (RELIC|CORE|MEDS) on book\.$/);
  if (m) return `挂单 ${m[1]} ${ASSET_I18N.zh[m[2] as AssetId].short}`;

  m = msg.match(/^Filled (\d+), resting (\d+) (RELIC|CORE|MEDS)\.$/);
  if (m) return `成交 ${m[1]}，余 ${m[2]} ${ASSET_I18N.zh[m[3] as AssetId].short} 挂单`;

  m = msg.match(/^Filled (\d+), cancelled (\d+) \((.+)\)\.$/);
  if (m) {
    const r = UI_TEXT.zh.ticket.reasons[m[3] as RejectReason] ?? m[3];
    return `成交 ${m[1]}，撤销余量 ${m[2]}（${r}）`;
  }

  m = msg.match(/^Rejected \((.+)\): 0 filled, (\d+) cancelled\.$/);
  if (m) {
    const r = UI_TEXT.zh.ticket.reasons[m[1] as RejectReason] ?? m[1];
    return `拒单（${r}）`;
  }

  if (msg.startsWith('Insufficient cash:')) {
    return UI_TEXT.zh.ticket.reasons.INSUFFICIENT_FUNDS;
  }
  if (msg.startsWith('Insufficient ')) {
    return UI_TEXT.zh.ticket.reasons.INSUFFICIENT_INVENTORY;
  }
  if (msg.startsWith('Empty ')) {
    return UI_TEXT.zh.ticket.reasons.EMPTY_BOOK;
  }
  if (msg.startsWith('Market buy blocked:')) {
    return UI_TEXT.zh.ticket.reasons.SELF_TRADE_PREVENTED;
  }
  if (msg.startsWith('Limit price must be')) {
    return UI_TEXT.zh.ticket.reasons.INVALID_PRICE;
  }
  if (msg.startsWith('Order quantity must be')) {
    return UI_TEXT.zh.ticket.reasons.INVALID_QTY;
  }
  if (msg.startsWith('Open order cap')) {
    return UI_TEXT.zh.ticket.reasons.MAX_OPEN_ORDERS;
  }
  if (msg.startsWith('Order value exceeds')) {
    return UI_TEXT.zh.ticket.reasons.OVERFLOW_GUARD;
  }
  return msg;
}

export function localizeEventMessage(ev: EventLogItem, lang: Lang): string {
  if (lang === 'en') return ev.message;
  const msg = ev.message;

  let m = msg.match(/^Simulation run #(\d+) initialized \(seed=(\d+)\)\.$/);
  if (m) return `模拟轮次 #${m[1]} 已初始化（随机种子 ${m[2]}）。`;

  m = msg.match(/^AI Policy Governor (enabled|disabled)\.$/);
  if (m) return `AI 宏观策略中枢已${m[1] === 'enabled' ? '启用' : '停用'}。`;

  m = msg.match(/^Treasury recycled ([\d,]+) CR tax surplus \((\d+) CR\/raider\)\.$/);
  if (m) return `公共账户回流税收盈余 ${m[1]} CR（每名出击者分得 ${m[2]} CR）。`;

  m = msg.match(
    /^Policy adjusted base trade tax offset by ([+-]?\d+) bps \(effective ([\d.]+)%\)\.$/,
  );
  if (m) return `策略微调基础税率 ${m[1]} bps（当前有效税率 ${m[2]}%）。`;

  m = msg.match(/^\[(\w+)\] (.+?) stack ceiling \((\d+\/\d+)\) reached; duration refreshed\.$/);
  if (m) {
    const label = SHOCK_NAME_ZH[m[2]] ?? m[2];
    return `[${localizeShockSource(m[1])}] ${label}已达叠加上限（${m[3]}），刷新持续时间。`;
  }

  m = msg.match(/^\[(\w+)\] QE Monetary Expansion \((\d+\/\d+)\): \+([\d,]+) CR minted\.$/);
  if (m) return `[${localizeShockSource(m[1])}] 货币超发（${m[2]}）：新印增发 +${m[3]} CR。`;

  m = msg.match(
    /^\[(\w+)\] QT Liquidity Contraction \((\d+) -> (\d+\/\d+)\): -([\d,]+) CR withdrawn\.$/,
  );
  if (m) return `[${localizeShockSource(m[1])}] 缩表回笼流动性（${m[2]} → ${m[3]}）：安全回笼 -${m[4]} CR。`;

  m = msg.match(/^\[(\w+)\] Loot Drop Halved \((\d+\/\d+)\): effective loot yield ([\d.]+)%\.$/);
  if (m) return `[${localizeShockSource(m[1])}] 产出爆率腰斩（${m[2]}）：当前有效爆率 ${m[3]}%。`;

  m = msg.match(
    /^\[(\w+)\] Loot Drop Halved eased \((\d+) -> (\d+\/\d+)\): effective loot yield ([\d.]+)%\.$/,
  );
  if (m) return `[${localizeShockSource(m[1])}] 产出腰斩回退（${m[2]} → ${m[3]}）：有效爆率恢复至 ${m[4]}%。`;

  m = msg.match(
    /^\[(\w+)\] Trade Tax Doubled \((\d+\/\d+)\): trade tax now ([\d.]+)% \(existing open orders keep locked rates\)\.$/,
  );
  if (m) return `[${localizeShockSource(m[1])}] 交易税翻倍（${m[2]}）：当前税率 ${m[3]}%（已有挂单沿用锁定税率）。`;

  m = msg.match(
    /^\[(\w+)\] Trade Tax Doubled eased \((\d+) -> (\d+\/\d+)\): trade tax now ([\d.]+)% \(existing open orders keep locked rates\)\.$/,
  );
  if (m) return `[${localizeShockSource(m[1])}] 交易税翻倍回退（${m[2]} → ${m[3]}）：当前税率降至 ${m[4]}%（已有挂单保持原锁定税率）。`;

  m = msg.match(/^\[(\w+)\] Market Panic Rumor \((\d+\/\d+)\): panic pressure level (\d+)\.$/);
  if (m) return `[${localizeShockSource(m[1])}] 市场恐慌谣言（${m[2]}）：恐慌压力升至 ${m[3]} 级。`;

  m = msg.match(
    /^\[(\w+)\] Market Panic Rumor eased \((\d+) -> (\d+\/\d+)\): panic pressure level (\d+)\.$/,
  );
  if (m) return `[${localizeShockSource(m[1])}] 市场恐慌缓和（${m[2]} → ${m[3]}）：恐慌压力降至 ${m[4]} 级。`;

  m = msg.match(/^(.+?) subsided\.$/);
  if (m) {
    const label = SHOCK_NAME_ZH[m[1]] ?? m[1];
    return `${label}冲击效果已消退。`;
  }

  m = msg.match(/^(BUY|SELL) (LIMIT|MARKET) (\d+) (RELIC|CORE|MEDS)(?: @ (\d+))? -> (.+)$/);
  if (m) {
    const side = m[1] === 'BUY' ? '买入' : '卖出';
    const type = m[2] === 'LIMIT' ? '限价' : '市价';
    const asset = ASSET_I18N.zh[m[4] as AssetId].short;
    const pricePart = m[5] ? ` @ ${m[5]}` : '';
    return `${type}${side} ${m[3]} ${asset}${pricePart} -> ${localizeOrderResultMsg(m[6])}`;
  }

  m = msg.match(/^Cancelled order #(\d+)\.$/);
  if (m) return `已撤销委托单 #${m[1]} 并解冻额度。`;

  m = msg.match(/^Order #(\d+) not found on (RELIC|CORE|MEDS)\.$/);
  if (m) return `撤单失败：${ASSET_I18N.zh[m[2] as AssetId].short} 盘口未找到委托 #${m[1]}。`;

  m = msg.match(/^Account .+ cannot cancel order #(\d+)\.$/);
  if (m) return `撤单失败：无权撤销委托 #${m[1]}。`;

  m = msg.match(
    /^Empty (bid|ask) book on (RELIC|CORE|MEDS) \((\d+)t\): Treasury supplied ([\d,]+) CR to (.+)\.$/,
  );
  if (m) {
    const sideZh = m[1] === 'bid' ? '买盘' : '卖盘';
    return `${ASSET_I18N.zh[m[2] as AssetId].short}${sideZh}连续空盘 ${m[3]} 周期：财政向 ${m[5]} 补充 ${m[4]} CR。`;
  }

  m = msg.match(
    /^Empty ask book on (RELIC|CORE|MEDS) \((\d+)t\): Treasury released (\d+) (RELIC|CORE|MEDS) reserve to (.+)\.$/,
  );
  if (m) {
    return `${ASSET_I18N.zh[m[1] as AssetId].short}卖盘连续空盘 ${m[2]} 周期：财政向 ${m[5]} 拨付 ${m[3]} 库存储备。`;
  }

  if (msg.startsWith('Treasury reserve exhausted')) {
    return '公共财政储备已耗尽，盘口进入无托底流动性枯竭状态（时钟继续推进）。';
  }

  m = msg.match(/^\[(\w+)\] Treasury injected ([\d,]+) CR to (.+)\.$/);
  if (m) return `[${localizeShockSource(m[1])}] 公共账户向 ${m[3]} 注入流动性 ${m[2]} CR。`;

  m = msg.match(/^Grok Live unavailable \((.+)\); switched to local policy fallback\.$/);
  if (m) return `Grok 实盘接口不可用（${m[1]}），已平滑回退至本地策略。`;

  m = msg.match(/^Grok Live executed (\w+): (.+)$/);
  if (m) return `Grok 实盘执行 ${localizeGrokAction(m[1], 'zh')}：${m[2]}`;

  return msg;
}
