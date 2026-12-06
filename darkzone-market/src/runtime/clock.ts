import { MarketSession } from '../engine/session.js'
import type { SessionOptions, SnapshotV1 } from '../protocol/v1.js'

export type Schedule = (callback: () => void, intervalMs: number) => () => void

export class MarketClock {
  private listeners = new Set<(snapshot: SnapshotV1) => void>()
  private timer?: { cancel: () => void }
  private session: MarketSession

  constructor(private readonly schedule: Schedule, options?: SessionOptions) {
    this.session = new MarketSession(options)
  }

  get run() {
    return this.session
  }

  subscribe(listener: (snapshot: SnapshotV1) => void) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private publish() {
    const snapshot = this.run.snapshot()
    for (const listener of this.listeners) listener(snapshot)
  }

  dispatch(command: unknown) {
    const before = this.run.snapshot()
    const receipt = this.run.dispatch(command)
    const after = this.run.snapshot()
    if (after.speed !== before.speed && this.timer) {
      this.stop()
      this.start()
    }
    if (after !== before) this.publish()
    return receipt
  }

  reset(seed = this.run.seed) {
    this.session = new MarketSession({ ...this.run.options, seed })
    if (this.timer) {
      this.stop()
      this.start()
    }
    this.publish()
  }

  start() {
    if (this.timer) return
    const timer = { cancel: () => {} }
    this.timer = timer
    try {
      const cancel = this.schedule(() => {
        if (this.timer !== timer) return
        const before = this.run.snapshot()
        this.run.batch()
        if (this.run.snapshot() !== before) this.publish()
      }, this.run.snapshot().defaultTickIntervalMs / this.run.snapshot().speed)
      if (this.timer === timer) timer.cancel = cancel
      else cancel()
    } catch (error) {
      if (this.timer === timer) this.timer = undefined
      throw error
    }
  }

  stop() {
    const timer = this.timer
    this.timer = undefined
    timer?.cancel()
  }

  get diagnostics() {
    return { timers: Number(!!this.timer), subscriptions: this.listeners.size }
  }
}
