import { pathToFileURL } from 'node:url'
import {
  MarketSession, commodityIds, type ActionV1, type CommodityId, type LeaderboardRow, type SnapshotV1,
} from '../src/index.js'
import { aiDecisionInterval, fetchPolicy, mockPolicy, providerConfig, type Policy } from './ai.js'
import { grokIntegration } from '../src/presentation/grok.js'

export const benchmarkSeeds = [0, 1, 2, 3, 4, 7, 9, 11, 17, 24, 42, 64, 73, 119, 187, 321, 753, 2026, 98765, 4294967295] as const
export const benchmarkStyles = ['passive-supply', 'passive-rest', 'active'] as const
export type BenchmarkStyle = typeof benchmarkStyles[number]
type PlayerAction = (action: ActionV1) => void
type MarketView = SnapshotV1['markets'][CommodityId]
type TradeMemory = Partial<Record<CommodityId, { cost: number; tick: number }>>

const tax = (price: number, bps: number) => Math.ceil(price * bps / 10_000)
const percentages = (x: number, p: number) => Math.floor(x * p / 100)

/** Uses only visible prices, current holdings, and known recipes. */
export function activeDecision(view: SnapshotV1, recentBuys: TradeMemory): ActionV1 | null {
  const { player, tick, economy } = view
  const { cash, stock, sellable, orders } = player
  const market = (assetId: CommodityId) => view.markets[assetId]
  const official = (m: MarketView) => m.officialPrice ?? m.price
  const bestBid = (id: CommodityId) => market(id).bids[0]?.price ?? 0
  const bestAsk = (id: CommodityId) => market(id).asks[0]?.price
  const net = (price: number) => price - tax(price, economy.taxBps)
  const nearEnd = tick > 325
  const prepMinimum = { field_medkit: 1, weapon_parts: 3, circuit_board: 2, ap_ammo_box: 1,
    ballistic_vest: 1, thermal_optic: 0, secret_dossier: 0 }
  // Only join when on-hand gear covers the costly outcomes, or when their
  // weighted replacement cost remains low enough to trade around.
  const kitParts = [
    ['field_medkit', 1, 100], ['weapon_parts', 1, 100], ['circuit_board', 1, 100],
    ['weapon_parts', 3, 20], ['circuit_board', 2, 20], ['ap_ammo_box', 1, 65], ['ballistic_vest', 1, 15],
  ] as const
  const estimate = kitParts.reduce((sum, [id, minimum, chance]) => {
    const missing = chance === 100 ? Math.max(0, 1 - stock[id])
      : minimum > 1 ? Math.max(0, minimum - Math.max(1, stock[id])) : Math.max(0, minimum - stock[id])
    const m = market(id)
    return sum + Math.floor(missing * Math.min(percentages(official(m), 155),
      bestAsk(id) ?? percentages(official(m), 155)) * chance / 100)
  }, 0)
  const shouldRest = nearEnd || estimate > 1_100 || player.capacity - player.used < 10
  if (player.nextResting !== shouldRest && tick % 24 < 20)
    return { type: 'SET_REST', payload: { resting: shouldRest } }
  const referenceStock = (id: CommodityId) => (nearEnd || player.nextResting ? 0 : prepMinimum[id])
  let profitableBarter: ActionV1 | null = null
  let barterMargin = 0
  for (const offer of view.contacts) {
    const { inputs, output, cashFee, remaining } = offer
    if ((remaining.player ?? 0) < 1 || cashFee > cash || !commodityIds.every(id => stock[id] >= inputs[id] + referenceStock(id))) continue
    const outputBid = bestBid(output)
    if (!outputBid || player.used >= player.capacity) continue
    const opportunityCost = commodityIds.reduce((sum, id) =>
      sum + inputs[id] * Math.max(net(bestBid(id)), percentages(official(market(id)), 65)), cashFee)
    const margin = net(outputBid) - opportunityCost
    if (margin > Math.max(percentages(official(market(output)), 4), barterMargin)) {
      profitableBarter = { type: 'BARTER', payload: { offerId: offer.id, offerRevision: offer.revision } }
      barterMargin = margin
    }
  }
  if (profitableBarter) return profitableBarter

  // Prioritize deep, reasonably priced bids so a thin quote cannot set an entire lot's target.
  let bestSale: ActionV1 | null = null
  let bestGain = 0
  for (const assetId of commodityIds) {
    const m = market(assetId), bid = bestBid(assetId)
    const units = Math.min(sellable[assetId], stock[assetId] - referenceStock(assetId), m.bids[0]?.qty ?? 0, 4)
    const target = recentBuys[assetId] ? percentages(recentBuys[assetId]!.cost, nearEnd ? 98 : 108)
      : percentages(official(m), nearEnd ? 91 : cash < 9000 ? 89 : 103)
    if (units < 1 || net(bid) < target) continue
    const gain = units * (net(bid) - percentages(official(m), 58))
    if (gain > bestGain) {
      bestGain = gain
      bestSale = { type: 'SELL_NOW', payload: { assetId, qty: units, priceLimit: bid } }
    }
  }
  if (bestSale) return bestSale

  // Avoid paying management fees repeatedly for listings that sit behind a cheaper quote.
  for (const order of orders) {
    const best = bestAsk(order.assetId)
    const reference = official(market(order.assetId))
    if (orders.length >= 6 && best !== undefined && 100 * order.price > 126 * Math.max(best, reference))
      return { type: 'CANCEL_LISTING', payload: { assetId: order.assetId, orderId: order.id } }
  }
  if (orders.length < 6 && tick < 336) {
    const choices = commodityIds.flatMap(assetId => {
      const m = market(assetId)
      const qty = Math.min(sellable[assetId], stock[assetId] - referenceStock(assetId), 4)
      if (qty < 1 || orders.some(order => order.assetId === assetId)) return []
      const priorCost = recentBuys[assetId]?.cost ?? percentages(official(m), 92)
      const target = Math.max(percentages(priorCost, 112), percentages(official(m), stock[assetId] >= 5 ? 103 : 112))
      const ask = bestAsk(assetId) ?? official(m)
      const price = Math.min(m.maxListingPrice, Math.max(m.minListingPrice, ask - 1,
        bestBid(assetId) + 1, target))
      if (price > percentages(Math.max(ask, official(m)), 124)) return []
      return [{ assetId, qty, price }]
    }).sort((a, b) => b.price * b.qty - a.price * a.qty)
    if (choices.length) return { type: 'LIST_ITEMS', payload: choices[0] }
  }
  if (tick < 315 && cash > 8_000 && player.capacity - player.used >= 8) {
    const candidates: { assetId: CommodityId; qty: number; ask: number; margin: number }[] = []
    for (const assetId of commodityIds) {
      const m = market(assetId), ask = bestAsk(assetId)
      const prior = recentBuys[assetId]
      if (!ask || stock[assetId] > 4 || ask * 2 > cash || (prior && tick - prior.tick < 24)) continue
      const own = orders.some(order => order.assetId === assetId && order.price === ask)
      if (own || ask > percentages(official(m), 100) || ask > percentages(m.price, 103)) continue
      const qty = Math.min(4, m.asks[0].qty, Math.floor(cash / (tax(ask, economy.taxBps) + ask) / 3))
      if (qty > 0) candidates.push({ assetId, qty, ask, margin: (percentages(official(m), 115) - ask) * qty })
    }
    candidates.sort((a, b) => b.margin - a.margin)
    const best = candidates[0]
    if (best && best.margin > 100)
      return { type: 'BUY_NOW', payload: { assetId: best.assetId, qty: best.qty, priceLimit: best.ask } }
  }
  return null
}

export function startBenchmark(seed: number, style: BenchmarkStyle, ai = true) {
  const run = new MarketSession({ seed, mode: 'challenge', ai })
  const start = run.snapshot().leaderboard.player.totalValue
  let playerId = 0, aiId = 0, playerCommands = 0, aiCommands = 0, directFills = 0
  const recentBuys: TradeMemory = {}
  const send: PlayerAction = action => {
    const beforeCash = run.snapshot().player.cash
    const receipt = run.dispatch({ schemaVersion: 1, runId: run.runId, commandId: ++playerId, ...action })
    if (receipt.ok) playerCommands++
    directFills += receipt.order?.filled ?? 0
    if (action.type === 'BUY_NOW' && receipt.order?.filled) {
      const spent = beforeCash - run.snapshot().player.cash
      recentBuys[action.payload.assetId] = { cost: Math.ceil(spent / receipt.order.filled), tick: run.currentTick }
    }
  }
  const sendAI = (action: ActionV1 | null) => {
    if (!action) return
    const receipt = run.dispatchAI({ schemaVersion: 1, runId: run.runId, commandId: ++aiId, ...action })
    if (receipt.ok) aiCommands++
  }
  if (style === 'passive-rest') send({ type: 'SET_REST', payload: { resting: true } })
  function step() {
    run.advance(1)
    if (style === 'active' && run.currentTick % 4 === 0 && !run.snapshot().ended) {
      const action = activeDecision(run.snapshot(), recentBuys)
      if (action) send(action)
    }
  }
  function result() {
    const view = run.snapshot()
    const npcs = run.standings().filter(row => row.id.startsWith('npc-'))
    return { style, start, view, npcs, playerCommands, aiCommands, directFills }
  }
  return { run, step, sendAI, result }
}

export type BenchmarkResult = ReturnType<ReturnType<typeof startBenchmark>['result']>

export function runBenchmark(seed: number, style: BenchmarkStyle, ai = true): BenchmarkResult {
  const bench = startBenchmark(seed, style, ai)
  const end = bench.run.snapshot().endTick!
  for (let tick = 1; tick <= end; tick++) {
    bench.step()
    if (ai && tick < end && tick % aiDecisionInterval === 0) bench.sendAI(mockPolicy(bench.run.snapshot()))
  }
  bench.run.audit()
  return bench.result()
}

async function runProviderBenchmark(seed: number, policy: Policy) {
  const bench = startBenchmark(seed, 'passive-supply')
  const end = bench.run.snapshot().endTick!
  for (let tick = 1; tick <= end; tick++) {
    bench.step()
    if (tick < end && tick % aiDecisionInterval === 0) bench.sendAI(await policy(bench.run.snapshot()))
  }
  bench.run.audit()
  return bench.result()
}

function printResult(result: BenchmarkResult) {
  const { style, start, view, npcs, playerCommands, aiCommands, directFills } = result
  const summarize = ({ id, rank, totalValue, instantLiquidationValue }: LeaderboardRow) => ({
    id, rank, assets: totalValue, instantLiquidation: instantLiquidationValue,
  })
  const mid = Math.floor(npcs.length / 2)
  const median = (npcs[mid - 1]?.totalValue + npcs[mid]?.totalValue) / 2
  console.log(JSON.stringify({
    style, seed: view.seed, tick: view.tick, participants: view.leaderboard.total,
    player: { ...summarize(view.leaderboard.player), start, change: view.leaderboard.player.totalValue - start,
      cash: view.player.cash, locked: view.player.locked, commands: playerCommands, directFills },
    npcMedian: median, npcTopTen: npcs.slice(0, 10).map(summarize),
    mockOrLiveAI: view.leaderboard.ai ? { ...summarize(view.leaderboard.ai), commands: aiCommands } : null,
    prices: Object.fromEntries(commodityIds.map(id => {
      const { officialPrice, high, low, price, naturalVolume, systemVolume } = view.markets[id]
      return [id, { official: officialPrice, high, low, close: price, naturalVolume, systemVolume }]
    })),
    preparation: {
      completed: view.stats.prepCompleted, failed: view.stats.prepFailed, restRounds: view.stats.restRounds,
      emergencyValue: view.stats.emergencyValue, prepValue: view.stats.prepValue,
    },
  }, null, 2))
}

async function main(args: string[]) {
  let seed = 42, live = false
  const seen = new Set<string>()
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]
    if (seen.has(flag)) throw Error('Repeated benchmark argument')
    seen.add(flag)
    if (flag === '--live-ai') live = true
    else if (flag === '--seed' && /^\d+$/.test(args[i + 1] ?? '') && Number(args[i + 1]) <= 0xffff_ffff) seed = Number(args[++i])
    else throw Error('Usage: benchmark [--seed N] [--live-ai]')
  }
  const config = live ? providerConfig(process.env) : null
  console.log(grokIntegration.labels.zh.heading)
  console.log(grokIntegration.labels.zh.mock)
  console.log(`Preset: ${grokIntegration.baseURL}/chat/completions | model: ${grokIntegration.model} | key: ${grokIntegration.keyEnv}`)
  console.log('The three matched trials below use local Mock AI. No live calls are made by those trials.')
  if (live && !config) console.log('Live trial skipped because provider credentials or model configuration are missing.')
  for (const style of benchmarkStyles) printResult(runBenchmark(seed, style))
  if (config) {
    console.log(`Opt-in live provider trial, model: ${config.model} (passive-supply human comparison)`)
    printResult(await runProviderBenchmark(seed, fetchPolicy(config)))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : 'Benchmark could not complete')
    process.exitCode = 1
  })
}
