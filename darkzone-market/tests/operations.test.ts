import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../src/game/catalog.js'
import { createNpcStates, decideNpc } from '../src/game/npc.js'
import { drawPreparation, OperationCalendar, shouldNpcParticipate, SupplyMarkers } from '../src/game/operations.js'
import { Warehouse } from '../src/game/warehouse.js'

test('preparation is keyed per actor and cycle and has the agreed three baskets', () => {
  const expected = new Map([[5_050, 65], [5_650, 15], [4_750, 20]])
  const counts = new Map<number, number>()
  for (let cycle = 1; cycle <= 10_000; cycle++) {
    const basket = drawPreparation(42, 'player', cycle)
    assert.equal(basket[6], 0)
    assert.deepEqual(basket, drawPreparation(42, 'player', cycle))
    const value = basket.reduce((sum, qty, asset) => sum + qty * catalog[asset].referencePrice, 0)
    assert(expected.has(value))
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  for (const [value, pct] of expected) assert(Math.abs(counts.get(value)! / 100 - pct) < 1.5)
})

test('a 240-person operation calendar spreads batches evenly and previews no draw at lock', () => {
  const npcIds = createNpcStates(42).map(npc => npc.id)
  const calendar = new OperationCalendar([...npcIds].reverse())
  assert.equal(calendar.due(0).length, 0)
  assert.equal(calendar.due(3).length, 0)
  assert.deepEqual(calendar.locking(0), calendar.due(4))
  const due = [4, 8, 12, 16, 20, 24].flatMap(tick => {
    const owners = calendar.due(tick)
    assert.equal(owners.filter(id => id.startsWith('npc-')).length, 40)
    return owners
  })
  assert.equal(new Set(due.filter(id => id.startsWith('npc-'))).size, 240)
  assert.equal(calendar.nextTick('player', 20), 24)
  assert.equal(calendar.nextTick('player', 24), 48)
  assert.equal(calendar.nextTick('npc-001', 3), 4)
})

test('blocked stock clears only after 24 ticks and consumed items cannot reappear at expiry', () => {
  const markers = new SupplyMarkers()
  markers.record('a', 1, 4, 10)
  markers.record('a', 1, 2, 11)
  markers.record('a', 2, 1, 11)
  markers.record('b', 1, 1, 10)
  assert.equal(markers.blocked('a', 1), 6)
  assert.equal(markers.consume('a', 1, 3), 3)
  markers.expire(33)
  assert.equal(markers.blocked('a', 1), 3)
  markers.expire(34)
  assert.equal(markers.blocked('a', 1), 2)
  assert.equal(markers.blocked('b', 1), 0)
  assert.equal(markers.consume('a', 1, 7), 2)
  assert.equal(markers.blocked('a', 1), 0)
  markers.expire(35)
  assert.equal(markers.blocked('a', 2), 0)
  markers.audit(() => [0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(markers.replayState(), [])
})

test('a marked warehouse item stays blocked across relocation and organization, and is consumed first', () => {
  const warehouse = new Warehouse()
  assert(warehouse.add(0, 1))
  assert(warehouse.add(0, 2, 35))
  assert.equal(warehouse.move(2, 'backpack', 0, 0).ok, true)
  assert.equal(warehouse.find(2)?.sellableAtTick, 35)
  assert.equal(warehouse.list([3], 34), false)
  assert.deepEqual(warehouse.itemsFor(0, 3, 34), [1])
  assert.equal(warehouse.availableForOperations(0), 3)
  assert(!warehouse.consumeForOperations(0, 4, 34))
  assert(warehouse.consumeForOperations(0, 1, 34))
  assert.equal(warehouse.find(2), undefined)
  assert(warehouse.organize().ok)
  assert.equal(warehouse.find(3)?.sellableAtTick, 35)
  assert.equal(warehouse.list([3], 35), true)
  warehouse.audit([1, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0], 35)
})

test('bulk capacity preview respects grid footage and shared allowance without mutating inventory', () => {
  const warehouse = new Warehouse()
  assert(warehouse.add(0, 51))
  assert(warehouse.move(1, 'backpack', 0, 0).ok)
  assert(warehouse.list([2]))
  const before = warehouse.snapshot()
  for (const [i] of catalog.entries()) {
    const copy = warehouse.clone()
    let actual = 0
    while (copy.add(i, 1)) actual++
    assert.equal(warehouse.fitCount(i, 1000), actual)
    assert.equal(warehouse.fitCount(i, 2), Math.min(actual, 2))
  }
  assert.deepEqual(warehouse.snapshot(), before)
})

test('NPC market turns cannot list or sell blocked units, even under capacity pressure', () => {
  const actor = createNpcStates(42)[0]
  for (let i = 0; i < 40; i++) {
    const decision = decideNpc(actor, {
      tick: i + 1, cash: 0, stock: [1, 0, 0, 0, 0, 0, 0], held: catalog.map(() => 0),
      sellable: catalog.map(() => 0), capacity: 1, taxBps: 100, orders: [], offers: [],
      markets: catalog.map((item, j) => ({
        ask: null, cleanAsk: null, bid: j === 0 ? 325 : null, lastTrade: item.referencePrice,
      })),
    })
    assert.equal(decision, null)
  }
})

test('NPC intent retains prepared actors and parks an actor unable to fund the known minimum', () => {
  const npc = createNpcStates(42)[0]
  const view = { stock: [4, 4, 4, 1, 1, 0, 0], inventoryUsed: 14, capacity: 50, cash: 0,
    referencePrices: catalog.map(item => item.referencePrice), wasCapacityRest: false }
  let preparedParticipation = 0
  for (let i = 1; i <= 250; i++) {
    const tick = i * 24
    preparedParticipation += Number(shouldNpcParticipate(npc, tick, view).participates)
    assert.equal(shouldNpcParticipate(npc, tick, { ...view, stock: catalog.map(() => 0) }).participates, false)
  }
  assert(preparedParticipation > 220)
})
