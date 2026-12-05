import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChartCandlestick,
  Crosshair,
  Layers,
  ListFilter,
  Maximize2,
  Minimize2,
} from 'lucide-react'
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  type UTCTimestamp,
} from 'lightweight-charts'
import { assets, reference, type Asset, type Candle, type Level, type Side } from '../engine'
import { AssetIcon, Heading, num, percent, sign, sim, symbols, tickText, useMarket } from './shared'

import { useAssetNames, useT } from './i18n'
const green = '#20cfa6'
const red = '#fc5f76'

function Spark({ candles }: { candles: readonly Candle[] }) {
  const prices = candles.slice(-80).map((c) => c.close)
  const min = Math.min(...prices)
  const span = Math.max(...prices) - min
  const points = prices.map((v, i) => [i, span ? 26 - ((v - min) * 24) / span : 14].join(',')).join(' ')
  return (
    <svg viewBox="0 0 79 28" preserveAspectRatio="none" className="spark" aria-hidden>
      <polyline
        points={points}
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function AssetTab({ asset, active, select }: { asset: Asset; active: boolean; select: () => void }) {
  const t = useT()
  const names = useAssetNames()
  const m = useMarket(asset)
  const change = (m.price - reference[asset]) / reference[asset]
  return (
    <button
      className="asset-tab"
      aria-pressed={active}
      onClick={select}
      title={t(
        '相对初始参考价 ' + num(reference[asset]) + ' 的涨跌幅',
        'Change from reference price ' + num(reference[asset]),
      )}
    >
      <AssetIcon asset={asset} />
      <span className="asset-name">
        <strong>{names[asset]}</strong>
        <small>
          {symbols[asset]}
          <i> / {[t('高风险', 'HIGH'), t('中风险', 'MID'), t('低风险', 'LOW')][asset]}</i>
        </small>
      </span>
      <span className={'ticker-change ' + sign(change)}>
        <Spark candles={m.candles} />
      </span>
      <span className="ticker-num">
        <b>{num(m.price)}</b>
        <small className={sign(change)}>{percent(change, true)}</small>
      </span>
    </button>
  )
}

export function AssetTabs({ asset, choose }: { asset: Asset; choose: (a: Asset) => void }) {
  const t = useT()
  return (
    <nav className="asset-tabs" aria-label={t('市场标的', 'Markets')}>
      {assets.map((a) => (
        <AssetTab key={a} asset={a} active={asset === a} select={() => choose(a)} />
      ))}
    </nav>
  )
}

function initChart(el: HTMLDivElement, hover: (value: Candle | null) => void) {
  const chart = createChart(el, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: '#11151c' },
      textColor: '#97a3b6',
      fontFamily: '"JetBrains Mono Variable", Consolas, monospace',
      fontSize: 11,
      attributionLogo: false,
    },
    grid: { vertLines: { color: '#1d232e' }, horzLines: { color: '#202731' } },
    rightPriceScale: { borderColor: '#29313d', scaleMargins: { top: 0.08, bottom: 0.26 } },
    localization: { timeFormatter: (v: number) => tickText(v) },
    timeScale: {
      borderColor: '#29313d',
      timeVisible: true,
      secondsVisible: true,
      rightOffset: 4,
      tickMarkFormatter: (v: number) => 'T' + v,
      shiftVisibleRangeOnNewBar: true,
    },
  })
  const prices = chart.addSeries(CandlestickSeries, {
    upColor: green,
    downColor: red,
    wickUpColor: green,
    wickDownColor: red,
    borderVisible: false,
    priceFormat: { type: 'price', precision: 0, minMove: 1 },
  })
  const volumes = chart.addSeries(HistogramSeries, {
    priceScaleId: '',
    priceFormat: { type: 'volume' },
    lastValueVisible: false,
    priceLineVisible: false,
  })
  volumes.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } })
  chart.subscribeCrosshairMove((e) => {
    const c = e.seriesData.get(prices)
    const vol = e.seriesData.get(volumes)
    hover(
      c && 'open' in c && vol && 'value' in vol
        ? {
            tick: Number(c.time),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: vol.value,
          }
        : null,
    )
  })
  return { chart, prices, volumes, key: '', first: -1, last: -1 }
}

const bucket = (tick: number, period: number) => tick - (tick % period)

// Re-read the current bucket: paused orders can edit the last tick without advancing it.
function group(candles: readonly Candle[], period: number, from: number) {
  const bars: Candle[] = []
  let i = candles.length
  while (i > 0 && candles[i - 1].tick >= from) i--
  for (; i < candles.length; i++) {
    const current = candles[i]
    const tick = bucket(current.tick, period)
    const bar = bars.at(-1)
    if (bar?.tick !== tick) bars.push({ ...current, tick })
    else {
      bar.high = Math.max(bar.high, current.high)
      bar.low = Math.min(bar.low, current.low)
      bar.close = current.close
      bar.volume += current.volume
    }
  }
  return bars
}
const pricePoint = ({ tick, open, high, low, close }: Candle) => ({
  time: tick as UTCTimestamp,
  open,
  high,
  low,
  close,
})
const volumePoint = (c: Candle) => ({
  time: c.tick as UTCTimestamp,
  value: c.volume,
  color: (c.close >= c.open ? green : red) + '88',
})

function follow(plot: ReturnType<typeof initChart>) {
  const scale = plot.chart.timeScale()
  scale.applyOptions({ barSpacing: Math.max(6, scale.width() / 64), rightOffset: 4 })
  plot.prices.priceScale().applyOptions({ autoScale: true })
  scale.scrollToPosition(4, false)
}

export function Candles({ asset, runId }: { asset: Asset; runId: number }) {
  const t = useT()
  const names = useAssetNames()
  const { candles } = useMarket(asset)
  const target = useRef<HTMLDivElement>(null)
  const plot = useRef<ReturnType<typeof initChart> | null>(null)
  const [period, setPeriod] = useState(3)
  const [hover, setHover] = useState<Candle | null>(null)
  const [large, setLarge] = useState(false)
  const identity = [runId, asset, period].join('/')
  const latest = bucket(candles.at(-1)!.tick, period)
  const bar = hover ?? group(candles, period, latest)[0]

  useLayoutEffect(() => {
    const p = initChart(target.current!, setHover)
    plot.current = p
    return () => {
      plot.current = null
      p.chart.remove()
    }
  }, [])
  useLayoutEffect(() => {
    const p = plot.current!
    const switched = p.key !== identity
    // Periodically compact both series so the renderer also stays bounded.
    const replace = switched || latest - p.first >= 500 || p.last < candles[0].tick
    if (replace) {
      const start = Math.max(candles[0].tick, switched ? 0 : latest - 399)
      const bars = group(candles, period, Math.ceil(start / period) * period)
      const offset = p.chart.timeScale().scrollPosition()
      p.prices.setData(bars.map(pricePoint))
      p.volumes.setData(bars.map(volumePoint))
      p.key = identity
      p.first = bars[0].tick
      if (switched) {
        follow(p)
        setHover(null)
      } else {
        // Preserve a scrolled-back view unless the inspected range expired.
        p.chart
          .timeScale()
          .scrollToPosition(
            offset >= 0 ? offset : Math.max(2 - bars.length, offset - (latest - p.last) / period),
            false,
          )
      }
    } else {
      for (const c of group(candles, period, p.last)) {
        p.prices.update(pricePoint(c))
        p.volumes.update(volumePoint(c))
      }
    }
    p.last = latest
  }, [identity, candles, period, latest])

  return (
    <section
      className={'panel price-panel' + (large ? ' expanded' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setLarge(false)
      }}
    >
      <Heading icon={<ChartCandlestick />} text={t(names[asset] + '行情', names[asset] + ' chart')}>
        <div className="segment periods" role="group" aria-label={t('每根 K 线的刻数', 'Ticks per candle')}>
          {[1, 3, 5].map((n) => (
            <button key={n} aria-pressed={period === n} onClick={() => setPeriod(n)}>
              {n}{t('刻', 'T')}
            </button>
          ))}
        </div>
        <button
          className="icon-btn"
          title={t('跟随最新行情', 'Follow latest price')}
          onClick={() => follow(plot.current!)}
        >
          <Crosshair />
        </button>
        <button
          className="icon-btn"
          title={large ? t('还原', 'Restore chart') : t('展开行情图', 'Expand chart')}
          onClick={() => setLarge(!large)}
        >
          {large ? <Minimize2 /> : <Maximize2 />}
        </button>
      </Heading>
      <div className={'ohlc ' + sign(bar.close - bar.open)}>
        <span>
          {t('开', 'O')} <b>{num(bar.open)}</b>
        </span>
        <span>
          {t('高', 'H')} <b>{num(bar.high)}</b>
        </span>
        <span>
          {t('低', 'L')} <b>{num(bar.low)}</b>
        </span>
        <span>
          {t('收', 'C')} <b>{num(bar.close)}</b>
        </span>
        <span>
          {t('量', 'Vol')} <b>{num(bar.volume)}</b>
        </span>
      </div>
      <div className="canvas-box" ref={target} />
    </section>
  )
}

type PickQuote = (price: number, side: Side) => void

function DepthRows({
  asks,
  levels,
  max,
  onQuote,
}: {
  asks?: boolean
  levels: readonly Level[]
  max: number
  onQuote: PickQuote
}) {
  const t = useT()
  return (
    <>
      {[0, 1, 2, 3, 4].map((i) => {
        const n = asks ? 4 - i : i
        const level = levels[n]
        const label = asks ? t('卖', 'Ask ') : t('买', 'Bid ')
        const side = asks ? 'buy' : 'sell'
        const action = asks ? t('买入', 'Buy') : t('卖出', 'Sell')
        const description =
          level &&
          t(
            `按 ${num(level.price)} 填入${action}限价单`,
            `Fill ${action.toLowerCase()} limit order at ${num(level.price)}`,
          )
        const values = (
          <>
            <i style={{ width: (level ? (level.qty / max) * 100 : 0) + '%' }} />
            <span>
              {label}
              {n + 1}
            </span>
            <b>{level ? num(level.price) : '—'}</b>
            <em>{level ? num(level.qty) : '—'}</em>
          </>
        )
        const className = 'depth-row ' + (asks ? 'down' : 'up')
        return level ? (
          <button
            key={i}
            type="button"
            className={className + ' depth-pick'}
            title={description}
            aria-label={description}
            onClick={() => onQuote(level.price, side)}
          >
            {values}
          </button>
        ) : (
          <div key={i} className={className}>
            {values}
          </div>
        )
      })}
    </>
  )
}

export function Depth({ asset, onQuote }: { asset: Asset; onQuote: PickQuote }) {
  const t = useT()
  const { price, bids, asks, trades } = useMarket(asset)
  const max = Math.max(1, ...bids.map((v) => v.qty), ...asks.map((v) => v.qty))
  const change = price - (trades.at(-2)?.price ?? reference[asset])
  return (
    <section className="panel depth">
      <Heading icon={<Layers />} text={t('五档盘口', 'Order book')}>
        <small className="depth-hint">{t('点击填价', 'Pick price')}</small>
      </Heading>
      <div className="cols">
        <span>{t('档位', 'Level')}</span>
        <span>{t('价格', 'Price')}</span>
        <span>{t('数量', 'Qty')}</span>
      </div>
      <DepthRows asks levels={asks} max={max} onQuote={onQuote} />
      <div className="mid-price">
        <strong className={sign(change)}>
          {num(price)} {change > 0 ? <ArrowUp /> : change < 0 ? <ArrowDown /> : null}
        </strong>
        <small>
          {t('价差', 'Spread')} {bids.length && asks.length ? num(asks[0].price - bids[0].price) : '—'}
        </small>
      </div>
      <DepthRows levels={bids} max={max} onQuote={onQuote} />
    </section>
  )
}

export function Tape({ asset }: { asset: Asset }) {
  const t = useT()
  const trades = useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().markets[asset].trades)
  return (
    <section className="panel tape">
      <Heading icon={<ListFilter />} text={t('逐笔成交', 'Trade tape')} />
      <div className="cols">
        <span>{t('时刻', 'Tick')}</span>
        <span>{t('价格', 'Price')}</span>
        <span>{t('量', 'Qty')}</span>
      </div>
      <div className="scroll" key={asset} tabIndex={0} aria-label={t('最近成交', 'Recent trades')}>
        {trades
          .slice()
          .reverse()
          .map((tr, i) => (
            <div
              key={i}
              className="tape-row"
              title={
                tr.side === 'buy' ? t('主动买入', 'Buyer initiated') : t('主动卖出', 'Seller initiated')
              }
            >
              <span>{tr.tick}</span>
              <b className={tr.side === 'buy' ? 'up' : 'down'}>{num(tr.price)}</b>
              <span>{num(tr.qty)}</span>
            </div>
          ))}
        {!trades.length && <p>{t('暂无成交', 'No trades')}</p>}
      </div>
    </section>
  )
}
