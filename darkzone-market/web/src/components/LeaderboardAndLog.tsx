import { Download, FileCheck2, ListOrdered, Trophy } from 'lucide-react'
import type { EventV1, LeaderboardRow, SnapshotV1 } from 'darkzone-market'
import { getContactLabel, getEventLabel, getGoodName, getReasonText, uiCopy, type Language } from '../i18n/copy'

export type BottomTab = 'standings' | 'events' | 'tools'

type LeaderboardAndLogProps = {
  lang: Language
  snapshot: SnapshotV1
  events: EventV1[]
  activeTab: BottomTab
  onChangeTab: (tab: BottomTab) => void
  onRunAudit: () => void
  onExportReplay: () => void
}

export function LeaderboardAndLog({
  lang,
  snapshot,
  events,
  activeTab,
  onChangeTab,
  onRunAudit,
  onExportReplay,
}: LeaderboardAndLogProps) {
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number) => n.toLocaleString(locale)

  const formatActorName = (id: string) => {
    if (id === 'player') return t.youTag
    if (id === 'ai') return t.grokTag
    return id.replace('npc-', `${t.npcPrefix} #`)
  }

  const formatEvent = (ev: EventV1) => {
    const p = ev.payload as Record<string, unknown>
    const goodsMap = (obj?: unknown) => {
      if (!obj || typeof obj !== 'object') return ''
      return Object.entries(obj as Record<string, number>)
        .filter(([, q]) => q > 0)
        .map(([k, q]) => `${getGoodName(lang, k as keyof typeof snapshot.markets)}×${q}`)
        .join(lang === 'zh' ? '、' : ', ')
    }
    switch (ev.type) {
      case 'TRADE': {
        const asset = getGoodName(lang, p.assetId as keyof typeof snapshot.markets)
        const dir = p.buyer === 'player' ? (lang === 'zh' ? '买入' : 'Bought') : lang === 'zh' ? '卖出' : 'Sold'
        return `${dir} ${asset} ×${p.qty} @ ${fmt(Number(p.price))}`
      }
      case 'BARTER_COMPLETED':
        return `${formatActorName(String(p.actor))} · ${getContactLabel(lang, p.offerId as Parameters<typeof getContactLabel>[1])}`
      case 'EVENT_STARTED':
      case 'EVENT_ENDED': {
        const prefix = ev.type === 'EVENT_STARTED' ? (lang === 'zh' ? '天灾生效' : 'Event started') : lang === 'zh' ? '天灾结束' : 'Event ended'
        const name = getEventLabel(lang, p.event as Parameters<typeof getEventLabel>[1])
        const target = p.assetId ? ` · ${getGoodName(lang, p.assetId as keyof typeof snapshot.markets)}` : ''
        return `${prefix}: ${name}${target}`
      }
      case 'SUPPLY_DROP':
        return `${lang === 'zh' ? '补给领货' : 'Supply drop'}: ${goodsMap(p.goods)}`
      case 'SUPPLY_DROP_SKIPPED':
        return `${lang === 'zh' ? '跳过领货' : 'Drop skipped'}: ${getReasonText(lang, String(p.reason))}`
      case 'PREPARATION':
        return `${lang === 'zh' ? '战备消耗' : 'Prep'}: ${goodsMap(p.consumed)} (${lang === 'zh' ? '花费' : 'Cash'} ${fmt(Number(p.spent ?? 0))})`
      case 'OPERATION_RESTED':
        return lang === 'zh' ? '本轮休战：已跳过战备与领货' : 'Operation rested'
      case 'WAREHOUSE_EXPANDED':
        return `${lang === 'zh' ? '仓库扩容至' : 'Warehouse expanded to'} ${p.capacity}`
      case 'PUBLIC_REBATE':
        return `${lang === 'zh' ? '公账回流资金' : 'Public rebate'}: ${fmt(Number(p.amount ?? 0))}`
      case 'CONTACT_REFRESH':
        return `${lang === 'zh' ? '联络人刷新' : 'Contact refreshed'}: ${getContactLabel(lang, p.id as Parameters<typeof getContactLabel>[1])}`
      case 'CHALLENGE_ENDED':
        return `${lang === 'zh' ? '挑战结算名次' : 'Challenge finished'}: #${p.rank}`
      default:
        return ev.type
    }
  }

  // Merge top 10 + player + AI + nearby cleanly without duplicates
  const standingsRows: LeaderboardRow[] = []
  const seenIds = new Set<string>()
  const pushRow = (r: LeaderboardRow | null) => {
    if (!r || seenIds.has(r.id)) return
    seenIds.add(r.id)
    standingsRows.push(r)
  }
  for (const r of snapshot.leaderboard.top) pushRow(r)
  pushRow(snapshot.leaderboard.ai)
  for (const r of snapshot.leaderboard.nearby) pushRow(r)
  pushRow(snapshot.leaderboard.player)
  standingsRows.sort((a, b) => a.rank - b.rank)

  return (
    <section className="panel bottom-panel">
      <div className="bottom-tabs-bar">
        <div className="tabs-group" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'standings'}
            className={`tab-btn ${activeTab === 'standings' ? 'active' : ''}`}
            onClick={() => onChangeTab('standings')}
          >
            <Trophy size={14} />
            <span>{t.tabLeaderboard}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'events'}
            className={`tab-btn ${activeTab === 'events' ? 'active' : ''}`}
            onClick={() => onChangeTab('events')}
          >
            <ListOrdered size={14} />
            <span>{t.tabEvents}</span>
            {events.length > 0 && <span className="tab-count">{events.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tools'}
            className={`tab-btn ${activeTab === 'tools' ? 'active' : ''}`}
            onClick={() => onChangeTab('tools')}
          >
            <FileCheck2 size={14} />
            <span>{t.tabTools}</span>
          </button>
        </div>

        <span className="muted-inline">{t.rankTotalParticipants(snapshot.leaderboard.total)}</span>
      </div>

      {activeTab === 'standings' && (
        <div className="table-scroll">
          <table className="standings-table">
            <thead>
              <tr>
                <th>{t.rankColRank}</th>
                <th>{t.rankColActor}</th>
                <th>{t.rankColWealth}</th>
                <th>{t.rankColLiq}</th>
              </tr>
            </thead>
            <tbody>
              {standingsRows.map((row) => {
                const isPlayer = row.id === 'player'
                const isAi = row.id === 'ai'
                return (
                  <tr
                    key={row.id}
                    className={isPlayer ? 'row-player' : isAi ? 'row-ai' : ''}
                  >
                    <td className="mono-num">#{row.rank}</td>
                    <td>
                      <strong>{formatActorName(row.id)}</strong>
                    </td>
                    <td className="mono-num">{fmt(row.totalValue)}</td>
                    <td className="mono-num muted-inline">{fmt(row.instantLiquidationValue)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'events' && (
        <div className="events-feed">
          {events.length === 0 ? (
            <p className="empty-state">{lang === 'zh' ? '暂无战局动态，开启倍速或单步推进即可查看实时流水。' : 'No events yet. Resume the clock or step forward.'}</p>
          ) : (
            events
              .slice()
              .reverse()
              .map((ev) => (
                <div key={ev.seq} className="event-item">
                  <time className="mono-num">T{ev.tick}</time>
                  <span>{formatEvent(ev)}</span>
                </div>
              ))
          )}
        </div>
      )}

      {activeTab === 'tools' && (
        <div className="tools-tab-body">
          <p className="muted-note">
            {lang === 'zh'
              ? `当前引擎版本 ${snapshot.rulesVersion} · 战局种子 ${snapshot.seed} · 累计手续费/税款 ${fmt(snapshot.economy.taxes)} · 全域总货币 ${fmt(snapshot.economy.money)}`
              : `Rules ${snapshot.rulesVersion} · Seed ${snapshot.seed} · Lifetime Taxes ${fmt(snapshot.economy.taxes)} · Total Money ${fmt(snapshot.economy.money)}`}
          </p>
          <div className="tools-btn-row">
            <button type="button" className="btn-secondary" onClick={onRunAudit}>
              <FileCheck2 size={15} />
              <span>{t.auditBtn}</span>
            </button>
            <button type="button" className="btn-primary" onClick={onExportReplay}>
              <Download size={15} />
              <span>{t.exportReplayBtn}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
