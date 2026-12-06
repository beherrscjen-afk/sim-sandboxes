import type { EventMessage, OrderReason, Receipt, Shock } from '../engine'
import { num } from './shared'
import { assetName } from './i18n'

type Language = 'zh' | 'en'
type Pair = readonly [string,string]
const local = (lang:Language, zh:string,en:string) => lang === 'zh' ? zh : en

const reasons = {
  invalidQty: ["数量须为 1 至 1,000,000 的整数", "Quantity must be an integer from 1 to 1,000,000"],
  invalidTicket: ["标的、方向或订单类型无效", "Invalid asset, side, or order type"],
  unknownOwner: ["未知账户", "Unknown account"],
  invalidTimeTax: ["税率或模拟时间无效", "Invalid tax rate or simulation time"],
  invalidPrice: ["价格须为 1 至 1,000,000 的整数", "Price must be an integer from 1 to 1,000,000"],
  selfTrade: ["禁止自成交", "Self-trade blocked"],
  filled: ["全部成交", "Fully filled"],
  partialRest: ["部分成交，余量挂单", "Partial fill, remainder resting"],
  rested: ["已挂单", "Order resting"],
  emptyBook: ["对手盘为空", "No opposing orders"],
  cancelled: ["撤单成功", "Order cancelled"],
  noOrder: ["无权撤单或挂单已失效", "Order no longer active or not yours"],
  orderCap: ["已达挂单上限", "Open order limit reached"],
  idCap: ["订单编号已达上限", "Order ID limit reached"],
  cashShort: ["可用资金不足（含税）", "Insufficient available cash including tax"],
  stockShort: ["可用库存不足", "Insufficient available inventory"],
  volumeCap: ["累计交易已达安全上限", "Trade counter limit reached"],
  invalidAsset: ["无效标的", "Invalid asset"],
  queueFull: ["指令队列已满，请稍后重试", "Command queue busy. Try again."],
  invalidCommand: ["指令无效", "Invalid command"],
} satisfies Record<OrderReason,Pair>

export function receiptReason(reason:OrderReason, lang:Language, cancelledRemainder=false) {
  const [zh,en] = reasons[reason]
  return local(lang,zh,en) + (cancelledRemainder ? local(lang,'，余量已取消',' · remainder cancelled') : '')
}

const pick = (lang:Language,pair:Pair) => local(lang,...pair)
const shockLabels = {
  mint:['货币供给','Money supply'],drop:['爆率腰斩','Drop-rate cut'],
  tax:['交易税','Trade tax'],panic:['恐慌谣言','Panic rumor']
} satisfies Record<Shock,Pair>

export const shockName = (lang:Language,shock:Shock)=>pick(lang,shockLabels[shock])

export function ownerName(lang:Language,id:string) {
  if (id === 'player') return local(lang,'玩家','Player')
  const [name,no] = id.split('-')
  const roles: Record<string,Pair> = {
    maker:['做市','Maker'],raider:['突袭','Raider'],value:['倒爷','Value trader'],momentum:['动量','Momentum']
  }
  return roles[name] ? pick(lang,roles[name])+' '+no : id
}

export function receiptText(r:Readonly<Receipt>,lang:Language) {
  const label = r.asset===undefined ? '' : assetName(lang,r.asset)+' · '
  const summary = label+receiptReason(r.reason,lang,r.cancelledRemainder)
  if (r.reason==='cancelled') return summary+' · '+num(r.remaining)+local(lang,' 件',' units')
  const remainder = r.cancelledRemainder ? local(lang,'取消','Cancelled') : local(lang,'未成交','Unfilled')
  return summary+local(lang,' · 成交 ',' · Filled ')+num(r.filled)+' / '+remainder+' '+num(r.remaining)
}

export function receiptTone(r:Readonly<Receipt>) {
  if (!r.ok) return 'error'
  if (r.cancelledRemainder) return 'warning'
  return r.filled > 0 ? 'filled' : 'accepted'
}

export function eventText(event:Readonly<EventMessage>,lang:Language):string {
  const t = (zh:string,en:string)=>local(lang,zh,en)
  switch(event.kind) {
    case 'start': return t('市场启动 · 种子 ','Market opened · seed ')+event.seed
    case 'order': return receiptText(event.receipt,lang)
    case 'mint': return shockName(lang,'mint')+' · '+t('档位 ','Level ')+event.level+' · '+(event.amount>0?'+':'')+num(event.amount)
    case 'shockLimit': return shockName(lang,event.shock)+t('已达档位边界',' · level limit reached')
    case 'shockExpired': return shockName(lang,event.shock)+t('已解除',' expired')
    case 'shockChanged': return shockName(lang,event.shock)+' · '+t('档位 ','Level ')+event.level+
      (event.duration?' · '+t('剩余 ','')+event.duration+t(' 刻',' ticks left'):'')
    case 'retireUnavailable': return t('回笼取消 · 模拟交易者可用现金不足','Contraction skipped · insufficient free agent cash')
    case 'mintUnavailable': return t('增发取消 · 无接收账户或已达货币上限','Issuance skipped · no recipients or supply cap reached')
    case 'rebate': return t('税款回流 · ','Taxes recycled · ')+num(event.amount)
    case 'drought': return assetName(lang,event.asset)+' · '+(event.side==='buy'?t('现金储备耗尽','cash reserve exhausted'):t('库存储备耗尽','stock reserve exhausted'))
    case 'support': return t('公共托底 · ','Reserve support · ')+ownerName(lang,event.owner)+' +'+num(event.amount)+' '+
      (event.side==='buy'?t('现金','cash'):assetName(lang,event.asset))
    case 'raid': return ownerName(lang,event.owner)+' · '+(event.won?t('撤离成功，收获两篮物资','Extracted with two baskets'):t('出击失败，物资损失','Raid failed, supplies lost'))
    case 'policyStatus': return pick(lang,({
      off:['策略已关闭','Policy disabled'],
      missingKey:['未设置密钥 · 使用本地策略','No API key · using local policy'],
      missingSettings:['请填写端点与模型 · 使用本地策略','Endpoint and model required · using local policy'],
      invalidEndpoint:['端点无效 · 使用本地策略','Invalid endpoint · using local policy'],
      ready:['本地策略 · 等待远程请求窗口','Local policy · awaiting remote request window']
    } satisfies Record<string, Pair>)[event.status])
    case 'policyLive': return t('远程策略已连接 · 报价偏移 ','Remote policy live · quote bias ')+event.bias+' bp'
    case 'policyError': return (event.error==='http' ? 'HTTP '+event.status : pick(lang,({
      timeout:['请求超时','Request timed out'],
      network:['网络或跨域错误','Network or CORS error'],
      invalidResponse:['指令格式或幅度非法','Invalid policy response']
    } satisfies Record<string, Pair>)[event.error]))+t(' · 回退本地策略',' · using local policy')
  }
}
