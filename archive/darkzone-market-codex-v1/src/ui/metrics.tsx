import { useState, useSyncExternalStore } from 'react'
import { Activity, Banknote, ChartNoAxesCombined, CircleHelp, Coins, Gauge, Globe, Landmark, ListOrdered, Megaphone, PackageMinus, ReceiptText, Terminal, Users, Zap } from 'lucide-react'
import { assets, type EventMessage, type Snapshot } from '../engine'
import { Heading, Modal, num, percent, sign, sim, tickText, useSlice } from './shared'

import { useAssetNames, useLang, useT } from './i18n'
import { eventText, ownerName, receiptTone, shockName } from './engineText'

function Totals({close}: {close: () => void}) {
  const t = useT()
  const {lang}=useLang()
  const names=useAssetNames()
  const d = useSlice('distribution')
  const m = useSlice('macro')
  return <Modal title={t("市场账目与排行","Market ledger & rankings")} close={close}>
    <p>{t('公共账户','Public account')} {num(m.publicCash)} · {t("净增发","Net issuance")} {num(m.minted)} · {t('累计征税','Taxes collected')} {num(m.taxes)}</p>
    <table>
      <thead><tr><th>{t("物资","Asset")}</th><th>{t("产出","Produced")}</th><th>{t("消耗","Consumed")}</th><th>{t("成交量","Volume")}</th></tr></thead>
      <tbody>{assets.map(a => <tr key={a}><td>{names[a]}</td><td>{num(m.produced[a])}</td><td>{num(m.consumed[a])}</td><td>{num(m.volume[a])}</td></tr>)}</tbody>
    </table>
    <h3>{t("账户净值排行","Account rankings")}</h3>
    <p>{t("含冻结资产，净值为零即破产。当前破产率 ","Net worth includes frozen assets. Zero NAV counts as bankruptcy. Rate ")}{percent(d.bankruptcy)}.</p>
    <ol className="ranks scroll">{d.ranking.map(a => <li key={a.name}>{ownerName(lang,a.name)}<b>{num(a.nav)}</b></li>)}</ol>
  </Modal>
}

export function MacroPanel() {
  const t = useT()
  const m = useSlice('macro')
  const d = useSlice('distribution')
  const [open,setOpen] = useState(false)
  return <section className="panel macro">
    <Heading icon={<Globe/>} text={t("宏观指标","Macro indicators")}>
      <button className="icon-btn" title={t("市场账目与排行","Market ledger & rankings")} onClick={() => setOpen(true)}><ListOrdered/></button>
    </Heading>
    <div title={t("含公共账户与冻结现金","Includes public funds and frozen cash")}><Banknote/>{t("货币总量","Money supply")}<b>{num(m.money)}</b></div>
    <div title={t("100 刻内固定篮子价格变化，含 1 芯片、3 电池、6 净水","100-tick price change for 1 chip, 3 cells and 6 water")}><Activity/>{t("通胀率","Inflation")}<b className={sign(m.inflation)}>{percent(m.inflation,true)}</b></div>
    <div title={t("累计征收，每 50 刻回流","Recycled every 50 ticks")}><Landmark/>{t('已回流税款','Taxes recycled')}<b>{num(m.recycled)}</b></div>
    <div><Users/>{t("基尼系数","Gini coefficient")}<b>{d.gini?.toFixed(3) ?? '—'}</b></div>
    <div><Gauge/>{t("流动性","Liquidity")}<b className={{normal:'up',thin:'gold',exhausted:'down'}[m.liquidity]}><i className="dot"/>{{normal:t('正常','Normal'),thin:t('紧张','Thin'),exhausted:t('枯竭','Exhausted')}[m.liquidity]}</b></div>
    {open && <Totals close={() => setOpen(false)}/>}
  </section>
}

const series = ['kelly','aggressive'] as const
const compact = Intl.NumberFormat('en-US', {notation:'compact',maximumFractionDigits:1})
function NavChart({history}: Pick<Snapshot['comparison'],'history'>) {
  const t = useT()
  const values = history.flatMap(row => [row.kelly,row.aggressive])
  const max = Math.max(...values)
  const min = Math.min(...values)
  const y = (v:number) => min === max ? 50 : 90 - 80 * (v - min) / (max - min)
  const last = history.at(-1)!
  return <div className="nav-chart" title={tickText(history[0].tick) + ' – ' + tickText(last.tick)}>
    <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-label={t("平均净值随模拟时间变化","Mean NAV over simulated time")}>
      {[10,50,90].map(h => <line key={h} x1="0" x2="400" y1={h} y2={h} stroke="#343c49" strokeDasharray="3 4"/>)}
      {series.map(k => {
        const points = history.map((row,i) => (400 * i / Math.max(1,history.length - 1)) + ',' + y(row[k])).join(' ')
        return <g key={k} className={k}>
          <polygon fill="currentColor" fillOpacity=".045" points={'0,100 '+points+' 400,100'}/>
          <polyline fill="none" strokeWidth="1.9" stroke="currentColor" vectorEffect="non-scaling-stroke" points={points}/>
          <circle fill="currentColor" cx={400} cy={y(last[k])} r="3"/>
        </g>
      })}
    </svg>
    <div>{[max, (max+min)/2,min].map((v,i) => <span key={i}>{compact.format(v)}</span>)}</div>
  </div>
}

export function Compare() {
  const t = useT()
  const c = useSlice('comparison')
  const [open,setOpen] = useState(false)
  return <section className="panel compare">
    <Heading icon={<ChartNoAxesCombined/>} text={t("凯利公式与激进仓位","Kelly vs Aggressive")}>
      <button className="icon-btn" title={t("策略对照说明","About the strategy comparison")} onClick={() => setOpen(true)}><CircleHelp/></button>
    </Heading>
    <NavChart history={c.history}/>
    <table>
      <thead><tr><th>{t("策略","Strategy")}</th><th>{t("平均净值","Mean NAV")}</th>
        <th title={t('最大回撤','Maximum drawdown')}>{t("最大回撤","Max DD")}</th>
        <th title={t('破产率','Bankruptcy rate')}>{t("破产率","Ruin rate")}</th></tr></thead>
      <tbody>{series.map((k,i) => <tr key={k}>
        <td className={k}><i className="line"/>{i ? t('激进','Aggressive') : t('凯利','Kelly')}</td>
        <td className={k}>{num(c[k].nav)}</td><td>{percent(c[k].drawdown)}</td><td>{percent(c[k].bankruptcy)}</td>
      </tr>)}</tbody>
    </table>
    {open && <Modal title={t("策略对照","Strategy comparison")} close={() => setOpen(false)}>
      <p>{t("48 对独立虚拟账户各以 100,000 柯恩币起步。每对账户面对相同的出击机会和同一次胜负抽样，均无公共救助。","Each of the 48 pairs starts with 100,000 simulated credits per account. Paired accounts share raid opportunities and outcomes and receive no public support.")}</p>
      <p>{t("出击预算最多为两篮物资的含税成本。凯利组按净赔率算仓位，上限为净值的 15%，没有正优势就跳过。激进组投入全部可用预算。","The raid budget is capped at the tax-inclusive cost of two baskets. Kelly sizes from net odds, caps exposure at 15% of NAV and skips nonpositive edges. Aggressive commits its full available budget.")}</p>
      <p>{t("曲线为组内平均净值。最大回撤取各账户历史最大回撤的平均值，破产率是净值归零的账户占比。","The curves show mean NAV. Drawdown is the mean of individual maximum drawdowns. Bankruptcy is the share of accounts with zero NAV.")}</p>
    </Modal>}
  </section>
}

const shocks = [
  ['mint', Coins, '+10%'], ['drop', PackageMinus, '×½'],
  ['tax', ReceiptText, '×2'], ['panic', Megaphone, '−10%'],
] as const

function ShockControl({shock}: {shock: (typeof shocks)[number]}) {
  const [id,Icon,effect] = shock
  const t=useT()
  const {lang}=useLang()
  const name=shockName(lang,id)
  const count=useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().macro.shocks[id])
  const details={
    mint:t('每档增发或回笼初始货币总量的 10%','Each level issues or retires 10% of initial money'),
    drop:t('每档将出击成功率减半，升档后 200 刻到期','Each level halves raid success. An increase resets the 200-tick expiry'),
    tax:t('每档将新单税率翻倍，旧单税率锁定','Each level doubles the tax on new orders. Existing rates stay locked'),
    panic:t('每档将目标价降低 10%，并减少买入倾向','Each level reduces target prices by 10% and reduces buying interest'),
  }[id]
  return <div className={'shock ' + id} data-active={count>0} title={details} role="group" aria-label={name}>
    <Icon aria-hidden/><em>{effect}</em><b>{name}</b>
    <div className="shock-step">
      <button type="button" aria-label={t('降低','Decrease ') + name} disabled={count===0}
        onClick={() => sim.dispatch({type:'shock',shock:id,delta:-1})}>−</button>
      <output aria-label={name+t('档位',' level')}>{count}/3</output>
      <button type="button" aria-label={t('提高','Increase ') + name} disabled={count===3}
        onClick={() => sim.dispatch({type:'shock',shock:id,delta:1})}>+</button>
    </div>
  </div>
}

export function Shocks() {
  const t=useT()
  const {lang}=useLang()
  const latest = useSyncExternalStore(sim.subscribe, latestShock)
  const message=latest && eventText(latest,lang)
  const failed=latest?.kind==='retireUnavailable' || latest?.kind==='mintUnavailable'
  return <section className="panel shocks">
    <Heading icon={<Zap/>} text={t('宏观冲击','Macro shocks')}><span className="gold">{t('上帝视角','God mode')}</span></Heading>
    <div className="shock-grid">{shocks.map(s => <ShockControl key={s[0]} shock={s}/>)}</div>
    <div className="shock-feedback" role="status" aria-atomic="true" data-failed={failed} title={message}>
      {message}
    </div>
  </section>
}

function latestShock() {
  const events=sim.getSnapshot().events
  for(let i=events.length-1;i>=0;i--) {
    const message=events[i].message
    switch(message.kind) {
      case 'mint': case 'mintUnavailable': case 'retireUnavailable':
      case 'shockChanged': case 'shockExpired': case 'shockLimit': return message
    }
  }
}

function eventColor(message:Readonly<EventMessage>) {
  switch(message.kind) {
    case 'policyError': case 'drought': case 'retireUnavailable': case 'mintUnavailable': return 'down'
    case 'raid': return message.won ? 'up' : 'down'
    case 'order': return ({ error:'down',warning:'gold',filled:'up',accepted:'kelly' })[receiptTone(message.receipt)]
    case 'mint': case 'shockLimit': case 'shockChanged': return 'gold'
    default: return 'kelly'
  }
}

export function Events() {
  const t = useT()
  const {lang}=useLang()
  const events = useSlice('events')
  const run = useSlice('runId')
  return <section className="panel events">
    <Heading icon={<Terminal/>} text={t("事件日志","Event log")}><small>{events.length} / 100</small></Heading>
    <div className="scroll" key={run} tabIndex={0} aria-label={t("最近事件","Recent events")}>
      {events.slice().reverse().map((e,i) => <div className="event" key={i}>
        <span>{tickText(e.tick)}</span><i className={'dot ' + eventColor(e.message)}/><b>{eventText(e.message,lang)}</b>
      </div>)}
    </div>
  </section>
}
