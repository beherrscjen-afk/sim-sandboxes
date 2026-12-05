import assert from 'node:assert/strict'
import test from 'node:test'
import { Ledger } from '../src/engine/ledger'
import { Conditions } from '../src/engine/macro'
import { OrderBook } from '../src/engine/orderBook'
import { SimController, type EventMessage, type Shock } from '../src/engine'

test('all shock levels move both ways within 0–3 and money reconciles after each command',()=>{
  const sim=new SimController()
  sim.setRunning(false)
  const initial=sim.getSnapshot().macro.money
  let version=sim.getSnapshot().version
  for(const shock of ['mint','drop','tax','panic'] as const satisfies readonly Shock[]){
    for(const [delta,expected] of [[-1,0],[1,1],[1,2],[1,3],[1,3],[-1,2],[-1,1],[-1,0],[-1,0]] as const) {
      sim.dispatch({type:'shock',shock,delta})
      sim.batch()
      sim.audit()
      const s=sim.getSnapshot()
      assert.equal(s.tick,0)
      assert.ok(s.version>version)
      version=s.version
      assert.equal(s.macro.shocks[shock],expected)
      assert.equal(s.macro.minted,expected*(shock==='mint'?Math.floor(initial/10):0))
      assert.equal(s.macro.money,initial+s.macro.minted)
      assert.equal(s.macro.taxBps,shock==='tax'?100*2**expected:100)
    }
  }
})

test('contraction is atomic when available agent cash is insufficient; frozen funds still settle',()=>{
  const l=new Ledger()
  l.add('maker',10_000,[0,0,0])
  l.add('player',0,[10,0,0])
  const c=new Conditions(l,()=>{})
  const b=new OrderBook(0,l,1000)
  c.shock('mint',0)
  assert.equal(l.money,11_000)
  assert.ok(b.place('maker',{asset:0,side:'buy',kind:'limit',price:1000,qty:10},100,0).ok)
  c.shock('mint',0,-1)
  assert.equal(c.shocks.mint,1)
  assert.equal(l.account('maker').cash,900)
  assert.equal(l.account('maker').locked,10100)
  assert.equal(l.money,11000)
  l.audit()
  b.cancel('maker',b.orders('maker')[0].id)
  c.shock('mint',0,-1)
  assert.equal(l.account('maker').cash,10_000)
  assert.equal(l.money,10_000)
  l.audit()
})

test('tax reduction prices new orders at the lower rate and honors each resting reservation',()=>{
  const l=new Ledger()
  l.add('a',10000,[0,0,0])
  l.add('b',0,[1,0,0])
  const conditions=new Conditions(l,()=>{})
  const b=new OrderBook(0,l,1000)
  conditions.shock('tax',1)
  conditions.shock('tax',2)
  assert.equal(conditions.taxBps,400)
  b.place('a',{asset:0,side:'buy',kind:'limit',price:1000,qty:1},conditions.taxBps,2)
  conditions.shock('tax',3,-1)
  assert.equal(conditions.taxBps,200)
  assert.equal(l.account('a').locked,1040)
  const fill=b.place('b',{asset:0,side:'sell',kind:'market',qty:1},conditions.taxBps,3)
  assert.equal(fill.filled,1)
  assert.equal(l.account('a').cash,8960)
  assert.equal(l.account('b').cash,980)
  assert.equal(l.taxPool,60)
  l.audit()
})

test('issuance near the currency cap rejects the whole tranche, including its first allocation', () => {
  const l = new Ledger()
  l.add('a', 475_000_000_000_000, [0, 0, 0])
  l.add('b', 475_000_000_000_000, [0, 0, 0])
  const events: EventMessage[] = []
  const c = new Conditions(l, (event) => events.push(event))
  c.shock('mint', 1)
  assert.equal(c.shocks.mint, 0)
  assert.equal(l.minted, 0)
  assert.equal(l.account('a').cash, 475_000_000_000_000)
  assert.equal(l.account('b').cash, 475_000_000_000_000)
  assert.deepEqual(events, [{ kind: 'mintUnavailable' }])
  l.audit()
})

test('empty recipient set cannot issue and cooling preserves remaining shock deadline', () => {
  const l = new Ledger(1000)
  const c = new Conditions(l, () => {})
  c.shock('mint', 1)
  assert.equal(c.shocks.mint, 0)
  assert.equal(l.minted, 0)
  c.shock('tax', Number.POSITIVE_INFINITY)
  assert.equal(c.taxBps, 100)
  c.shock('tax', 1)
  c.shock('tax', 8)
  c.shock('tax', 20, -1)
  c.expire(207)
  assert.equal(c.taxBps, 200)
  c.expire(208)
  assert.equal(c.taxBps, 100)
  l.audit()
})
