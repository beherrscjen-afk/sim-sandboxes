import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../src/game/catalog.js'
import {
  barterRecipe, barterSlots, drawSupply, liquidationFloor, recoveryPrice, supplyStrategies,
} from '../src/game/rules.js'
import {
  createNpcStates, decideNpc, NpcScheduler, npcInitialCash, npcInitialStock, type NpcView,
} from '../src/game/npc.js'

const total = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

test('all strategies draw every commodity, vary batch size and keep average reference value close', () => {
  const results = supplyStrategies.map((strategy) => {
    const counts = catalog.map(() => 0)
    const batchSizes = new Set<number>()
    for (let seed = 1; seed <= 40; seed++) {
      for (let cycle = 1; cycle <= 250; cycle++) {
        const stock = drawSupply(seed, 'actor', cycle, strategy)
        stock.forEach((qty, asset) => { counts[asset] += qty })
        batchSizes.add(total(stock))
      }
    }
    assert.ok(counts.every((qty) => qty > 0))
    assert.ok(batchSizes.size > 1)
    return { meanSize: total(counts) / 10_000, meanValue: total(counts.map((qty, i) => qty * catalog[i].referencePrice)) / 10_000 }
  })
  assert.ok(results[0].meanSize > results[1].meanSize && results[1].meanSize > results[2].meanSize)
  const values = results.map(({ meanValue }) => meanValue)
  assert.ok(Math.max(...values) < Math.min(...values) * 1.10, JSON.stringify(results))
})

test('supplies are actor-and-cycle keyed and events change actual available stock', () => {
  const baseline = new Map<number, number[]>()
  const unblocked = catalog.map(() => 0)
  const restricted = catalog.map(() => 0)
  for (let i = 0; i < 250; i++) baseline.set(i, drawSupply(753, 'a' + i, 3, 'balanced_runner'))
  for (let i = 249; i >= 0; i--) {
    assert.deepEqual(drawSupply(753, 'a' + i, 3, 'balanced_runner'), baseline.get(i))
    const influenced = drawSupply(753, 'a' + i, 3, 'balanced_runner', { shortageAssets: [2, 3], surgeAsset: 0 })
    influenced.forEach((qty, asset) => { restricted[asset] += qty })
    baseline.get(i)!.forEach((qty, asset) => { unblocked[asset] += qty })
  }
  assert.equal(restricted[2], 0)
  assert.equal(restricted[3], 0)
  assert.ok(restricted[0] > unblocked[0])
})

test('offers preserve the three compression ratios and control effective reference cost', () => {
  const expected = [[5, 2], [7, 4], [12, 2]]
  for (const [i, { id }] of barterSlots.entries()) {
    const cycles = new Set<number>()
    let previous: ReturnType<typeof barterRecipe> | undefined
    for (let cycle = 0; cycle < 15; cycle++) {
      const recipe = barterRecipe(42, id, cycle)
      const { inputs, output, cashFee } = recipe
      const cost = cashFee + total(inputs.map((qty, asset) => qty * catalog[asset].referencePrice))
      const outputPrice = catalog[output].referencePrice
      assert.ok(cost / outputPrice >= 0.90 && cost / outputPrice <= 1.03)
      assert.equal(inputs[output], 0)
      if (i < 3) {
        const inputSlots = total(inputs.map((qty, asset) => qty * catalog[asset].width * catalog[asset].height))
        assert.deepEqual([inputSlots, catalog[output].width * catalog[output].height], expected[i])
      } else if (previous) {
        assert.notDeepEqual(recipe, previous)
      }
      previous = recipe
      cycles.add(output)
    }
    if (i === 3) assert.equal(cycles.size, 4)
  }
  const special = barterSlots[3]
  assert.equal(special.limit, 1)
  assert.ok(barterSlots.every((slot) => special.interval >= slot.interval && special.firstRefreshTick >= slot.firstRefreshTick))
  for (let i = 0; i < catalog.length; i++) assert.ok(liquidationFloor(i) <= recoveryPrice(i))
})

test('240 actor schedule wakes a small stable queue and can be restored in another input order', () => {
  const actors = createNpcStates(42)
  const careless = actors.filter((a) => a.profile === 'careless')
  assert.equal(actors.length, 240)
  assert.equal(careless.length, 10)
  assert.ok(careless.every((a) => npcInitialCash(a) === 5_000 && total(npcInitialStock(a)) < 5))
  const schedule = new NpcScheduler(actors)
  let count = 0
  const sample = (start: number, end: number, from: NpcScheduler) => {
    const result: string[][] = []
    for (let tick = start; tick < end; tick++) {
      const due = from.due(tick)
      assert.ok(due.length < 40)
      result.push(due.map(({ id }) => id))
      for (const actor of due) {
        count++
        assert.equal(actor.nextTick, tick)
        from.reschedule(actor, tick)
        assert.ok(actor.nextTick >= tick + 9)
      }
    }
    return result
  }
  sample(1, 80, schedule)
  assert.ok(count > 800 && count < 1_600)
  const restored = new NpcScheduler(actors.map((actor) => ({ ...actor })).reverse())
  assert.deepEqual(sample(80, 130, schedule), sample(80, 130, restored))
})

test('ordinary sellers ignore outliers, usually queue at the real ask, and decisions are pure', () => {
  const actors = createNpcStates(42)
  const actor = actors[0]
  const view: NpcView = {
    tick: 1, cash: 0, stock: [1, 0, 0, 0, 0, 0, 0], held: catalog.map(() => 0), capacity: 50,
    taxBps: 100, markets: catalog.map((item, i) => ({
      ask: i ? null : 300,
      cleanAsk: i ? null : 520,
      bid: null,
      lastTrade: item.referencePrice,
    })), orders: [], offers: [],
  }
  const decisions = Array.from({ length: 100 }, (_, i) => decideNpc(actor, { ...view, tick: i + 1 }))
  assert.deepEqual(decisions[0], decideNpc(actor, view))
  const lists = decisions.filter((decision) => decision?.type === 'list')
  assert.ok(lists.length > 40 && lists.length < 100)
  assert.ok(lists.every((d) => d.asset === 0 && (d.price === 519 || d.price === 520) && !d.offAnchor))
  assert.ok(lists.filter((d) => d.price === 520).length > lists.length * 0.65)

  const careless = actors.find((a) => a.profile === 'careless')!
  const rareListings = Array.from({ length: 500 }, (_, i) => decideNpc(careless, { ...view, tick: i + 1 }))
    .filter((decision) => decision?.type === 'list').filter((decision) => decision.offAnchor)
  assert.ok(rareListings.length > 0 && rareListings.length < 200)
  assert.ok(rareListings.every((d) => d.qty === 1))
})
