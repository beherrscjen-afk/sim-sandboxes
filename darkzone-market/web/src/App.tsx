import { useEffect, useRef, useState } from 'react'
import type { CommodityId, Mode } from 'darkzone-market'
import type { EventId } from './engine/types'
import { ConfirmModal } from './components/ConfirmModal'
import { ContactsPanel } from './components/ContactsPanel'
import { DisasterCommandPanel } from './components/DisasterCommandPanel'
import { GrokModal } from './components/GrokModal'
import { LeaderboardAndLog, type BottomTab } from './components/LeaderboardAndLog'
import { MarketTerminal } from './components/MarketTerminal'
import { SupplyAndRestPanel } from './components/SupplyAndRestPanel'
import { TacticalWarehouse } from './components/TacticalWarehouse'
import { TelemetryStrip } from './components/TelemetryStrip'
import { TopCommandBar } from './components/TopCommandBar'
import { useMarketEngine } from './engine/useMarketEngine'
import { getEventLabel, getGoodName, uiCopy } from './i18n/copy'

type PendingConfirm =
  | { kind: 'newRun'; mode: Mode; seed: number }
  | { kind: 'disaster'; event: EventId; assetId?: CommodityId }
  | null

export function App() {
  const {
    lang,
    setLang,
    aiEnabled,
    toggleAi,
    snapshot,
    histories,
    events,
    aiLogs,
    lastCycleReport,
    feedback,
    showBanner,
    dispatch,
    setSpeed,
    restartSession,
    previewListing,
    runAudit,
    exportReplay,
  } = useMarketEngine('zh')

  const t = uiCopy[lang]
  const [selectedAsset, setSelectedAsset] = useState<CommodityId>('field_medkit')
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null)
  const [draftQty, setDraftQty] = useState<number>(1)
  const [draftPrice, setDraftPrice] = useState<number>(() => {
    const m = snapshot.markets.field_medkit
    return m.asks[0]?.price ?? m.officialPrice
  })
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(true)
  const [grokOpen, setGrokOpen] = useState<boolean>(false)
  const [bottomTab, setBottomTab] = useState<BottomTab>('standings')
  const [confirmState, setConfirmState] = useState<PendingConfirm>(null)

  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.title = `${t.brandTitle} · Darkzone Market`
  }, [lang, t.brandTitle])

  const handleSelectAssetForTrade = (assetId: CommodityId) => {
    setSelectedAsset(assetId)
    const m = snapshot.markets[assetId]
    setDraftPrice(m.asks[0]?.price ?? m.officialPrice)
  }

  const handleConfirm = () => {
    if (!confirmState) return
    if (confirmState.kind === 'newRun') {
      restartSession(confirmState.mode, confirmState.seed, aiEnabled)
      setSelectedAsset('field_medkit')
      setSelectedItemId(null)
      setDraftQty(1)
      setDraftPrice(500)
    } else {
      dispatch({
        type: 'TRIGGER_EVENT',
        payload: confirmState.assetId
          ? { event: confirmState.event, assetId: confirmState.assetId }
          : { event: confirmState.event },
      })
    }
    setConfirmState(null)
  }

  const confirmTitle =
    confirmState?.kind === 'newRun'
      ? t.newRunConfirmTitle
      : confirmState?.kind === 'disaster'
        ? t.disasterConfirmTitle(getEventLabel(lang, confirmState.event))
        : ''

  const confirmDetail =
    confirmState?.kind === 'newRun'
      ? t.newRunConfirmBody
      : confirmState?.kind === 'disaster'
        ? `${t.disasterDetails[confirmState.event]}${
            confirmState.assetId ? ` (${getGoodName(lang, confirmState.assetId)})` : ''
          }`
        : ''

  return (
    <div className="app-shell">
      <TopCommandBar
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === 'zh' ? 'en' : 'zh'))}
        snapshot={snapshot}
        aiEnabled={aiEnabled}
        onOpenGrok={() => setGrokOpen(true)}
        onTogglePlay={() => dispatch({ type: snapshot.running ? 'PAUSE' : 'RESUME', payload: {} })}
        onStep={() => dispatch({ type: 'STEP', payload: {} })}
        onSetSpeed={setSpeed}
        onRequestNewRun={(mode, seed) => setConfirmState({ kind: 'newRun', mode, seed })}
      />

      <main className="main-container">
        <TelemetryStrip
          lang={lang}
          snapshot={snapshot}
          feedback={feedback}
          showQuickGuide={showQuickGuide}
          onDismissGuide={() => setShowQuickGuide(false)}
          onOpenStandings={() => {
            setBottomTab('standings')
            bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        />

        <div className="workspace-grid">
          <div className="workspace-col">
            <MarketTerminal
              lang={lang}
              snapshot={snapshot}
              histories={histories}
              selectedAsset={selectedAsset}
              selectedItemId={selectedItemId}
              draftQty={draftQty}
              draftPrice={draftPrice}
              onSelectAsset={setSelectedAsset}
              onChangeQty={setDraftQty}
              onChangePrice={setDraftPrice}
              previewListing={previewListing}
              onDispatch={dispatch}
              onShowBanner={showBanner}
            />

            <ContactsPanel lang={lang} snapshot={snapshot} onDispatch={dispatch} />
          </div>

          <div className="workspace-col">
            <TacticalWarehouse
              lang={lang}
              snapshot={snapshot}
              selectedItemId={selectedItemId}
              onSelectItem={setSelectedItemId}
              onSelectAssetForTrade={handleSelectAssetForTrade}
              onDispatch={dispatch}
            />

            <SupplyAndRestPanel
              lang={lang}
              snapshot={snapshot}
              lastCycleReport={lastCycleReport}
              onDispatch={dispatch}
            />

            <DisasterCommandPanel
              lang={lang}
              snapshot={snapshot}
              onRequestDisaster={(event, assetId) => setConfirmState({ kind: 'disaster', event, assetId })}
              onDispatch={dispatch}
            />
          </div>
        </div>

        <div ref={bottomRef}>
          <LeaderboardAndLog
            lang={lang}
            snapshot={snapshot}
            events={events}
            activeTab={bottomTab}
            onChangeTab={setBottomTab}
            onRunAudit={runAudit}
            onExportReplay={exportReplay}
          />
        </div>
      </main>

      <GrokModal
        open={grokOpen}
        lang={lang}
        snapshot={snapshot}
        aiEnabled={aiEnabled}
        aiLogs={aiLogs}
        onToggleAi={toggleAi}
        onRestartWithAi={(enable) => {
          restartSession(snapshot.mode, snapshot.seed, enable)
          setGrokOpen(false)
        }}
        onClose={() => setGrokOpen(false)}
      />

      <ConfirmModal
        open={confirmState !== null}
        title={confirmTitle}
        detail={confirmDetail}
        confirmLabel={t.confirm}
        cancelLabel={t.cancel}
        danger={confirmState?.kind === 'disaster'}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  )
}

export default App
