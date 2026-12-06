# Headless protocol v1

Import the public API from the built package entry point. The simulation runs in TypeScript with no external runtime dependencies. The host supplies time, presentation, storage and optional model inference. The engine runs synchronously from explicit inputs.

The current wire schema is 1 and the rules version is `darkzone-trading-v2`. The previous three-asset rules remain available on the M1 branch. A host should check both version identifiers before loading an exported replay.

## Sessions and timing

Create a market with `{ mode, seed, ai }`. A seed is an unsigned 32-bit integer. The AI slot is off unless enabled at creation. The repeatable challenge runs for 360 ticks and reports a final rank and valuation. Sandbox continues beyond that point and supports streaming replay history. A run's seed stays fixed.

The first snapshot is paused. The default 1× tick is 4,000 ms. At 2× and 4×, the host uses a 2,000 ms or 1,000 ms interval while processing every simulated tick in order. Clock callbacks do not make up skipped wall-clock time after a scheduling delay. A paused session can run a single tick with `STEP`. Trading, inventory, barter and manual market actions apply at the current tick, including while paused. The AI slot follows the same economic rules with the count-based warehouse model.

`snapshot()` returns the current immutable projection. `advance(steps)` explicitly drives the simulation for replay and headless tests. The host can use the optional `MarketClock` with an injected scheduler. Session, sequence and item revisions are local to a run. A host replacing its worker should discard messages from the retired worker.

## Command envelope

A wire command contains `schemaVersion: 1`, `runId`, a positive safe-integer `commandId`, `type` and `payload`. Send plain JSON objects, with increasing IDs in the actor's command stream. The session binds actor authority at the method boundary. Call `dispatch()` for the player and `dispatchAI()` for the optional AI. The wire envelope carries no actor field.

| Type | Payload and effect |
| --- | --- |
| `BUY_NOW` | `assetId`, `qty`, optional `priceLimit`. Buys against the lowest available ask first. A limit is the maximum price per item before tax. |
| `SELL_NOW` | `assetId`, `qty`, optional `priceLimit`. Sells stock against the highest available bid first. A limit is the minimum price per item before tax. |
| `LIST_ITEMS` | `assetId`, `qty`, `price`, optional `instanceIds` for explicit player items. Reserves stock and submits a sell limit. A listing can cross the current bid. |
| `CANCEL_LISTING` | `assetId`, `orderId`. Restores the remaining lot to the warehouse if it fits. |
| `BARTER` | `offerId`, optional `offerRevision`. Applies the current recipe and any cash fee, and spends one use from the actor's quota. |
| `SET_SUPPLY_STRATEGY` | `strategy`. Stages a strategy for the next scheduled drop. |
| `MOVE_ITEM` | `instanceId`, `zone`, `x`, `y`, optional `rotated` and `expectedRevision`. Position is the upper-left cell. |
| `ROTATE_ITEM` | `instanceId`, optional `expectedRevision`. Rotates in place around the upper-left cell. |
| `AUTO_ORGANIZE_WAREHOUSE` | Empty object. Rearranges the warehouse and staging backpack deterministically, moving staging items back where possible. |
| `TRIGGER_EVENT` | `event`, with `assetId` for a commodity-specific event. The same event type can be active only once. |
| `SET_TAX` | `bps` from 0 to 800. Adjusts the base tax rate for new orders. |
| `REFRESH_CONTACT` | `offerId`. Sandbox only. Refreshes the selected contact, increments its revision and restarts its countdown. |
| `SET_SPEED` | `speed` of 1, 2 or 4. |
| `PAUSE`, `RESUME`, `STEP` | Empty object. `STEP` requires a paused run. |

Only the first six trade and supply commands are allowed via `dispatchAI()`. An AI turn cannot move the player's inventory, change a clock, trigger an event, set tax or force a contact refresh. NPCs have a separate local decision loop that can trade and barter. No automatic event calendar runs in the ordinary challenge. A successful event trigger, manual tax change, or sandbox contact refresh sets `manualEventsTriggered` on the snapshot and exported replay.

A receipt identifies the command and tick with `ok` and a stable English `reason` code. An order receipt also has `filled`, `remaining`, and, when applicable, its resting order ID and whether the rest was cancelled. Both immediate trade commands cancel any unfilled remainder. Partial execution can report a stop reason such as `warehouseFull`, `priceLimit` or `stockShort`. The engine checks the actual book, funds and capacity at execution. Client-side previews are informational.

Retrying a recent identical command returns its original receipt without another execution. Reusing the ID for another action returns `commandConflict`. An earlier command that cannot be matched to a retained receipt returns `staleCommand`. Send the latest item revision while dragging, and the latest offer revision for a displayed barter. Changed state can give `STALE_ITEM` or `staleOffer`.

## Inventory and contacts

The catalog gives each commodity an English name, reference price, dimensions and tier. Player storage has three zones. The warehouse starts at 10 × 10 and expands to 10 × 15 at 65,000 cash and 10 × 20 at 100,000 cash, including locked cash. The 4 × 4 backpack is for staging. The third zone holds listed stock off-grid. All three consume the same quota. Moving stock to staging or listing it frees physical grid positions. Its quota is released when it leaves the owner's inventory. AI and NPC capacity uses item count, including listed stock.

`player.warehouse.items` contains each `instanceId`, commodity, zone, current dimensions, rotation and revision. Physical zones have zero-based `x/y`. Listed items have null coordinates. Player orders carry the corresponding `instanceIds`. Use the separate grid, backpack and listed usage counters alongside `totalQuotaUsed`. Draw the warehouse and backpack using their declared dimensions. Only warehouse items can be used in player trades and recipes. New stock also lands there. An attempted cancellation that does not fit returns `NO_PLACEMENT` and the order stays live. Player sell listings have a limit of eight open orders, up to ten units per order.

Supply drops occur every 24 ticks. Each actor gets a seeded draw from all seven commodities using its selected strategy's weights and variable item count. A draw that fails the storage check is skipped in full. The challenge's terminal tick closes the run before regular scheduling.

| Contact | First refresh | Repeat interval | Per-actor uses |
| --- | ---: | ---: | ---: |
| `barter_ap_ammo` | 36 | 48 | 3 |
| `barter_ballistic_vest` | 48 | 48 | 2 |
| `barter_secret_dossier` | 60 | 72 | 2 |
| `special_offer` | 72 | 72 | 1 |

Contact snapshots include current inputs, the output commodity, the cash fee, a revision, the next processing tick, and remaining uses by actor. The fee is a transfer to the public recovery account. It keeps the effective cost of compressed goods close to their reference sale value. The barter validates locked stock, materials, cash, quota and placement before completing.

## Markets and ranking

Books settle at the maker's price with price-time priority. Fees round up per unit, and both sides use the tax rate applicable when their order was created. Every trade uses integer amounts, as do production, consumption, stock movement and public transfers.

Snapshots expose top-of-book depth and participant high, low and last traded price for the seven commodities. The last price starts at the reference price. Recovery transactions have their own volume and last price. The budgeted recovery buyer is funded by its public cash reserve, barter fees and recycled trade tax. `RUSH_BUYOUT` temporarily assigns part of that reserve to a higher bid. Recovery purchases consume the acquired items and the system account does not appear in the standings.

A leaderboard row reports rank, total value and `instantLiquidationValue`. The immediate value uses available bids after tax, ignoring that actor's own bids. The full value includes cash, locked cash and any stock that can be sold immediately. Leftover warehouse, staging or listed stock uses a conservative reference-price discount bounded by the standard recovery price. The snapshot exposes the top ten, the player and AI rows, the player's neighbors and the participant count. Each participant is valued separately against the same market. The engine ends temporary rush demand before settling final standings.

## Events and rendering

Call `readEvents(runId, afterSeq)` using the last seen sequence. Process events in increasing `seq` order. Sequences are unique within a run. An event produced by a player or AI command carries its `causeId`. The command's trailing `COMMAND` event identifies the actor. The event window retains 2,048 entries. When given a stale run or an expired cursor the engine returns `resync`. Load a current snapshot and use its `lastEventSeq` before reading again.

`TRADE` carries commodity, quantity, price, previous price, buyer, seller, maker and taker order IDs, paid tax on both sides and a `system` flag. A market taker has a null order ID. Natural and system trades can be rendered separately or together. Trade and calendar effects are stamped with the simulation tick, including for multi-tick batches.

Calendar and inventory notifications include `SUPPLY_DROP`, `SUPPLY_DROP_SKIPPED`, `CONTACT_REFRESH`, `BARTER_COMPLETED`, `WAREHOUSE_EXPANDED`, `EVENT_STARTED`, `EVENT_ENDED` and `CHALLENGE_ENDED`. Skipped drops carry `WAREHOUSE_FULL`. Use the snapshot for the placement resulting from a command. The optional event types `SUPPLY_SURGE`, `SHORTAGE`, `RUSH_BUYOUT`, and `TEMP_TAX` change supply composition, recovery demand or new-order tax. They never directly set a transaction price.

## Replay

`exportReplay()` includes schema, engine and rules versions, normalized session options, manual intervention metadata, a series of segments, the final checkpoint and any challenge result. Each segment has an index, start and end checkpoints and a sequence of accepted inputs. Inputs record the actor, command ID and original admission tick. NPCs, drops, fees and recipes are re-derived from the seed and runtime rules. Optional AI decisions are recorded as commands and require no provider when replayed.

A checkpoint contains a deterministic digest of session and world state. This detects replay divergence or accidental damage. It is not a signature and does not make offline scores tamper-proof. Replays validate version, chronology, segment continuity and both checkpoint digests.

Completed challenges retain their full replay and accept at most 10,000 commands. In sandbox, call `takeReplaySegments()` periodically to drain sealed segments into host storage. Segments are indexed and chained by checkpoint. Each segment seals after 250 ticks or 1,000 commands. An export after a drain contains the undrained segments and the current tail. Prepend the saved segments before importing the full export.

To continue from archived history, recreate the run from its options, apply its segments in order with `applyReplaySegment(run, segment)`, then continue processing commands on that same session. Incremental replay expects a validated in-memory run at the segment's starting checkpoint. Discard that session if segment application fails. Validation may find a digest mismatch after advancement. A digest checks integrity. State is rebuilt from recorded inputs. `replayJSON()` accepts up to four million UTF-16 code units. Use segmented replay for longer sandbox archives.

## Localization

The engine and protocol use English identifiers. The optional presentation entry point exports zero-dependency English and Chinese dictionaries covering catalog entries, strategies, contacts, events, receipts and CLI output. Clients can reuse those messages and maintain their own formatting and layout.
