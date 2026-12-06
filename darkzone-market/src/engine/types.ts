export type Asset = number
export type Side = 'buy' | 'sell'
export type Ticket = { asset: Asset; side: Side; kind: 'market' | 'limit'; price?: number; qty: number }
export type OrderReason = 'invalidQty' | 'invalidTicket' | 'unknownOwner' | 'invalidTimeTax' | 'invalidPrice' | 'selfTrade' |
  'filled' | 'partialRest' | 'rested' | 'emptyBook' | 'cancelled' | 'noOrder' | 'orderCap' | 'idCap' | 'cashShort' |
  'stockShort' | 'volumeCap' | 'priceLimit' | 'warehouseFull'
export type Receipt = { ok: boolean; filled: number; remaining: number; reason: OrderReason; id?: number; cancelledRemainder?: boolean }
export type Trade = { tick: number; side: Side; price: number; qty: number; previousPrice: number;
  makerOrderId: number; takerOrderId: number | null; buyer: string; seller: string; buyTax: number; sellTax: number }
export type Level = { price: number; qty: number }
export type Speed = 0.5 | 1 | 1.5 | 2 | 5
