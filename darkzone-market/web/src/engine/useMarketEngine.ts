import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MarketSession,
  commodityIds,
  mockDecisionInterval,
  mockPolicy,
  type ActionV1,
  type CommandReceiptV1,
  type CommodityId,
  type EventV1,
  type Mode,
  type SnapshotV1,
} from 'darkzone-market'
import type { Speed } from './types'
import { getGoodName, getReasonText, uiCopy, type Language } from '../i18n/copy'

export type CycleOutcome = {
  tick: number
  kind: 'PREPARATION_OK' | 'WAREHOUSE_FULL' | 'INSUFFICIENT_PREPARATION' | 'OPERATION_RESTED'
  consumed?: Partial<Record<CommodityId, number>>
  received?: Partial<Record<CommodityId, number>>
  spent?: number
}

export type FeedbackBanner = {
  ok: boolean
  message: string
  detail?: string
  markedHelp?: boolean
}

export type AIActionLogItem = {
  tick: number
  type: string
  summary: string
  ok: boolean
}

const initHistories = (snap: SnapshotV1): Record<CommodityId, number[]> => {
  const map = {} as Record<CommodityId, number[]>
  for (const id of commodityIds) {
    map[id] = [snap.markets[id].price]
  }
  return map
}

export function useMarketEngine(initialLang: Language = 'zh') {
  const [lang, setLang] = useState<Language>(initialLang)
  const [aiEnabled, setAiEnabled] = useState<boolean>(true)
  const sessionRef = useRef<MarketSession | null>(null)
  if (!sessionRef.current) {
    sessionRef.current = new MarketSession({ mode: 'sandbox', seed: 42, ai: true })
  }

  const commandIdRef = useRef(0)
  const aiCommandIdRef = useRef(0)
  const lastMockTickRef = useRef(0)
  const cursorRef = useRef(sessionRef.current.snapshot().lastEventSeq)
  const historiesRef = useRef<Record<CommodityId, number[]>>(initHistories(sessionRef.current.snapshot()))

  const [snapshot, setSnapshot] = useState<SnapshotV1>(() => sessionRef.current!.snapshot())
  const [histories, setHistories] = useState<Record<CommodityId, number[]>>(() => historiesRef.current)
  const [events, setEvents] = useState<EventV1[]>([])
  const [aiLogs, setAiLogs] = useState<AIActionLogItem[]>([])
  const [lastCycleReport, setLastCycleReport] = useState<CycleOutcome | null>(null)
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null)

  const syncFromEngine = useCallback(() => {
    const session = sessionRef.current
    if (!session) return
    const nextSnap = session.snapshot()
    const page = session.readEvents(nextSnap.runId, cursorRef.current)
    cursorRef.current = page.lastEventSeq

    const addedEvents: EventV1[] = []
    let latestCycle: CycleOutcome | null = null
    let pendingPrep: { tick: number; consumed: Partial<Record<CommodityId, number>>; spent: number } | null = null

    if (page.status === 'ok') {
      for (const ev of page.events) {
        const p = ev.payload as Record<string, unknown>
        if (ev.type === 'TRADE' && !p.system && p.source !== 'preparation') {
          const assetId = p.assetId as CommodityId
          const arr = historiesRef.current[assetId]
          const nextPrice = Number(p.price)
          if (arr[arr.length - 1] !== nextPrice || arr.length < 2) {
            const updated = [...arr, nextPrice]
            if (updated.length > 48) updated.shift()
            historiesRef.current = { ...historiesRef.current, [assetId]: updated }
          }
        }

        if (ev.type === 'COMMAND' && p.actor === 'ai') {
          continue
        }

        if (ev.type === 'PREPARATION' && p.id === 'player') {
          pendingPrep = {
            tick: ev.tick,
            consumed: p.consumed as Partial<Record<CommodityId, number>>,
            spent: Number(p.spent ?? 0),
          }
        } else if (ev.type === 'SUPPLY_DROP' && p.id === 'player') {
          latestCycle = {
            tick: ev.tick,
            kind: 'PREPARATION_OK',
            consumed: pendingPrep?.consumed,
            spent: pendingPrep?.spent,
            received: p.goods as Partial<Record<CommodityId, number>>,
          }
          pendingPrep = null
        } else if (ev.type === 'SUPPLY_DROP_SKIPPED' && p.id === 'player') {
          latestCycle = {
            tick: ev.tick,
            kind: p.reason === 'WAREHOUSE_FULL' ? 'WAREHOUSE_FULL' : 'INSUFFICIENT_PREPARATION',
            consumed: pendingPrep?.consumed,
            spent: pendingPrep?.spent,
          }
          pendingPrep = null
        } else if (ev.type === 'OPERATION_RESTED' && p.id === 'player') {
          latestCycle = { tick: ev.tick, kind: 'OPERATION_RESTED' }
        }

        // Keep player-relevant or world-level events in the visible ticker
        if (ev.type === 'COMMAND') continue
        if (p.id && p.id !== 'player' && !ev.type.startsWith('PUBLIC')) continue
        if (p.owner && p.owner !== 'player') continue
        if (p.actor && p.actor !== 'player' && p.actor !== 'ai') continue
        if (ev.type === 'TRADE' && p.buyer !== 'player' && p.seller !== 'player' && p.source !== 'stateDump') continue

        addedEvents.push(ev)
      }
    }

    setSnapshot(nextSnap)
    setHistories({ ...historiesRef.current })
    if (addedEvents.length > 0) {
      setEvents((prev) => [...prev, ...addedEvents].slice(-40))
    }
    if (latestCycle) {
      setLastCycleReport(latestCycle)
    }
  }, [])

  const runMockTurn = useCallback((activeLang: Language) => {
    const session = sessionRef.current
    if (!session) return
    const state = session.snapshot()
    if (!state.ai || state.ended || state.tick === 0 || state.tick % mockDecisionInterval !== 0) return
    if (lastMockTickRef.current === state.tick) return
    lastMockTickRef.current = state.tick
    const decision = mockPolicy(state)
    if (decision) {
      const receipt = session.dispatchAI({
        schemaVersion: 1,
        runId: state.runId,
        commandId: ++aiCommandIdRef.current,
        ...decision,
      })
      const asset = 'assetId' in decision.payload ? getGoodName(activeLang, decision.payload.assetId) : ''
      const desc = `${decision.type}${asset ? ` · ${asset}` : ''} · ${getReasonText(activeLang, receipt.reason)}`
      setAiLogs((prev) => [...prev, { tick: state.tick, type: decision.type, summary: desc, ok: receipt.ok }].slice(-16))
    }
  }, [])

  const dispatch = useCallback(
    (action: ActionV1, customErrorHint?: string): CommandReceiptV1 | null => {
      const session = sessionRef.current
      if (!session) return null
      const snap = session.snapshot()
      const receipt = session.dispatch({
        schemaVersion: 1,
        runId: snap.runId,
        commandId: ++commandIdRef.current,
        ...action,
      })

      if (action.type === 'STEP' && receipt.ok) {
        runMockTurn(lang)
      }

      syncFromEngine()

      // Build helpful feedback banner
      const t = uiCopy[lang]
      if (receipt.reason === 'operationMarked') {
        const assetId =
          'assetId' in action.payload ? (action.payload.assetId as CommodityId) : undefined
        const items = snap.player.warehouse.items.filter((i) => i.assetId === assetId && i.sellableAtTick > snap.tick)
        const minTicks = items.length
          ? Math.max(1, Math.min(...items.map((i) => i.sellableAtTick - snap.tick)))
          : 24
        setFeedback({
          ok: false,
          message: assetId ? t.markedWarnBanner(getGoodName(lang, assetId), minTicks) : getReasonText(lang, receipt.reason),
          markedHelp: true,
        })
      } else if (!['PAUSE', 'RESUME', 'SET_SPEED', 'MOVE_ITEM', 'ROTATE_ITEM'].includes(action.type) || !receipt.ok) {
        const base = getReasonText(lang, receipt.reason)
        const parts = [base]
        if (receipt.order) {
          parts.push(
            lang === 'zh'
              ? `成交 ${receipt.order.filled} / 未成 ${receipt.order.remaining}`
              : `Filled ${receipt.order.filled} / Remaining ${receipt.order.remaining}`,
          )
        }
        if (receipt.listingFee) {
          parts.push(
            lang === 'zh' ? `扣除上架费 ${receipt.listingFee}` : `Fee ${receipt.listingFee}`,
          )
        }
        setFeedback({
          ok: receipt.ok,
          message: parts.join(' · '),
          detail: customErrorHint,
        })
      }

      return receipt
    },
    [lang, runMockTurn, syncFromEngine],
  )

  const restartSession = useCallback(
    (mode: Mode, seed: number, enableAi: boolean) => {
      const validSeed = Number.isSafeInteger(seed) && seed >= 0 && seed <= 0xffff_ffff ? seed : 42
      const next = new MarketSession({ mode, seed: validSeed, ai: enableAi })
      sessionRef.current = next
      setAiEnabled(enableAi)
      commandIdRef.current = 0
      aiCommandIdRef.current = 0
      lastMockTickRef.current = 0
      const freshSnap = next.snapshot()
      cursorRef.current = freshSnap.lastEventSeq
      historiesRef.current = initHistories(freshSnap)
      setSnapshot(freshSnap)
      setHistories({ ...historiesRef.current })
      setEvents([])
      setAiLogs([])
      setLastCycleReport(null)
      setFeedback(null)
    },
    [],
  )

  const toggleAi = useCallback(
    (nextAi: boolean) => {
      const current = sessionRef.current?.snapshot()
      if (!current) return
      if (current.tick === 0 && sessionRef.current?.recordedCommandCount === 0) {
        restartSession(current.mode, current.seed, nextAi)
        setFeedback({ ok: true, message: uiCopy[lang].grokTickZeroApplied })
      } else {
        setAiEnabled(nextAi)
      }
    },
    [lang, restartSession],
  )

  const previewListing = useCallback((assetId: CommodityId, qty: number, price: number) => {
    return sessionRef.current?.previewListing(assetId, qty, price) ?? null
  }, [])

  const runAudit = useCallback(() => {
    const session = sessionRef.current
    if (!session) return
    session.audit()
    setFeedback({ ok: true, message: uiCopy[lang].auditSuccess })
  }, [lang])

  const exportReplay = useCallback(() => {
    const session = sessionRef.current
    if (!session) return
    const data = session.exportReplay()
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `darkzone-${data.options.mode}-seed${data.options.seed}-t${data.final.tick}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setFeedback({ ok: true, message: uiCopy[lang].replayExported })
  }, [lang])

  // Simulation loop driven by snapshot.running and snapshot.speed
  useEffect(() => {
    if (!snapshot.running || snapshot.ended) return
    const delayMs = Math.max(80, Math.round(snapshot.defaultTickIntervalMs / snapshot.speed))
    const timer = window.setTimeout(() => {
      const session = sessionRef.current
      if (!session) return
      session.advance(1)
      runMockTurn(lang)
      syncFromEngine()
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [snapshot.running, snapshot.ended, snapshot.tick, snapshot.speed, snapshot.defaultTickIntervalMs, lang, runMockTurn, syncFromEngine])

  const showBanner = useCallback((banner: FeedbackBanner) => {
    setFeedback(banner)
  }, [])

  const setSpeed = useCallback(
    (speed: Speed) => {
      dispatch({ type: 'SET_SPEED', payload: { speed } })
    },
    [dispatch],
  )

  return {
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
  }
}
