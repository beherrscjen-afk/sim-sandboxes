import { DepthLevel, Side } from '../engine/index.ts';
import { fmtInt } from './format.ts';
import { ASSET_I18N, UI_TEXT, useI18n } from './i18n.ts';
import { useSimSlice } from './useSimStore.ts';

export interface SelectedBookLevel {
  price: number;
  levelSide: Side;
  isWall: boolean;
}

interface OrderBookAndTapeProps {
  onSelectLevel: (level: SelectedBookLevel) => void;
}

function findWallPrice(levels: readonly DepthLevel[]): number | null {
  if (levels.length === 0) return null;
  let best = levels[0];
  for (let i = 1; i < levels.length; i += 1) {
    if (levels[i].qty > best.qty) {
      best = levels[i];
    }
  }
  return best.price;
}

export function OrderBookAndTape({ onSelectLevel }: OrderBookAndTapeProps) {
  const assetSnap = useSimSlice((s) => s.assets[s.meta.selectedAsset]);
  const { lang } = useI18n();
  const t = UI_TEXT[lang].book;
  const assetLabel = ASSET_I18N[lang][assetSnap.asset];

  const askWallPrice = findWallPrice(assetSnap.asks);
  const bidWallPrice = findWallPrice(assetSnap.bids);

  const asksDesc = assetSnap.asks.slice().reverse();
  const bids = assetSnap.bids;

  const maxDepthQty = Math.max(
    1,
    ...asksDesc.map((l) => l.cumulativeQty),
    ...bids.map((l) => l.cumulativeQty),
  );

  return (
    <section className="panel" data-testid="orderbook-panel">
      <div className="panel-header">
        <span className="panel-title">
          {t.title} // {lang === 'zh' ? `${assetLabel.name} (${assetSnap.ticker})` : assetSnap.ticker}
        </span>
        <span className="muted tabular" style={{ fontSize: 10 }}>
          {t.top5}
        </span>
      </div>

      <div className="book-tape-split">
        <div className="book-section">
          <div className="book-col-head">
            <span>{t.price}</span>
            <span>{t.qty}</span>
            <span>{t.cum}</span>
          </div>

          <div className="book-rows tabular">
            {asksDesc.length === 0 ? (
              <div className="muted" style={{ padding: '4px', fontSize: 10 }}>
                {t.noAsks}
              </div>
            ) : (
              asksDesc.map((lvl, idx) => {
                const widthPct = Math.min(100, Math.round((lvl.cumulativeQty / maxDepthQty) * 100));
                const isWall = askWallPrice !== null && lvl.price === askWallPrice;
                return (
                  <div
                    key={`ask-${lvl.price}`}
                    data-testid={`ask-row-${idx}`}
                    data-wall={isWall ? 'true' : 'false'}
                    data-price={lvl.price}
                    className={`book-row ${isWall ? 'book-row-wall-ask' : ''}`}
                    onClick={() => onSelectLevel({ price: lvl.price, levelSide: 'SELL', isWall })}
                    title={isWall ? t.wallTip : t.clickFillTip}
                  >
                    <div
                      className="book-depth-bar book-depth-ask"
                      style={{ width: `${widthPct}%` }}
                    />
                    <span className="down book-price-cell">
                      <span>{fmtInt(lvl.price)}</span>
                      {isWall && <span className="wall-tag wall-tag-ask">{t.wallBadge}</span>}
                    </span>
                    <span>{fmtInt(lvl.qty)}</span>
                    <span className="muted">{fmtInt(lvl.cumulativeQty)}</span>
                  </div>
                );
              })
            )}
          </div>

          <div className="spread-bar tabular">
            <span>{t.spread}</span>
            <span>{assetSnap.spread !== null ? `${fmtInt(assetSnap.spread)} CR` : '—'}</span>
            <span>
              {t.mid} {fmtInt(assetSnap.midPrice)}
            </span>
          </div>

          <div className="book-rows tabular">
            {bids.length === 0 ? (
              <div className="muted" style={{ padding: '4px', fontSize: 10 }}>
                {t.noBids}
              </div>
            ) : (
              bids.map((lvl, idx) => {
                const widthPct = Math.min(100, Math.round((lvl.cumulativeQty / maxDepthQty) * 100));
                const isWall = bidWallPrice !== null && lvl.price === bidWallPrice;
                return (
                  <div
                    key={`bid-${lvl.price}`}
                    data-testid={`bid-row-${idx}`}
                    data-wall={isWall ? 'true' : 'false'}
                    data-price={lvl.price}
                    className={`book-row ${isWall ? 'book-row-wall-bid' : ''}`}
                    onClick={() => onSelectLevel({ price: lvl.price, levelSide: 'BUY', isWall })}
                    title={isWall ? t.wallTip : t.clickFillTip}
                  >
                    <div
                      className="book-depth-bar book-depth-bid"
                      style={{ width: `${widthPct}%` }}
                    />
                    <span className="up book-price-cell">
                      <span>{fmtInt(lvl.price)}</span>
                      {isWall && <span className="wall-tag wall-tag-bid">{t.wallBadge}</span>}
                    </span>
                    <span>{fmtInt(lvl.qty)}</span>
                    <span className="muted">{fmtInt(lvl.cumulativeQty)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="tape-section">
          <div
            className="book-col-head"
            style={{ gridTemplateColumns: '44px 1fr 48px 56px', borderBottom: '1px solid #1e2736' }}
          >
            <span>{t.tick}</span>
            <span style={{ textAlign: 'right' }}>{t.execPrice}</span>
            <span style={{ textAlign: 'right' }}>{t.qty}</span>
            <span style={{ textAlign: 'right' }}>{t.tax}</span>
          </div>

          <div className="tape-list tabular">
            {assetSnap.recentTrades.length === 0 ? (
              <div className="muted" style={{ padding: '6px 4px', fontSize: 10 }}>
                {t.awaitingTrade}
              </div>
            ) : (
              assetSnap.recentTrades.slice(0, 30).map((tr) => (
                <div key={tr.tradeId} className="tape-row">
                  <span className="muted">T{tr.tick}</span>
                  <span className={tr.aggressorSide === 'BUY' ? 'up' : 'down'}>
                    {fmtInt(tr.price)}
                  </span>
                  <span>{fmtInt(tr.qty)}</span>
                  <span className="muted">{fmtInt(tr.tax)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
