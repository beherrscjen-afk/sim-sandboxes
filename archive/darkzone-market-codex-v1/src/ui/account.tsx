import { memo, useState, useSyncExternalStore } from 'react'
import { ChevronRight, List, RefreshCcw, Wallet, Zap } from 'lucide-react'
import { assets, type Asset, type Side, type Ticket } from '../engine'
import { Heading, Modal, num, sign, sim, useSlice } from './shared'

import { useAssetNames, useLang, useT } from './i18n'
import { receiptText, receiptTone } from './engineText'
import { improveQuote } from './orderPricing'
import './trade.css'

export type Quote = { asset: Asset; price: number; side: Side }

const Entry = memo(function Entry({ asset, quote }: { asset: Asset; quote: Quote | null }) {
  const t = useT()
  const names = useAssetNames()
  const spot = () => String(sim.getSnapshot().markets[asset].price)
  const [side, setSide] = useState<Side>('buy')
  const [kind, setKind] = useState<Ticket['kind']>('limit')
  const [price, setPrice] = useState(spot)
  const [qty, setQty] = useState('1')
  const [warning, setWarning] = useState<'size' | 'spread' | null>(null)
  const [appliedQuote, setAppliedQuote] = useState<Quote | null>(null)
  if (appliedQuote !== quote) {
    setAppliedQuote(quote)
    if (quote?.asset === asset) {
      setSide(quote.side)
      setKind('limit')
      setPrice(String(quote.price))
      setWarning(null)
    }
  }
  const market = kind === 'market'
  const fillMax = () => {
    const max = sim.maxOrderQty({ asset, side, kind, price: market ? undefined : Number(price) })
    setWarning(max === 0 ? 'size' : null)
    setQty(max ? String(max) : '')
  }
  const improve = () => {
    const { bids, asks } = sim.getSnapshot().markets[asset]
    const improved = improveQuote(side, bids[0]?.price, asks[0]?.price)
    setWarning(improved === null ? 'spread' : null)
    if (improved !== null) setPrice(String(improved))
  }
  const tax = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().macro.taxBps) / 100
  return (
    <form
      className="entry"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        setWarning(null)
        sim.dispatch({
          type: 'order',
          ticket: { asset, side, kind, qty: Number(qty), price: market ? undefined : Number(price) },
        })
      }}
    >
      <div className="directions" role="group" aria-label={t('交易方向', 'Trade side')}>
        <button
          type="button"
          className="buy"
          aria-pressed={side === 'buy'}
          onClick={() => {
            setSide('buy')
            setWarning(null)
          }}
        >
          {t('买入', 'Buy')}
        </button>
        <button
          type="button"
          className="sell"
          aria-pressed={side === 'sell'}
          onClick={() => {
            setSide('sell')
            setWarning(null)
          }}
        >
          {t('卖出', 'Sell')}
        </button>
      </div>
      <div className="kinds" role="group" aria-label={t('订单类型', 'Order type')}>
        <button
          type="button"
          aria-pressed={!market}
          onClick={() => {
            if (market) setPrice(spot())
            setKind('limit')
            setWarning(null)
          }}
        >
          {t('限价单', 'Limit')}
        </button>
        <button
          type="button"
          aria-pressed={market}
          onClick={() => {
            setKind('market')
            setWarning(null)
          }}
        >
          {t('市价单', 'Market')}
        </button>
        <small
          title={t(
            '每件税额向上取整，挂单锁定税率',
            'Tax rounds up per unit. Resting orders keep their rate.',
          )}
        >
          {t('税', 'Tax')} {tax}%
        </small>
      </div>
      <div className="field">
        <label htmlFor="order-price">{t('价格', 'Price')}</label>
        {market ? (
          <input id="order-price" disabled value={t('市价', 'Market')}
            title={t('未成交部分自动取消', 'Unfilled quantity cancels automatically')} />
        ) : (
          <>
            <input
              id="order-price"
              type="number"
              inputMode="numeric"
              min={1}
              value={price}
              onChange={(e) => {
                setPrice(e.target.value)
                setWarning(null)
              }}
            />
            <span className="price-tools">
              <button type="button" className="icon-btn gold" onClick={improve}
                aria-label={t('填入抢单价', 'Prefill improved quote')}
                title={t('买价加一或卖价减一，且保留价差', 'Improve the best bid or ask by one without crossing')}>
                <Zap aria-hidden />
              </button>
              <button type="button" className="icon-btn" onClick={() => {
                setPrice(spot())
                setWarning(null)
              }} title={t('填入最新价', 'Use last price')}><RefreshCcw aria-hidden /></button>
            </span>
          </>
        )}
      </div>
      <div className="field">
        <label htmlFor="order-qty">{t('数量', 'Qty')}</label>
        <input
          id="order-qty"
          type="number"
          min={1}
          inputMode="numeric"
          value={qty}
          onChange={(e) => {
            setQty(e.target.value)
            setWarning(null)
          }}
        />
        <button
          type="button"
          className="max-qty"
          title={t(
            '按当前资金、税费与盘口预填数量；提交前行情可能变化',
            'Estimate size using available funds, tax and depth. The book may change before submission.',
          )}
          onClick={fillMax}
        >
          {t('全仓', 'MAX')}
        </button>
      </div>
      {warning && (
        <small role="status" className="gold">
          {warning === 'size'
            ? t('当前价格或盘口下无可用数量', 'No available size at this price or depth')
            : t('当前盘口没有可用的价差空间', 'No room to improve inside the spread')}
        </small>
      )}
      <button className={'submit ' + side}>
        {side === 'buy' ? t('买入', 'Buy') : t('卖出', 'Sell')} {names[asset]}
      </button>
    </form>
  )
})

function ReceiptLine() {
  const { lang } = useLang()
  const receipt = useSlice('receipt')
  return (
    <div role="status" aria-atomic="true" className="receipt" data-tone={receipt && receiptTone(receipt)}>
      {receipt && receiptText(receipt, lang)}
    </div>
  )
}

function Orders({ close }: { close: () => void }) {
  const t = useT()
  const names = useAssetNames()
  const p = useSlice('player')
  return (
    <Modal title={t('持仓与挂单', 'Balances & orders')} close={close}>
      <table>
        <thead>
          <tr>
            <th>{t('资产', 'Asset')}</th>
            <th>{t('可用', 'Available')}</th>
            <th>{t('冻结', 'Reserved')}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{t('柯恩币', 'Koen')}</td>
            <td>{num(p.cash)}</td>
            <td>{num(p.locked)}</td>
          </tr>
          {assets.map((a) => (
            <tr key={a}>
              <td>{names[a]}</td>
              <td>{num(p.stock[a])}</td>
              <td>{num(p.reserved[a])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>
        {t('当前挂单', 'Open orders')} ({p.orders.length})
      </h3>
      {!p.orders.length ? (
        <p>{t('暂无挂单', 'No open orders')}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{t('标的', 'Asset')}</th>
              <th>{t('价格', 'Price')}</th>
              <th>{t('剩余', 'Left')}</th>
              <th>{t('操作', 'Action')}</th>
            </tr>
          </thead>
          <tbody>
            {p.orders.map((o) => (
              <tr key={o.asset + '-' + o.id}>
                <td>
                  <b className={o.side === 'buy' ? 'up' : 'down'}>
                    {o.side === 'buy' ? t('买', 'Buy') : t('卖', 'Sell')}
                  </b>{' '}
                  {names[o.asset]}
                  <br />
                  <small>#{o.id}</small>
                </td>
                <td>{num(o.price)}</td>
                <td>{num(o.qty)}</td>
                <td>
                  <button
                    className="gold"
                    onClick={() => sim.dispatch({ type: 'cancel', asset: o.asset, id: o.id })}
                  >
                    {t('撤单', 'Cancel order')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <ReceiptLine />
    </Modal>
  )
}

export function Account({ asset, quote }: { asset: Asset; quote: Quote | null }) {
  const t = useT()
  const names = useAssetNames()
  const p = useSlice('player')
  const [open, setOpen] = useState(false)
  return (
    <section className="panel account">
      <Heading text={t('玩家交易', 'Order ticket')} icon={<Wallet />}>
        <button
          className="text-btn"
          title={t('查看持仓与挂单', 'View balances and orders')}
          onClick={() => setOpen(true)}
        >
          <List />
          {t('挂单', 'Orders')} {p.orders.length}
          <ChevronRight />
        </button>
      </Heading>
      <div className="account-body">
        <div className="wealth">
          <div>
            <small>{t('账户净值', 'Account NAV')}</small>
            <strong>{num(p.nav)}</strong>
          </div>
          <div>
            <small>{t('累计盈亏', 'Total P&L')}</small>
            <b className={sign(p.pnl)}>
              {p.pnl > 0 && '+'}
              {num(p.pnl)}
            </b>
          </div>
        </div>
        <button
          className="balances"
          title={t('查看持仓与冻结资产', 'View available and reserved balances')}
          onClick={() => setOpen(true)}
        >
          <span>{t('可用资金', 'Available cash')}</span>
          <b>{num(p.cash)}</b>
          <span>{t('可用', 'Available')} <span>{names[asset]}</span></span>
          <b>{num(p.stock[asset])}</b>
        </button>
        <Entry key={asset} asset={asset} quote={quote} />
        <ReceiptLine />
      </div>
      {open && <Orders close={() => setOpen(false)} />}
    </section>
  )
}
