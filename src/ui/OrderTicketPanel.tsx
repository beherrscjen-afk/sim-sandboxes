import { useEffect, useState } from 'react';
import { OrderType, Side, computeTax } from '../engine/index.ts';
import type { ClickedBookLevel } from './App.tsx';
import { fmtInt, fmtPct } from './format.ts';
import {
  ASSET_I18N,
  AutoPriceHintInfo,
  UI_TEXT,
  formatAutoPriceHint,
  formatReceiptBanner,
  formatSubmitButtonLabel,
  useI18n,
} from './i18n.ts';
import { getSimController, useSimSlice } from './useSimStore.ts';

interface OrderTicketPanelProps {
  clickedLevel: ClickedBookLevel | null;
}

function computeMaxBuyQty(cash: number, unitPrice: number, taxRateBps: number): number {
  if (!Number.isSafeInteger(cash) || cash <= 0 || !Number.isSafeInteger(unitPrice) || unitPrice <= 0) {
    return 0;
  }
  const denom = BigInt(unitPrice) * BigInt(10_000 + taxRateBps);
  let q = Number((BigInt(cash) * 10_000n) / denom);
  if (q < 0) q = 0;

  const costOf = (qty: number) => {
    const notional = unitPrice * qty;
    return notional + computeTax(notional, taxRateBps);
  };

  while (costOf(q + 1) <= cash) {
    q += 1;
  }
  while (q > 0 && costOf(q) > cash) {
    q -= 1;
  }
  return q;
}

export function OrderTicketPanel({ clickedLevel }: OrderTicketPanelProps) {
  const controller = getSimController();
  const selectedAsset = useSimSlice((s) => s.meta.selectedAsset);
  const assetSnap = useSimSlice((s) => s.assets[s.meta.selectedAsset]);
  const taxRateBps = useSimSlice((s) => s.macro.taxRateBps);
  const player = useSimSlice((s) => s.player);
  const { lang } = useI18n();
  const t = UI_TEXT[lang].ticket;
  const assetLabel = ASSET_I18N[lang][selectedAsset];

  const [side, setSide] = useState<Side>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('LIMIT');
  const [priceStr, setPriceStr] = useState<string>(String(assetSnap.lastPrice));
  const [qtyStr, setQtyStr] = useState<string>('1');
  const [autoHint, setAutoHint] = useState<AutoPriceHintInfo | null>(null);

  useEffect(() => {
    setPriceStr(String(assetSnap.lastPrice));
    setAutoHint(null);
  }, [selectedAsset]);

  // Apply Darkzone quick-pricing when clicking any L2 order book row
  useEffect(() => {
    if (!clickedLevel || !Number.isFinite(clickedLevel.price)) return;

    setOrderType('LIMIT');
    let targetPrice: number;
    let rule: AutoPriceHintInfo['rule'];

    if (side === 'SELL') {
      targetPrice = Math.max(1, clickedLevel.price - 1);
      rule = 'SELL_UNDERCUT';
    } else if (clickedLevel.levelSide === 'SELL') {
      targetPrice = Math.max(1, clickedLevel.price - 1);
      rule = 'BUY_UNDERCUT_ASK';
    } else {
      targetPrice = clickedLevel.price + 1;
      rule = 'BUY_OUTBID_BID';
    }

    const sourceKind =
      clickedLevel.levelSide === 'SELL'
        ? clickedLevel.isWall
          ? 'ASK_WALL'
          : 'ASK_LEVEL'
        : clickedLevel.isWall
          ? 'BID_WALL'
          : 'BID_LEVEL';

    setPriceStr(String(targetPrice));
    setAutoHint({
      rule,
      sourceKind,
      sourcePrice: clickedLevel.price,
      targetPrice,
    });
  }, [clickedLevel]);

  const parsedPrice = Number.parseInt(priceStr, 10);
  const parsedQty = Number.parseInt(qtyStr, 10);

  const estPrice =
    orderType === 'LIMIT'
      ? Number.isFinite(parsedPrice) && parsedPrice > 0
        ? parsedPrice
        : 0
      : side === 'BUY'
        ? (assetSnap.bestAsk ?? assetSnap.lastPrice)
        : (assetSnap.bestBid ?? assetSnap.lastPrice);

  const estQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
  const estNotional = estPrice * estQty;
  const estTax =
    side === 'BUY' && estNotional > 0 && Number.isSafeInteger(estNotional)
      ? computeTax(estNotional, taxRateBps)
      : 0;

  const handleSideChange = (nextSide: Side) => {
    setSide(nextSide);
    setAutoHint(null);
  };

  const handleOrderTypeChange = (nextType: OrderType) => {
    setOrderType(nextType);
    if (nextType === 'MARKET') {
      setAutoHint(null);
    }
  };

  const handleNudgePrice = (delta: number) => {
    const base =
      orderType === 'LIMIT' && Number.isFinite(parsedPrice) && parsedPrice > 0
        ? parsedPrice
        : (side === 'BUY' ? assetSnap.bestBid : assetSnap.bestAsk) ?? assetSnap.lastPrice;
    const nextPx = Math.max(1, base + delta);
    setOrderType('LIMIT');
    setPriceStr(String(nextPx));
    setAutoHint(null);
  };

  const handleWallMinus1 = () => {
    let sourcePrice: number;
    let sourceKind: AutoPriceHintInfo['sourceKind'];

    if (assetSnap.asks.length > 0) {
      let wall = assetSnap.asks[0];
      for (let i = 1; i < assetSnap.asks.length; i += 1) {
        if (assetSnap.asks[i].qty > wall.qty) {
          wall = assetSnap.asks[i];
        }
      }
      sourcePrice = wall.price;
      sourceKind = 'ASK_WALL';
    } else if (assetSnap.bestBid !== null) {
      sourcePrice = assetSnap.bestBid;
      sourceKind = 'BEST_BID';
    } else {
      sourcePrice = assetSnap.lastPrice;
      sourceKind = 'LAST_REF';
    }

    const targetPrice = Math.max(1, sourcePrice - 1);
    setOrderType('LIMIT');
    setPriceStr(String(targetPrice));
    setAutoHint({
      rule: 'WALL_MINUS_1',
      sourceKind,
      sourcePrice,
      targetPrice,
    });
  };

  const handleFillMaxQty = () => {
    if (side === 'SELL') {
      setQtyStr(String(player.inventory[selectedAsset]));
      return;
    }
    const unitPx =
      orderType === 'LIMIT'
        ? Number.isFinite(parsedPrice) && parsedPrice > 0
          ? parsedPrice
          : (assetSnap.bestAsk ?? assetSnap.lastPrice)
        : (assetSnap.bestAsk ?? assetSnap.lastPrice);
    const maxQty = computeMaxBuyQty(player.cash, unitPx, taxRateBps);
    setQtyStr(String(maxQty));
  };

  const submitOrder = () => {
    controller.dispatchCommand({
      type: 'PLACE_ORDER',
      asset: selectedAsset,
      side,
      orderType,
      price: orderType === 'LIMIT' ? (Number.isFinite(parsedPrice) ? parsedPrice : 0) : undefined,
      qty: Number.isFinite(parsedQty) ? parsedQty : 0,
    });
  };

  const receipt = player.lastReceipt;
  const receiptText = receipt ? formatReceiptBanner(receipt, lang) : t.ready;
  const hintText = autoHint ? formatAutoPriceHint(autoHint, lang) : null;

  return (
    <section className="panel" data-testid="order-ticket-panel">
      <div className="panel-header">
        <span className="panel-title">
          {t.title} // {lang === 'zh' ? `${assetLabel.name} (${selectedAsset})` : selectedAsset}
        </span>
        <span
          className={`tabular ${player.pnl >= 0 ? 'up' : 'down'}`}
          style={{ fontSize: 11, fontWeight: 700 }}
        >
          {t.pnl} {player.pnl >= 0 ? '+' : ''}
          {fmtInt(player.pnl, ' CR')} ({fmtPct(player.pnlPct, 2, true)})
        </span>
      </div>

      <div className="ticket-split">
        <div className="ticket-form">
          <div className="seg-row">
            <button
              type="button"
              data-testid="side-buy-btn"
              className={`btn ${side === 'BUY' ? 'btn-bull' : ''}`}
              onClick={() => handleSideChange('BUY')}
            >
              {t.buy}
            </button>
            <button
              type="button"
              data-testid="side-sell-btn"
              className={`btn ${side === 'SELL' ? 'btn-bear' : ''}`}
              onClick={() => handleSideChange('SELL')}
            >
              {t.sell}
            </button>
          </div>

          <div className="seg-row">
            <button
              type="button"
              data-testid="type-limit-btn"
              className={`btn ${orderType === 'LIMIT' ? 'btn-active' : ''}`}
              onClick={() => handleOrderTypeChange('LIMIT')}
            >
              {t.limit}
            </button>
            <button
              type="button"
              data-testid="type-market-btn"
              className={`btn ${orderType === 'MARKET' ? 'btn-active' : ''}`}
              onClick={() => handleOrderTypeChange('MARKET')}
            >
              {t.market}
            </button>
          </div>

          <div className="field-row">
            <span className="field-label">{t.price}</span>
            <input
              type="number"
              data-testid="order-price-input"
              className="input-terminal"
              disabled={orderType === 'MARKET'}
              value={orderType === 'MARKET' ? '' : priceStr}
              placeholder={orderType === 'MARKET' ? t.mktPlaceholder : t.price}
              onChange={(e) => {
                setPriceStr(e.target.value);
                setAutoHint(null);
              }}
            />
            <div className="quick-chips">
              <button
                type="button"
                data-testid="price-dec-btn"
                className="chip-btn"
                title={t.minus1Tip}
                onClick={() => handleNudgePrice(-1)}
              >
                -1
              </button>
              <button
                type="button"
                data-testid="price-inc-btn"
                className="chip-btn"
                title={t.plus1Tip}
                onClick={() => handleNudgePrice(1)}
              >
                +1
              </button>
            </div>
          </div>

          <div className="price-shortcut-row">
            <button
              type="button"
              data-testid="price-bid-btn"
              className="chip-btn"
              disabled={orderType === 'MARKET' || assetSnap.bestBid === null}
              onClick={() => {
                if (assetSnap.bestBid !== null) {
                  setPriceStr(String(assetSnap.bestBid));
                  setAutoHint(null);
                }
              }}
            >
              {t.bidBtn}
            </button>
            <button
              type="button"
              data-testid="price-ask-btn"
              className="chip-btn"
              disabled={orderType === 'MARKET' || assetSnap.bestAsk === null}
              onClick={() => {
                if (assetSnap.bestAsk !== null) {
                  setPriceStr(String(assetSnap.bestAsk));
                  setAutoHint(null);
                }
              }}
            >
              {t.askBtn}
            </button>
            <button
              type="button"
              data-testid="price-wall-btn"
              className="chip-btn chip-btn-amber"
              title={t.wallMinus1Tip}
              onClick={handleWallMinus1}
            >
              {t.wallMinus1Btn}
            </button>
          </div>

          <div className="field-row">
            <span className="field-label">{t.qty}</span>
            <input
              type="number"
              data-testid="order-qty-input"
              className="input-terminal"
              min={1}
              step={1}
              value={qtyStr}
              onChange={(e) => setQtyStr(e.target.value)}
            />
            <div className="quick-chips">
              {[1, 5, 10].map((q) => (
                <button
                  key={q}
                  type="button"
                  className="chip-btn"
                  onClick={() => setQtyStr(String(q))}
                >
                  {q}
                </button>
              ))}
              <button
                type="button"
                data-testid="qty-max-btn"
                className="chip-btn chip-btn-cyan"
                title={side === 'BUY' ? t.maxBuyTip : t.maxSellTip}
                onClick={handleFillMaxQty}
              >
                {t.maxBtn}
              </button>
            </div>
          </div>

          <div className="tabular muted" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10 }}>
            <span>
              {t.est}: {fmtInt(estNotional + estTax, ' CR')}
            </span>
            <span>
              {t.tax}: {fmtInt(estTax, ' CR')}
            </span>
          </div>

          {hintText && (
            <div data-testid="auto-price-hint" className="auto-price-hint tabular" title={hintText}>
              {hintText}
            </div>
          )}

          <button
            type="button"
            data-testid="submit-order-btn"
            className={`btn ${side === 'BUY' ? 'btn-bull' : 'btn-bear'}`}
            style={{ width: '100%', padding: '5px 8px' }}
            onClick={submitOrder}
          >
            {formatSubmitButtonLabel(side, orderType, selectedAsset, lang)}
          </button>

          <div
            data-testid="order-receipt-banner"
            className={`receipt-banner tabular ${
              !receipt ? '' : receipt.ok ? 'ok' : 'err'
            }`}
            title={receiptText}
          >
            {receiptText}
          </div>
        </div>

        <div className="portfolio-col">
          <div className="portfolio-stats tabular">
            <div className="kpi-card">
              <span className="kpi-label">{t.availCash}</span>
              <span className="kpi-value">{fmtInt(player.cash)}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">{t.frozenCash}</span>
              <span className="kpi-value amber">{fmtInt(player.frozenCash)}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">{t.totalEquity}</span>
              <span className="kpi-value cyan">{fmtInt(player.equity)}</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-label">{t.openOrders}</span>
              <span className="kpi-value">{player.openOrders.length}</span>
            </div>
          </div>

          <div className="inv-strip tabular">
            {(['RELIC', 'CORE', 'MEDS'] as const).map((a) => (
              <div key={a} className="kpi-card" style={{ padding: '4px 6px' }}>
                <span className="kpi-label">
                  {ASSET_I18N[lang][a].short} {t.holdSuffix}
                </span>
                <span style={{ fontSize: 11.5, fontWeight: 700 }}>
                  {player.inventory[a]}
                  {player.frozenInventory[a] > 0 ? (
                    <span className="amber"> (+{player.frozenInventory[a]})</span>
                  ) : null}
                </span>
              </div>
            ))}
          </div>

          <div className="orders-table-wrap tabular">
            <div className="orders-row muted" style={{ fontSize: 9.5, borderBottom: '1px solid #1e2736' }}>
              <span>{t.colAsset}</span>
              <span>{t.colSide}</span>
              <span>{t.colPrice}</span>
              <span>{t.colRem}</span>
              <span>{t.colTaxLock}</span>
              <span style={{ textAlign: 'right' }}>{t.colAct}</span>
            </div>
            {player.openOrders.length === 0 ? (
              <div className="muted" style={{ padding: '10px 6px', fontSize: 10.5 }}>
                {t.noOrders}
              </div>
            ) : (
              player.openOrders.map((o) => (
                <div key={o.orderId} className="orders-row">
                  <span className="amber">{ASSET_I18N[lang][o.asset].short}</span>
                  <span className={o.side === 'BUY' ? 'up' : 'down'}>
                    {o.side === 'BUY' ? t.buy : t.sell}
                  </span>
                  <span>{fmtInt(o.price)}</span>
                  <span>
                    {o.remainingQty}/{o.originalQty}
                  </span>
                  <span className="muted">{(o.lockedTaxRateBps / 100).toFixed(2)}%</span>
                  <button
                    type="button"
                    className="chip-btn"
                    style={{ justifySelf: 'end' }}
                    onClick={() =>
                      controller.dispatchCommand({
                        type: 'CANCEL_ORDER',
                        asset: o.asset,
                        orderId: o.orderId,
                      })
                    }
                  >
                    {t.cancelBtn}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
