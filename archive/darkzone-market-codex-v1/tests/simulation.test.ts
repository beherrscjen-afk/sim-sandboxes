import test from 'node:test'
import assert from 'node:assert/strict'
import { SimController, assets, reference, type Snapshot } from '../src/engine'

test('500 ticks: continuous activity, bounded price range, including leading and trailing gaps', () => {
  const sim = new SimController(42)
  const prices = assets.map(() => new Set<number>()),
    streak = [0, 0, 0],
    longest = [0, 0, 0]
  assert.equal(sim.getSnapshot().macro.inflation, null)
  for (let tick = 1; tick <= 500; tick++) {
    sim.batch()
    sim.audit()
    for (const a of assets) {
      const m = sim.getSnapshot().markets[a],
        bar = m.candles.at(-1)!
      assert.equal(bar.tick, tick)
      assert.equal(bar.close, m.price)
      if (bar.volume) {
        prices[a].add(bar.close)
        streak[a] = 0
      } else {
        assert.equal(bar.open, bar.close)
        streak[a]++
      }
      longest[a] = Math.max(longest[a], streak[a])
    }
  }
  for (const a of assets) {
    const low = Math.min(...prices[a]),
      high = Math.max(...prices[a])
    console.log({
      asset: a,
      low,
      high,
      longestGap: longest[a],
      volume: sim.getSnapshot().macro.volume[a],
    })
    assert.ok(prices[a].size >= 5 && low > reference[a] * 0.4 && high < reference[a] * 2)
    assert.ok(longest[a] < 50)
  }
})

function finite(value: unknown, checked: WeakSet<object>) {
  if (typeof value === 'number') assert.ok(Number.isFinite(value))
  if (!value || typeof value !== 'object' || checked.has(value)) return
  assert.ok(Object.isFrozen(value))
  checked.add(value)
  for (const child of Object.values(value)) finite(child, checked)
}

for (const seed of [0, 42, 4294967295])
  test('10,000 ticks of stacked shocks, seed ' + seed, () => {
    const sim = new SimController(seed),
      checked = new WeakSet<object>()
    const initial = sim.getSnapshot().macro.money
    let dry = 0
    for (let t = 1; t <= 10_000; t++) {
      // Stack to the cap, try to exceed it, then let temporary shocks expire.
      if (t % 350 >= 1 && t % 350 <= 4)
        for (const shock of ['mint', 'drop', 'tax', 'panic'] as const)
          sim.dispatch({ type: 'shock', shock })
      if (t % 350 === 75 || t % 350 === 125) {
        for (const shock of ['mint','drop','tax','panic'] as const) sim.dispatch({type:'shock',shock,delta:-1})
      }
      if (t % 37 === 0)
        sim.dispatch({
          type: 'order',
          ticket: {
            asset: assets[t % 3],
            side: t % 2 ? 'buy' : 'sell',
            kind: 'market',
            qty: 3,
          },
        })
      sim.batch()
      sim.audit()
      const s = sim.getSnapshot()
      finite(s, checked)
      assert.equal(s.tick, t)
      assert.equal(s.macro.money, initial + s.macro.minted)
      assert.ok(s.macro.taxBps >= 0 && s.macro.taxBps < 10000)
      assert.ok(s.events.length <= 100 && s.comparison.history.length <= 500)
      if (s.macro.liquidity === 'exhausted') dry++
      for (const m of s.markets) {
        assert.ok(m.candles.length <= 500 && m.trades.length <= 100)
        assert.ok(m.bids.length <= 5 && m.asks.length <= 5)
        assert.equal(m.price, m.candles.at(-1)!.close)
        if (m.bids.length && m.asks.length) assert.ok(m.bids[0].price < m.asks[0].price)
      }
    }
    const { money, minted, taxes, volume, produced, consumed } = sim.getSnapshot().macro
    console.log(
      JSON.stringify({ seed, money, minted, taxes, volume, produced, consumed, dryTicks: dry }),
    )
  })

test('5x batches publish once, preserve all bars, and replay identically', () => {
  const slow = new SimController(),
    fast = new SimController()
  fast.setSpeed(5)
  let count = 0
  fast.subscribe(() => count++)
  for (let i = 0; i < 100; i++) slow.batch()
  for (let i = 0; i < 20; i++) fast.batch()
  assert.equal(count, 20)
  const compare = (s: Snapshot) => [s.markets, s.macro, s.player, s.comparison, s.events]
  assert.deepEqual(compare(slow.getSnapshot()), compare(fast.getSnapshot()))
})

test('pause handles manual orders without advancing time. Reset discards queue and keeps snapshots immutable', () => {
  const sim = new SimController()
  sim.setRunning(false)
  const old = sim.getSnapshot()
  sim.dispatch({ type: 'order', ticket: { side: 'buy', asset: 1, qty: 1, kind: 'market' } })
  sim.batch()
  const s = sim.getSnapshot()
  assert.equal(s.tick, 0)
  assert.equal(s.receipt?.filled, 1)
  assert.equal(s.markets[1].candles[0].volume, 1)
  assert.equal(s.markets[0], old.markets[0])
  assert.equal(s.comparison, old.comparison)
  assert.equal(old.markets[1].candles[0].volume, 0)
  sim.dispatch({ type: 'shock', shock: 'mint' })
  sim.reset()
  sim.batch()
  assert.notEqual(sim.getSnapshot().runId, s.runId)
  assert.equal(sim.getSnapshot().macro.minted, 0)
})

test('repeated starts, resets, stops and unsubscribes leave no clock or listeners', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const sim = new SimController()
  for (let i = 0; i < 50; i++) {
    const off = sim.subscribe(() => {})
    sim.start()
    sim.start()
    sim.reset(i)
    t.mock.timers.tick(100)
    assert.equal(sim.getSnapshot().tick, 1)
    sim.stop()
    off()
    t.mock.timers.tick(100)
    assert.equal(sim.getSnapshot().tick, 1)
    assert.deepEqual(sim.diagnostics, { timers: 0, subscriptions: 0 })
  }
})

test('queue overload publishes a rejection, then continues accepting commands without resetting', () => {
  const sim = new SimController()
  sim.setRunning(false)
  const command = { type: 'order', ticket: { side: 'buy', asset: 0, qty: 1, kind: 'limit', price: 1 } } as const
  for (let i = 0; i < 100; i++) assert.equal(sim.dispatch(command), true)
  assert.equal(sim.dispatch(command), false)
  assert.equal(sim.dispatch({ type: 'shock', shock: 'mint' }), false)
  sim.batch()
  const s = sim.getSnapshot()
  assert.equal(s.receipt?.reason, 'queueFull')
  assert.equal(s.player.orders.length, 24)
  assert.equal(s.events.length, 100)
  assert.equal(s.macro.minted, 0)
  assert.equal(sim.maxOrderQty(command.ticket), 0)
  assert.equal(sim.dispatch({ type: 'cancel', asset: 0, id: s.player.orders[0].id }), true)
  sim.batch()
  assert.equal(sim.getSnapshot().receipt?.reason, 'cancelled')
  assert.equal(sim.getSnapshot().player.orders.length, 23)
  sim.audit()
})

test('malformed command payloads fail without throwing and valid queued inputs are copied', () => {
  const sim = new SimController()
  sim.setRunning(false)
  const before = sim.getSnapshot().player
  assert.equal(sim.dispatch({ type: 'order' } as Parameters<typeof sim.dispatch>[0]), false)
  assert.equal(sim.dispatch(null as unknown as Parameters<typeof sim.dispatch>[0]), false)
  sim.batch()
  assert.equal(sim.getSnapshot().receipt?.reason, 'invalidCommand')
  assert.deepEqual(sim.getSnapshot().player, before)
  const ticket = { asset: 0, side: 'buy', kind: 'limit', price: 1, qty: 1 } as const
  const editable = { ...ticket, qty: 1 }
  assert.equal(sim.dispatch({ type: 'order', ticket: editable }), true)
  editable.qty = Infinity
  sim.batch()
  assert.equal(sim.getSnapshot().receipt?.reason, 'rested')
  assert.equal(sim.getSnapshot().player.orders[0].qty, 1)
  sim.audit()
})
