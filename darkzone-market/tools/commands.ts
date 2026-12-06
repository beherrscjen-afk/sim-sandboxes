import type { ActionV1, SnapshotV1 } from '../src/index.js'
import { commodityIds } from '../src/game/catalog.js'
import { barterIds, eventIds, supplyStrategies } from '../src/game/rules.js'
import { dictionaries, isLanguage, type Language } from '../src/presentation/index.js'

const help = {
  help: ['help', '帮助'],
  status: ['status', '状态'],
  market: ['market', '盘口'],
  warehouse: ['warehouse', '仓库'],
  orders: ['orders', '挂单'],
  contacts: ['contacts', '联络人'],
  rank: ['rank', '排行'],
  events: ['events', '事件'],
  organize: ['organize', '整理'],
  buy: ['buy <item> <qty> [max price]', '买入 <物资> <件数> [最高价]'],
  sell: ['sell <item> <qty> [min price]', '直卖 <物资> <件数> [最低价]'],
  list: ['list <item> <qty> <price> [item IDs...]', '上架 <物资> <件数> <价格> [物品编号…]'],
  cancel: ['cancel <listing ID>', '撤单 <单号>'],
  move: ['move <item ID> <warehouse|backpack> <x> <y> [0|1 rotated]', '移动 <物品编号> <主仓库|临时背包> <横坐标> <纵坐标> [0|1旋转]'],
  rotate: ['rotate <item ID>', '旋转 <物品编号>'],
  barter: ['barter <contact>', '兑换 <联络人>'],
  strategy: ['strategy <strategy>', '策略 <领货策略>'],
  event: ['event <event> [item]', '天灾 <类型> [物资]'],
  tax: ['tax <basis points>', '调税 <基点，100 即 1%>'],
  refresh: ['refresh <contact> (sandbox only)', '强刷 <联络人>（仅沙盒）'],
  pause: ['pause', '暂停'],
  resume: ['resume', '继续'],
  step: ['step', '单步'],
  advance: ['advance <ticks>', '快进 <回合数>'],
  speed: ['speed <0.5|1|1.5|2|5>', '倍速 <0.5|1|1.5|2|5>'],
  rest: ['rest <on|off>', '休战 <开启|关闭>'],
  lang: ['lang <en|zh>', '语言 <en|zh>'],
  replay: ['replay <new file path>', '导出 <新文件路径>'],
  quit: ['quit', '退出'],
} as const

type Verb = keyof typeof help
const readVerbs = ['help', 'status', 'market', 'warehouse', 'orders', 'contacts', 'rank', 'events'] as const
type ReadVerb = typeof readVerbs[number]
type Instruction = { kind: 'view'; view: ReadVerb } | { kind: 'engine'; action: ActionV1 } |
  { kind: 'language'; lang: Language } | { kind: 'advance'; steps: number } |
  { kind: 'replay'; path: string } | { kind: 'unknown' | 'invalid' | 'quit' }

const integer = (s: string | undefined, min: number, max = Number.MAX_SAFE_INTEGER): number | undefined => {
  if (!s || !/^\d+$/.test(s)) return undefined
  const n = Number(s)
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : undefined
}
const canonical = <K extends string>(values: readonly K[], labels: Readonly<Record<K, string>>, input: string | undefined) =>
  values.find(value => value === input || labels[value] === input)
const item = (input: string | undefined) =>
  canonical(commodityIds, dictionaries.zh.goods, input) ?? canonical(commodityIds, dictionaries.en.goods, input)

const verbs = Object.entries(help) as [Verb, readonly [string, string]][]
const lookupVerb = (text: string) => verbs.find(([, names]) => names.some(name => name.split(' ')[0] === text))?.[0]
const publicAction = (action: ActionV1): Instruction => ({ kind: 'engine', action })
const invalid: Instruction = { kind: 'invalid' }

export function helpText(lang: Language) {
  const { labels: t, goods } = dictionaries[lang]
  const templates = verbs.map(([, aliases]) => aliases[lang === 'en' ? 0 : 1])
  return [
    t.help,
    ...templates,
    `${t.name} · ${Object.values(goods).join(' / ')}`,
    `${t.strategy} · ${supplyStrategies.map(id => t[id]).join(' / ')}`,
    `${t.contacts} · ${barterIds.map(id => t[id]).join(' / ')}`,
    `${t.events} · ${eventIds.map(id => t[id]).join(' / ')}`,
  ].join('\n')
}

function tokenize(line: string): string[] | null {
  if (line.length > 8192) return null
  const values: string[] = []
  // Double quotes allow localized multiword names or file paths with spaces.
  const token = /\s*(?:"([^"]*)"|([^"\s]+))/gy
  const text = line.trim()
  let i = 0
  while (i < text.length) {
    const next = token.exec(text)
    if (!next || (token.lastIndex < text.length && !/\s/.test(text[token.lastIndex]))) return null
    values.push(next[1] ?? next[2])
    i = token.lastIndex
  }
  return values
}

export function parseInstruction(line: string, snapshot: SnapshotV1): Instruction {
  const tokens = tokenize(line)
  if (!tokens) return invalid
  const [name, ...args] = tokens
  const [a, b, c, d, e] = args
  const verb = lookupVerb(name)
  if (!verb) return { kind: 'unknown' }
  const view = readVerbs.find(value => value === verb)
  if (view) return args.length === 0 ? { kind: 'view', view } : invalid

  switch (verb) {
    case 'quit':
      return args.length === 0 ? { kind: 'quit' } : invalid
    case 'lang':
      return args.length === 1 && isLanguage(a) ? { kind: 'language', lang: a } : invalid
    case 'replay':
      return args.length === 1 && a ? { kind: 'replay', path: a } : invalid
    case 'advance': {
      const steps = integer(a, 1, 1000)
      return args.length === 1 && steps !== undefined ? { kind: 'advance', steps } : invalid
    }
    case 'buy':
    case 'sell': {
      const assetId = item(a)
      const qty = integer(b, 1)
      const priceLimit = integer(c, 1)
      if (!assetId || qty === undefined || args.length < 2 || args.length > 3 ||
          (c !== undefined && priceLimit === undefined)) return invalid
      return publicAction({ type: verb === 'buy' ? 'BUY_NOW' : 'SELL_NOW', payload: {
        assetId, qty, ...(priceLimit === undefined ? {} : { priceLimit }),
      } })
    }
    case 'list': {
      const assetId = item(a)
      const qty = integer(b, 1)
      const price = integer(c, 1)
      const ids = args.slice(3).map(id => integer(id, 1))
      if (!assetId || qty === undefined || price === undefined || ids.some(id => id === undefined) ||
          (ids.length !== 0 && ids.length !== qty)) return invalid
      return publicAction({ type: 'LIST_ITEMS', payload: { assetId, qty, price, ...(ids.length ? { instanceIds: ids as number[] } : {}) } })
    }
    case 'cancel': {
      const id = integer(a, 1)
      if (args.length !== 1 || id === undefined) return invalid
      const order = snapshot.player.orders.find(order => order.id === id)
      // Order IDs are globally unique; a missing listing falls through to engine validation.
      return publicAction({ type: 'CANCEL_LISTING', payload: { assetId: order?.assetId ?? commodityIds[0], orderId: id } })
    }
    case 'move': {
      const instanceId = integer(a, 1)
      const zone = canonical(['warehouse', 'backpack'], dictionaries.zh.labels, b) ??
        canonical(['warehouse', 'backpack'], dictionaries.en.labels, b)
      const x = integer(c, 0)
      const y = integer(d, 0)
      if (args.length < 4 || args.length > 5 || instanceId === undefined || !zone ||
          x === undefined || y === undefined || (e !== undefined && e !== '0' && e !== '1')) return invalid
      const revision = snapshot.player.warehouse.items.find(item => item.instanceId === instanceId)?.revision
      return publicAction({ type: 'MOVE_ITEM', payload: { instanceId, zone, x, y,
        ...(e === undefined ? {} : { rotated: e === '1' }),
        ...(revision === undefined ? {} : { expectedRevision: revision }),
      } })
    }
    case 'rotate': {
      const instanceId = integer(a, 1)
      if (args.length !== 1 || instanceId === undefined) return invalid
      const revision = snapshot.player.warehouse.items.find(item => item.instanceId === instanceId)?.revision
      return publicAction({ type: 'ROTATE_ITEM', payload: { instanceId, ...(revision === undefined ? {} : { expectedRevision: revision }) } })
    }
    case 'barter':
    case 'refresh': {
      const offerId = canonical(barterIds, dictionaries.zh.labels, a) ?? canonical(barterIds, dictionaries.en.labels, a)
      if (args.length !== 1 || !offerId) return invalid
      if (verb === 'refresh') return publicAction({ type: 'REFRESH_CONTACT', payload: { offerId } })
      const revision = snapshot.contacts.find(offer => offer.id === offerId)?.revision
      return publicAction({ type: 'BARTER', payload: { offerId, ...(revision === undefined ? {} : { offerRevision: revision }) } })
    }
    case 'strategy': {
      const strategy = canonical(supplyStrategies, dictionaries.zh.labels, a) ?? canonical(supplyStrategies, dictionaries.en.labels, a)
      return args.length === 1 && strategy ? publicAction({ type: 'SET_SUPPLY_STRATEGY', payload: { strategy } }) : invalid
    }
    case 'event': {
      const event = canonical(eventIds, dictionaries.zh.labels, a) ?? canonical(eventIds, dictionaries.en.labels, a)
      const assetId = item(b)
      return args.length <= 2 && event && (b === undefined || assetId)
        ? publicAction({ type: 'TRIGGER_EVENT', payload: { event, ...(assetId ? { assetId } : {}) } })
        : invalid
    }
    case 'tax': {
      const bps = integer(a, 0)
      return args.length === 1 && bps !== undefined ? publicAction({ type: 'SET_TAX', payload: { bps } }) : invalid
    }
    case 'speed': {
      const speed = /^(?:0\.5|1|1\.5|2|5)$/.test(a ?? '') ? Number(a) : null
      return args.length === 1 && (speed === 0.5 || speed === 1 || speed === 1.5 || speed === 2 || speed === 5)
        ? publicAction({ type: 'SET_SPEED', payload: { speed } }) : invalid
    }
    case 'rest':
      return args.length === 1 && ['on', 'off', '开启', '关闭'].includes(a)
        ? publicAction({ type: 'SET_REST', payload: { resting: a === 'on' || a === '开启' } }) : invalid
    case 'pause':
    case 'resume':
    case 'step':
    case 'organize': {
      const commands = { pause: 'PAUSE', resume: 'RESUME', step: 'STEP', organize: 'AUTO_ORGANIZE_WAREHOUSE' } as const
      return args.length === 0 ? publicAction({ type: commands[verb], payload: {} }) : invalid
    }
    default:
      return invalid
  }
}
