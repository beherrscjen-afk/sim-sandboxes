import type {
  SnapshotV1,
  barterIds,
  eventIds,
  supplyStrategies,
} from 'darkzone-market'

export type BarterId = (typeof barterIds)[number]
export type EventId = (typeof eventIds)[number]
export type SupplyStrategy = (typeof supplyStrategies)[number]
export type Speed = SnapshotV1['speed']
export type MarketView = SnapshotV1['markets'][keyof SnapshotV1['markets']]
export type WarehouseItemView = SnapshotV1['player']['warehouse']['items'][number]
export type GridItemView = Extract<WarehouseItemView, { zone: 'warehouse' | 'backpack' }>
