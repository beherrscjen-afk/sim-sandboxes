import assert from 'node:assert/strict'
import test from 'node:test'
import { MarketSession, commodityIds, type ActionV1, type CommodityId } from '../src/index.js'
import { benchmarkSeeds, startBenchmark } from '../tools/benchmark.js'

function sender(session: MarketSession) {
  let nextId = 0
  return (action: ActionV1, actor: 'player' | 'ai' = 'player') => {
    const command = { schemaVersion: 1, runId: session.runId, commandId: ++nextId, ...action }
    return actor === 'player' ? session.dispatch(command) : session.dispatchAI(command)
  }
}

test('M3 balances both passive styles, active trade, and ordinary price discovery across twenty predeclared seeds', () => {
  const directions = commodityIds.map(() => ({ up: 0, down: 0, both: 0 }))
  const windowCoverage = commodityIds.map(() => 0)
  const passRanks: number[] = [], restRanks: number[] = []
  const preparation = { emergency: 0, total: 0, complete: 0, failed: 0, rest: 0 }
  let activeWins = 0
  const window = [60, 60, 60, 120, 120, 120, 360]
  let quietTicks = 0

  for (const seed of benchmarkSeeds) {
    // Every style sees the same seed and the same other participants, with AI disabled
    // for the balance measurement so no provider or Mock differences skew the baseline.
    const passive = startBenchmark(seed, 'passive-supply', false)
    const rest = startBenchmark(seed, 'passive-rest', false)
    const active = startBenchmark(seed, 'active', false)
    const openingPlayer = rest.run.snapshot().player
    let cursor = passive.run.snapshot().lastEventSeq
    const seen = commodityIds.map(() => new Set<number>())
    const movement = commodityIds.map(() => ({ up: false, down: false }))
    for (let tick = 1; tick <= 360; tick++) {
      passive.step()
      rest.step()
      active.step()
      const page = passive.run.readEvents(passive.run.runId, cursor)
      assert.equal(page.status, 'ok')
      cursor = page.lastEventSeq
      let natural = false
      for (const entry of page.events) {
        assert.notEqual(entry.type, 'EVENT_STARTED', 'regular challenges are not scripted disasters')
        if (entry.type !== 'TRADE' || entry.payload.source !== 'market') continue
        const { assetId, price, officialPrice, buyer, seller } = entry.payload
        assert.notEqual(buyer, seller)
        assert(officialPrice > 0)
        const i = commodityIds.indexOf(assetId)
        movement[i].up ||= price * 100 >= officialPrice * 103
        movement[i].down ||= price * 100 <= officialPrice * 97
        seen[i].add(Math.floor((tick - 1) / window[i]))
        natural = true
      }
      if (!natural) quietTicks++
    }
    for (const policy of [passive, rest, active]) policy.run.audit()
    const base = passive.result(), paused = rest.result(), trader = active.result()
    assert.equal(base.view.ended, true)
    assert.equal(paused.view.ended, true)
    assert.equal(base.playerCommands, 0)
    assert.equal(paused.playerCommands, 1, 'passive rest set its stance once')
    assert(trader.playerCommands > 1 && trader.directFills > 0, 'the active benchmark must actually trade')
    assert.equal(paused.view.player.cash, openingPlayer.cash, 'rest should not spend or receive any preparation money in a baseline')
    assert.deepEqual(paused.view.player.stock, openingPlayer.stock)
    passRanks.push(base.view.leaderboard.player.rank / base.view.leaderboard.total)
    restRanks.push(paused.view.leaderboard.player.rank / paused.view.leaderboard.total)
    if (trader.view.leaderboard.player.totalValue > Math.max(base.view.leaderboard.player.totalValue, paused.view.leaderboard.player.totalValue)) activeWins++
    preparation.total += base.view.stats.prepValue
    preparation.emergency += base.view.stats.emergencyValue
    preparation.complete += base.view.stats.prepCompleted
    preparation.failed += base.view.stats.prepFailed
    preparation.rest += base.view.stats.restRounds
    for (const [i, { up, down }] of movement.entries()) {
      if (up) directions[i].up++
      if (down) directions[i].down++
      if (up && down) directions[i].both++
      windowCoverage[i] += seen[i].size
    }
  }
  const assess = (ranks: number[]) => {
    const ordered = ranks.slice().sort((a, b) => a - b)
    return { median: (ordered[9] + ordered[10]) / 2, lowerHalf: ranks.filter(rank => rank > 0.5).length, ranks }
  }
  const passiveSupply = assess(passRanks), passiveRest = assess(restRanks)
  const emergencyShare = preparation.emergency / preparation.total
  console.log(JSON.stringify({ seeds: benchmarkSeeds, directions, windowCoverage, quietTicks, passiveSupply, passiveRest,
    activeWins, emergencyShare, preparation }))
  assert(quietTicks > 0, 'do not force artificial activity every tick')
  assert(directions.every(asset => asset.up > 0 && asset.down > 0), 'every good should trade on both sides of its reference')
  assert(directions.filter(asset => asset.both >= 10).length >= 6, 'six goods must trade both ways in at least ten seeds')
  windowCoverage.forEach((count, i) => {
    assert(count >= benchmarkSeeds.length * 360 / window[i] * (i < 3 ? 0.90 : 0.80), commodityIds[i] + ' lacked natural windows')
  })
  for (const [style, result] of Object.entries({ passiveSupply, passiveRest })) {
    assert(result.median >= 0.60 && result.median <= 0.85, style + ' median must be 60–85% from first place')
    assert(result.lowerHalf >= 16, style + ' must be in the lower half in 16/20 seeds')
  }
  assert(activeWins >= 15, 'active must beat both passive strategies in 15/20 seeds')
  assert(emergencyShare <= 0.08, 'ordinary emergency reference cost must not exceed 8%')
})

test('buying marks physical and aggregate stock; rest does not change the expiry', () => {
  const run = new MarketSession({ mode: 'sandbox', seed: 42, ai: true })
  const send = sender(run)
  const item: CommodityId = 'field_medkit'
  const before = new Set(run.snapshot().player.warehouse.items.map(x => x.instanceId))
  assert(send({ type: 'SET_REST', payload: { resting: true } }).ok)
  assert.equal(send({ type: 'BUY_NOW', payload: { assetId: item, qty: 1 } }).order?.filled, 1)
  const marked = run.snapshot().player.warehouse.items.find(x => !before.has(x.instanceId))!
  assert.equal(marked.assetId, item)
  assert.equal(marked.sellableAtTick, 24)
  assert.equal(send({ type: 'LIST_ITEMS', payload: { assetId: item, qty: 1, price: 700, instanceIds: [marked.instanceId] } }).reason, 'operationMarked')
  const available = run.snapshot().player.sellable[item]
  const aiBefore = run.snapshot().ai!
  assert.equal(send({ type: 'BUY_NOW', payload: { assetId: item, qty: 1 } }, 'ai').order?.filled, 1)
  assert.equal(run.snapshot().ai!.sellable[item], aiBefore.sellable[item])
  assert.equal(run.snapshot().ai!.stock[item], aiBefore.stock[item] + 1)
  const aiSale = send({ type: 'SELL_NOW', payload: { assetId: item, qty: aiBefore.stock[item] + 1 } }, 'ai')
  assert(aiSale.order?.filled && aiSale.order.filled <= aiBefore.sellable[item])
  assert.equal(run.snapshot().ai!.stock[item] - run.snapshot().ai!.sellable[item], 1)
  assert.equal(send({ type: 'LIST_ITEMS', payload: {
    assetId: item, qty: run.snapshot().ai!.stock[item], price: 700,
  } }, 'ai').reason, 'operationMarked')
  run.advance(23)
  assert.equal(run.snapshot().player.sellable[item], available)
  run.advance(1)
  assert.equal(run.snapshot().player.resting, true)
  assert.equal(run.snapshot().player.sellable[item], available + 1)
  run.audit()
})

test('cycle lock commits the stance before preparation and preserves the next user choice', () => {
  const run = new MarketSession({ mode: 'sandbox', seed: 42 })
  const send = sender(run)
  run.advance(19)
  assert.equal(run.snapshot().player.restLockTick, 20)
  assert(send({ type: 'SET_REST', payload: { resting: true } }).ok)
  run.advance(1)
  assert(send({ type: 'SET_REST', payload: { resting: false } }).ok)
  run.advance(4)
  assert.equal(run.snapshot().player.resting, true)
  assert.equal(run.snapshot().player.nextResting, false)
  const cursor = run.snapshot().lastEventSeq
  run.advance(24)
  assert.equal(run.snapshot().player.resting, false)
  const events = run.readEvents(run.runId, cursor)
  assert.equal(events.status, 'ok')
  const mine = events.events.filter(e => 'id' in e.payload && e.payload.id === 'player')
  const prep = mine.findIndex(e => e.type === 'PREPARATION')
  const reward = mine.findIndex(e => e.type === 'SUPPLY_DROP')
  assert(prep >= 0 && reward > prep, 'prepare before awarding any supply')
  run.audit()
})

test('cash levy follows the matched control and repeats cannot collect again', () => {
  const control = new MarketSession({ seed: 42 })
  const treated = new MarketSession({ seed: 42 })
  const send = sender(treated)
  const initial = treated.snapshot().economy
  assert(send({ type: 'TRIGGER_EVENT', payload: { event: 'CAPITAL_LEVY' } }).ok)
  const after = treated.snapshot()
  assert.equal(after.player.cash, control.snapshot().player.cash - 1600)
  const levy = after.stats.levied
  assert(levy > 0 && levy <= initial.participantCash * .06)
  assert.equal(after.economy.participantCash + levy, initial.participantCash)
  assert.equal(after.economy.publicSealed - initial.publicSealed, levy)
  assert.equal(after.economy.money, initial.money)
  assert.equal(send({ type: 'TRIGGER_EVENT', payload: { event: 'CAPITAL_LEVY' } }).ok, false)
  assert.equal(send({ type: 'TRIGGER_EVENT', payload: { event: 'TEMP_TAX' } }).reason, 'eventCooldown')
  assert.equal(treated.snapshot().stats.levied, levy)
  treated.advance(48)
  assert.equal(treated.snapshot().economy.publicSealed, 0)
  treated.audit()
})

test('on the same seed attrition consumes existing equipment and seals cash without forced replenishment', () => {
  const control = new MarketSession({ seed: 42 })
  const treated = new MarketSession({ seed: 42 })
  assert(sender(treated)({ type: 'TRIGGER_EVENT', payload: { event: 'ATTRITION_SURGE' } }).ok)
  treated.advance(24)
  control.advance(24)
  assert.equal(control.snapshot().stats.attritionUnits, 0)
  const after = treated.snapshot()
  assert(after.stats.attritionUnits > 0)
  assert(after.economy.publicSealed > 0)
  assert.equal(after.economy.money, control.snapshot().economy.money)
  treated.audit()
})

test('on the same seed public liquidation lowers the executable ask using previously recovered inventory', () => {
  const run = new MarketSession({ seed: 42, mode: 'sandbox' })
  const control = new MarketSession({ seed: 42, mode: 'sandbox' })
  const send = sender(run)
  const sendControl = sender(control)
  for (const assetId of commodityIds) {
    const qty = run.snapshot().player.sellable[assetId]
    if (!qty) continue
    const action = { type: 'SELL_NOW', payload: { assetId, qty } } as const
    assert.deepEqual(send(action), sendControl(action))
  }
  // Sell into the public book, then wait for the upward participant quotes to recover.
  const assetId = 'field_medkit'
  for (let tick = 0; tick < 30; tick++) {
    const market = control.snapshot().markets[assetId]
    if (control.snapshot().economy.publicStock[assetId] >= 2 &&
        (market.asks[0]?.price ?? 0) >= market.officialPrice && market.price >= market.officialPrice) break
    control.advance(1)
    run.advance(1)
  }
  const before = control.snapshot()
  assert(before.economy.publicStock[assetId] >= 2)
  assert(send({ type: 'TRIGGER_EVENT', payload: { event: 'STATE_DUMP', assetId } }).ok)
  const after = run.snapshot()
  assert(after.economy.publicStock[assetId] < before.economy.publicStock[assetId])
  const ask = after.markets[assetId].asks[0]?.price
  assert(ask !== undefined && ask < before.markets[assetId].asks[0].price)
  assert.equal(after.economy.produced[assetId], before.economy.produced[assetId], 'the public lot came from existing stock')
  assert.equal(after.economy.money, before.economy.money)
  const cursor = after.lastEventSeq
  assert.equal(send({ type: 'BUY_NOW', payload: { assetId, qty: 1, priceLimit: ask } }).order?.filled, 1)
  const traded = run.readEvents(run.runId, cursor)
  assert.equal(traded.status, 'ok')
  assert(traded.events.some(e => e.type === 'TRADE' && e.payload.source === 'stateDump' && e.payload.price === ask))
  const received = run.snapshot().player.warehouse.items.find(item => item.assetId === assetId)!
  assert.equal(received.sellableAtTick, run.currentTick + 24)
  run.audit()
})

test('shortage reduces production and a temporary tax expires without repricing old listings', () => {
  const short = new MarketSession({ seed: 42 })
  const control = new MarketSession({ seed: 42 })
  const taxed = new MarketSession({ seed: 42 })
  const assetId = 'thermal_optic'
  assert(sender(short)({ type: 'TRIGGER_EVENT', payload: { event: 'SHORTAGE', assetId } }).ok)
  const send = sender(taxed)
  assert(send({ type: 'LIST_ITEMS', payload: { assetId: 'field_medkit', qty: 1, price: 850 } }).ok)
  assert(send({ type: 'TRIGGER_EVENT', payload: { event: 'TEMP_TAX' } }).ok)
  assert(send({ type: 'LIST_ITEMS', payload: { assetId: 'ballistic_vest', qty: 1, price: 6000 } }).ok)
  assert.equal(control.snapshot().economy.taxBps, 100)
  assert.equal(taxed.snapshot().economy.taxBps, 600)
  assert.deepEqual(taxed.snapshot().player.orders.map(order => order.taxBps), [100, 600])
  assert(taxed.snapshot().economy.listingFees > control.snapshot().economy.listingFees)
  for (const session of [short, control, taxed]) session.advance(47)
  assert(short.snapshot().economy.produced[assetId] < control.snapshot().economy.produced[assetId])
  taxed.advance(1)
  assert.equal(taxed.snapshot().economy.taxBps, 100)
  for (const session of [short, control, taxed]) session.audit()
})

test('AI cannot trigger any human disaster and invalid listing quotes cannot charge cash', () => {
  const run = new MarketSession({ mode: 'sandbox', seed: 42, ai: true })
  const send = sender(run)
  const initial = run.snapshot()
  for (const event of ['CAPITAL_LEVY', 'ATTRITION_SURGE', 'STATE_DUMP', 'TEMP_TAX', 'SHORTAGE'] as const) {
    assert.equal(send({ type: 'TRIGGER_EVENT', payload: { event, assetId: 'field_medkit' } }, 'ai').reason, 'forbidden')
  }
  assert.equal(run.snapshot(), initial)
  const market = initial.markets.field_medkit
  assert.equal(send({ type: 'LIST_ITEMS', payload: {
    assetId: 'field_medkit', qty: 1, price: market.minListingPrice - 1,
  } }).reason, 'listingLimit')
  assert.equal(send({ type: 'LIST_ITEMS', payload: {
    assetId: 'field_medkit', qty: 1, price: 1000, referenceRevision: market.referenceRevision + 1,
  } }).reason, 'staleQuote')
  assert.equal(run.snapshot().economy.listingFees, 0)
  const posted = send({ type: 'LIST_ITEMS', payload: { assetId: 'field_medkit', qty: 1, price: 1000 } })
  assert(posted.ok && (posted.listingFee ?? 0) > 0)
  assert(send({ type: 'CANCEL_LISTING', payload: { assetId: 'field_medkit', orderId: posted.order!.id! } }).ok)
  assert.equal(run.snapshot().economy.listingFees, posted.listingFee)
  assert.equal(run.snapshot().player.cash, initial.player.cash - posted.listingFee!)
  run.audit()
})
