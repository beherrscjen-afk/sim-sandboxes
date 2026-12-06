import { MarketSession, grokIntegration, mockPolicy, mockDecisionInterval, supplyStrategies } from '/dist/index.js'
import { language } from '/strings.js'

const $ = id => document.getElementById(id)
const documentText = document.querySelectorAll('[data-text]')
const events = ['CAPITAL_LEVY','ATTRITION_SURGE','STATE_DUMP','TEMP_TAX','SHORTAGE']
const targeted = new Set(['STATE_DUMP','SHORTAGE'])
const glyph = ['＋','⚙','▤','▥','◈','◉','▧']
const ns = 'http://www.w3.org/2000/svg'
let lang = 'zh', lookup = language(lang), nf = new Intl.NumberFormat('zh-CN')
let session, view, commandId, selectedAsset, selectedItem, timer, renderFault = false
let cursor, recent, histories, readyPreview, confirmAction, latestReceipt, standbyMessage
let aiCommandId, lastMockTick
const tr = key => lookup.text(key)
const good = key => lookup.good(key)
const format = value => Number.isFinite(value) ? nf.format(value) : '—'
const label = (key, value) => tr(key) + ' ' + value
const ticks = n => format(n) + ' ' + (lang === 'zh' ? '回合' : n === 1 ? 'tick' : 'ticks')
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max
const byId = id => view.player.warehouse.items.find(item => item.instanceId === id)
const currentMarket = () => view.markets[selectedAsset]

function element(tag, content, className) {
  const node = document.createElement(tag)
  if (content !== undefined) node.textContent = content
  if (className) node.className = className
  return node
}
function button(content, handler) {
  const node = element('button', content)
  node.type = 'button'
  node.addEventListener('click', handler)
  return node
}
function stat(key, value) {
  const node = element('span', tr(key) + ' ')
  node.append(element('strong', value))
  return node
}
function option(value, title) {
  const node = element('option', title)
  node.value = value
  return node
}
function replaceDynamic(container, nodes) {
  const active = document.activeElement
  const key = container.contains(active) ? active.dataset.focusKey : undefined
  container.replaceChildren(...nodes)
  if (key) [...container.querySelectorAll('[data-focus-key]')].find(node => node.dataset.focusKey === key)?.focus({ preventScroll: true })
}

function marketProfile() {
  const symbol = document.createElementNS(ns, 'svg')
  symbol.setAttribute('class', 'sparkline')
  symbol.setAttribute('viewBox', '0 0 112 25')
  symbol.setAttribute('role', 'img')
  symbol.setAttribute('aria-label', tr('last'))
  const values = histories.get(selectedAsset)
  if (values.length < 2) {
    const points = document.createElementNS(ns, 'polyline')
    points.setAttribute('points', '1,13 111,13')
    symbol.append(points)
    return symbol
  }
  const low = Math.min(...values)
  const high = Math.max(...values)
  const points = document.createElementNS(ns, 'polyline')
  points.setAttribute('points', values.map((v, i) =>
    (i * 110 / (values.length - 1) + 1).toFixed(2) + ',' + (23 - ((v - low) * 20 / Math.max(1, high - low))).toFixed(2)).join(' '))
  symbol.append(points)
  return symbol
}

function updateFromEngine() {
  view = session.snapshot()
  if (!histories) return
  const page = session.readEvents(view.runId, cursor)
  cursor = page.lastEventSeq
  if (page.status === 'resync') {
    recent.push({ type:'resync', tick:view.tick, payload:{} })
    return
  }
  for (const event of page.events) {
    const p = event.payload
    if (event.type === 'TRADE' && !p.system && p.source !== 'preparation') {
      const chart = histories.get(p.assetId)
      chart.push(p.price)
      if (chart.length > 40) chart.shift()
    }
    if (p.id && p.id !== 'player' && !event.type.startsWith('PUBLIC') && event.type !== 'REFERENCE_PRICE_UPDATED') continue
    if (p.owner && p.owner !== 'player') continue
    if (p.actor && p.actor !== 'player') continue
    if (event.type === 'TRADE' && p.buyer !== 'player' && p.seller !== 'player') continue
    if (event.type !== 'COMMAND') recent.push(event)
  }
  recent = recent.slice(-24)
}

function describeReceipt(receipt) {
  let base = lookup.reason(receipt.reason)
  if (receipt.order) base += ' · ' + label('fill', format(receipt.order.filled)) + ' / ' + label('left', format(receipt.order.remaining))
  if (receipt.listingFee) base += ' · ' + label('feePreview', format(receipt.listingFee))
  return base
}

function renderReceipt() {
  if (standbyMessage) {
    $('receipt').textContent = tr(standbyMessage)
    $('receipt').dataset.ok = String(!['referenceChanged','failure','noStock','badInput'].includes(standbyMessage))
  } else if (latestReceipt) {
    $('receipt').textContent = describeReceipt(latestReceipt)
    $('receipt').dataset.ok = String(latestReceipt.ok)
  } else {
    $('receipt').textContent = tr('placeholder')
    $('receipt').dataset.ok = 'true'
  }
}

function guard(callback) {
  return (...args) => {
    if (renderFault) return
    try { callback(...args) }
    catch (error) {
      console.error(error)
      renderFault = true
      clearTimeout(timer)
      standbyMessage = 'failure'
      renderReceipt()
    }
  }
}

function execute(type, payload = {}) {
  if (renderFault) return
  latestReceipt = session.dispatch({ schemaVersion:1, runId:view.runId, commandId:++commandId, type, payload })
  if (type === 'STEP' && latestReceipt.ok) runMockTurn()
  standbyMessage = null
  updateFromEngine()
  render()
  if (['SET_SPEED','PAUSE','RESUME'].includes(type)) schedule()
  return latestReceipt
}

function runMockTurn() {
  const state = session.snapshot()
  if (!state.ai || state.ended || state.tick === 0 || state.tick % mockDecisionInterval || lastMockTick === state.tick) return
  lastMockTick = state.tick
  const decision = mockPolicy(state)
  if (decision) session.dispatchAI({ schemaVersion:1, runId:state.runId, commandId:++aiCommandId, ...decision })
}

const safeExecute = guard(execute)
function action(type, payload = {}) { return safeExecute(type, payload) }

function schedule() {
  clearTimeout(timer)
  if (view.running && !view.ended) {
    timer = setTimeout(guard(() => {
      session.advance(1)
      runMockTurn()
      updateFromEngine()
      render()
      schedule()
    }), Math.round(view.defaultTickIntervalMs / view.speed))
  }
}

function marketFields(id) {
  const market = view.markets[id]
  const catalog = view.catalog.find(item => item.id === id)
  const official = market.officialPrice ?? catalog.referencePrice
  const min = market.minListingPrice ?? Math.ceil(official * .4)
  const max = market.maxListingPrice ?? Math.floor(official * 5)
  return { market, official, min, max }
}

function useAsk() {
  const price = currentMarket().asks[0]?.price
  if (!price) { standbyMessage = 'noStock'; renderReceipt(); return }
  $('price').value = String(price)
  renderFees(true)
}

function chooseAsset(id, expand = false) {
  selectedAsset = id
  if (expand) $('depth-panel').open = true
  $('price').value = String(currentMarket().asks[0]?.price ?? marketFields(id).official)
  render(true)
}

function renderMarkets() {
  replaceDynamic($('market-rows'), view.catalog.map(item => {
    const { market, official, min, max } = marketFields(item.id)
    const row = element('tr', undefined, item.id === selectedAsset ? 'selected' : undefined)
    const choice = button(good(item.id), guard(() => chooseAsset(item.id, true)))
    choice.dataset.focusKey = 'market-' + item.id
    choice.setAttribute('aria-pressed', String(item.id === selectedAsset))
    const title = element('td')
    title.append(choice)
    const last = element('td', format(market.price), market.price >= official ? 'bullish' : 'bearish')
    row.append(title, element('td', format(official)), element('td', format(market.asks[0]?.price)),
      element('td', format(market.bids[0]?.price)), element('td', format(min) + '–' + format(max), 'band'), last)
    return row
  }))
  const { market } = marketFields(selectedAsset)
  $('market-detail').replaceChildren(
    element('strong', good(selectedAsset)),
    stat('sellable', format(view.player.sellable?.[selectedAsset] ?? view.player.stock[selectedAsset])),
    stat('naturalVolume', format(market.naturalVolume)),
    marketProfile(),
  )
  $('depth-heading').textContent = good(selectedAsset) + ' · ' + tr('depthBands')
  if ($('depth-panel').open) renderDepth(market)
}

function renderDepth(market) {
  const headings = ['depthPrice','depthTotal','depthBid','depthAsk','depthOwn','official']
  const header = element('tr')
  for (const name of headings) {
    const cell = element('th', tr(name))
    cell.scope = 'col'
    header.append(cell)
  }
  $('depth-header').replaceChildren(header)
  $('depth-rows').replaceChildren(...market.depthBands.map(band => {
    const row = element('tr', undefined, band.containsOfficialPrice ? 'reference-band' : undefined)
    const values = [format(band.fromPrice) + '–' + format(band.toPrice), format(band.totalQty),
      format(band.bidQty), format(band.askQty), format(band.playerQty),
      band.containsOfficialPrice ? format(market.officialPrice) : '—']
    row.append(...values.map(value => element('td', value)))
    return row
  }))
}

function tradeInput() {
  const qty = $('qty').valueAsNumber
  const price = $('price').valueAsNumber
  return { qty, price }
}
function renderFees(acceptNewQuote = false) {
  const { qty, price } = tradeInput()
  const field = $('fees')
  if (!integer(qty,1,10) || !integer(price,1,Number.MAX_SAFE_INTEGER)) {
    field.textContent = tr('badListing')
    readyPreview = null
    $('list').disabled = true
    return
  }
  const preview = session.previewListing?.(selectedAsset,qty,price)
  if (!preview) {
    field.textContent = tr('badListing')
    readyPreview = null
    $('list').disabled = true
    return
  }
  const stale = !acceptNewQuote && readyPreview && (readyPreview.marketRevision !== preview.referenceRevision ||
    readyPreview.fee !== preview.fee || readyPreview.tax !== preview.tax)
  if (!stale || acceptNewQuote) readyPreview = {
    fee:preview.fee, tax:preview.tax, net:preview.net, marketRevision:preview.referenceRevision, assetId:selectedAsset, qty, price,
  }
  field.replaceChildren(
    stat('feePreview', format(preview.fee)), document.createTextNode(' · '),
    stat('taxPreview', format(preview.tax)), document.createTextNode(' · '),
    stat('netPreview', format(preview.net)), element('div', tr(stale ? 'referenceChanged' : preview.withinLimits ? 'feeHint' : 'outsideBand')),
  )
  $('list').disabled = view.ended || !preview.withinLimits
}

function postListing() {
  const { qty,price } = tradeInput()
  const quote = session.previewListing?.(selectedAsset,qty,price)
  if (!quote || !readyPreview) return
  const prior = readyPreview
  if (prior.marketRevision !== quote.referenceRevision || prior.fee !== quote.fee || prior.tax !== quote.tax) {
    standBy('referenceChanged')
    renderFees(true)
    return
  }
  const itm = byId(selectedItem)
  const instanceIds = itm?.assetId === selectedAsset && itm.zone === 'warehouse' && qty === 1 ? [itm.instanceId] : undefined
  action('LIST_ITEMS', {assetId:selectedAsset, qty, price, instanceIds, maxFee:prior.fee, minNet:prior.net, referenceRevision:prior.marketRevision})
}

function gridRender(zone, grid, model, items) {
  grid.style.setProperty('--rows', model.height)
  grid.style.setProperty('--cols', model.width)
  grid.setAttribute('aria-label', tr(zone === 'warehouse' ? 'mainGrid' : 'backpack'))
  const nodes = items.filter(item => item.zone === zone).map(item => {
    const count = Math.max(0, (item.sellableAtTick ?? 0) - view.tick)
    const title = good(item.assetId) + ' #' + item.instanceId + (count > 0 ? ' · ' + tr('marker') + ' ' + ticks(count) : '')
    const node = element('button', undefined, 'inventory-item')
    node.type = 'button'
    node.dataset.item = String(item.instanceId)
    node.dataset.focusKey = 'item-' + item.instanceId
    node.dataset.marked = String(count > 0)
    node.dataset.tier = String(view.catalog.find(good => good.id === item.assetId).tier)
    node.setAttribute('aria-label', title)
    node.setAttribute('aria-pressed', String(item.instanceId === selectedItem))
    node.title = title
    node.draggable = true
    node.style.setProperty('--x', item.x)
    node.style.setProperty('--y', item.y)
    node.style.setProperty('--w', item.width)
    node.style.setProperty('--h', item.height)
    node.append(element('span', glyph[view.catalog.findIndex(good => good.id === item.assetId)]))
    if (count > 0) node.append(element('span', (lang === 'zh' ? '标 ' : '') + count, 'stock-lock'))
    return node
  })
  replaceDynamic(grid, nodes)
}

function renderWarehouse() {
  const w = view.player.warehouse
  gridRender('warehouse',$('warehouse-grid'),w.warehouse,w.items)
  gridRender('backpack',$('backpack-grid'),w.backpack,w.items)
  const it = byId(selectedItem)
  $('capacity').textContent = tr('capacity') + ' ' + format(w.totalQuotaUsed) + ' / ' + format(w.capacity)
  $('capacity-details').textContent = [
    label('warehouse',format(w.warehouseGridUsedSlots)),
    label('backpack',format(w.backpackUsedSlots)), label('listed',format(w.listedUsedSlots)),
    label('expansion', w.nextExpansionCash == null ? '—' : format(w.nextExpansionCash)),
  ].join(' · ')
  $('selection').textContent = it && it.zone !== 'listed' ?
    label('currentItem', good(it.assetId) + ' #' + it.instanceId) + ' · ' +
      (it.width === it.height ? '' : it.width + '×' + it.height + ' · ') +
      ((it.sellableAtTick ?? 0) > view.tick ? label('markerRemaining',ticks(it.sellableAtTick - view.tick)) : tr('sellable'))
    : tr('locationHint')
  $('rotate').disabled = view.ended || !it || it.zone === 'listed' || it.width === it.height
  $('organize').disabled = view.ended
  $('deselect').disabled = !it
}

let dragging = false
function itemMove(item, zone, node, x, y) {
  if (!item || item.zone === 'listed') return
  const model = view.player.warehouse[zone]
  const box = node.getBoundingClientRect()
  const col = Math.min(model.width - 1, Math.floor((x - box.left) * model.width / box.width))
  const row = Math.min(model.height - 1, Math.floor((y - box.top) * model.height / box.height))
  if (!integer(col,0,model.width-1) || !integer(row,0,model.height-1)) return
  action('MOVE_ITEM',{instanceId:item.instanceId, zone, x:col, y:row, expectedRevision:item.revision})
}

function selectItem(id) {
  selectedItem = selectedItem === id ? null : id
  const it = byId(selectedItem)
  if (it && it.assetId !== selectedAsset) chooseAsset(it.assetId)
  else renderWarehouse()
}

for (const grid of [$('warehouse-grid'), $('backpack-grid')]) {
  const zone = grid.dataset.zone
  grid.addEventListener('click', guard(event => {
    const hit = event.target.closest('[data-item]')
    if (hit) selectItem(Number(hit.dataset.item))
    else itemMove(byId(selectedItem),zone,grid,event.clientX,event.clientY)
  }))
  grid.addEventListener('dragstart', event => {
    const hit = event.target.closest('[data-item]')
    if (!hit || !event.dataTransfer) return
    const it = byId(Number(hit.dataset.item))
    if (!it || view.ended) return
    dragging = true
    event.dataTransfer.setData('text/plain', String(it.instanceId))
    event.dataTransfer.effectAllowed = 'move'
  })
  grid.addEventListener('dragover', event => {
    if (dragging) { event.preventDefault(); event.dataTransfer.dropEffect = 'move' }
  })
  grid.addEventListener('drop', guard(event => {
    if (!dragging || !event.dataTransfer) return
    event.preventDefault()
    dragging = false
    const id = Number(event.dataTransfer.getData('text/plain'))
    selectedItem = id
    itemMove(byId(id),zone,grid,event.clientX,event.clientY)
  }))
  grid.addEventListener('dragend', () => { dragging = false; renderWarehouse() })
  grid.addEventListener('keydown', guard(event => {
    const hit = event.target.closest('[data-item]')
    const delta = { ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0] }[event.key]
    if (!hit || !delta) return
    event.preventDefault()
    const it = byId(Number(hit.dataset.item))
    const x = it.x + delta[0], y = it.y + delta[1]
    if (x < 0 || y < 0) return
    action('MOVE_ITEM',{instanceId:it.instanceId,zone,x,y,expectedRevision:it.revision})
  }))
}

function renderSupplies() {
  const p = view.player
  $('supply-timer').textContent = label('nextSupply',ticks(Math.max(0,p.nextSupplyTick-view.tick)))
  $('strategy').value = p.pendingStrategy ?? p.strategy
  $('rest').textContent = tr(p.nextResting ? 'fight' : 'rest')
  $('rest').setAttribute('aria-pressed',String(!!p.nextResting))
  $('rest').disabled = view.ended
  const values = [
    stat('restCurrent',tr(p.resting ? 'resting' : 'active')),
  ]
  if (typeof p.lockedResting === 'boolean') {
    values.push(stat('restLocked',tr(p.lockedResting ? 'resting' : 'active')), stat('restQueued',tr(p.nextResting ? 'resting' : 'active')))
  } else {
    values.push(stat('restNext',tr(p.nextResting ? 'resting' : 'active')))
    if (Number.isSafeInteger(p.restLockTick)) values.push(stat('lockAt',format(p.restLockTick)))
  }
  if (p.pendingStrategy) values.push(stat('pending',tr(p.pendingStrategy)))
  values.push(element('span',tr('restHint')))
  $('supply-info').replaceChildren(...values)
}

function renderOrders() {
  replaceDynamic($('orders'), view.player.orders.length ? view.player.orders.map(order => {
    const row = element('div',undefined,'record')
    const cancel = button(tr('cancelListing'),guard(() => action('CANCEL_LISTING',{assetId:order.assetId, orderId:order.id})))
    cancel.dataset.focusKey = 'order-' + order.id
    cancel.disabled = view.ended
    row.append(element('span',good(order.assetId) + ' × ' + order.qty + ' @ ' + format(order.price) + ' · ' + label('tax',(order.taxBps/100).toFixed(2)+'%')),cancel)
    return row
  }) : [element('span',tr('none'),'muted')])
}

function renderContacts() {
  replaceDynamic($('contacts'), view.contacts.map(c => {
    const row = element('article',undefined,'contact')
    const recipe = Object.entries(c.inputs).filter(([,n])=>n > 0).map(([id,n])=> good(id)+'×'+n).join(' + ')
    const buy = button(tr('exchange'),guard(() => action('BARTER',{offerId:c.id,offerRevision:c.revision})))
    buy.dataset.focusKey = 'contact-' + c.id
    buy.disabled = view.ended || !c.remaining.player
    row.append(element('h3',tr(c.id)),element('p',recipe+' → '+good(c.output)),
      element('p',[label('fee',format(c.cashFee)),label('uses',format(c.remaining.player)),label('refresh',ticks(c.remainingTicks))].join(' · ')),buy)
    return row
  }))
}

function renderEvents() {
  const e = view.economy
  $('public-balance').replaceChildren(
    stat('availablePublic',format(e.publicAvailable ?? e.publicCash)),
    stat('sealedPublic',format(e.publicSealed ?? 0)),
    stat('frozenPublic',format(e.publicFrozen ?? 0)),
  )
  $('public-stock').setAttribute('aria-label', tr('officialStock'))
  $('public-stock').replaceChildren(...view.catalog.map(item => {
    const s = element('span',good(item.id))
    s.append(element('strong',format(e.publicStock?.[item.id] ?? 0)))
    return s
  }))
  replaceDynamic($('event-buttons'), events.map(event => {
    const left = Math.max(0,(view.eventReadyAt?.[event] ?? 0)-view.tick)
    const active = view.activeEvents.some(e => e.event === event)
    const target = $('event-asset').value
    const noStock = event === 'STATE_DUMP' && !view.economy.publicStock?.[target]
    const b = button(tr(event) + (left > 0 ? ' · ' + ticks(left) : ''), guard(() => {
      confirmDialog(tr(event), tr(event+'_detail') + (targeted.has(event) ? ' ' + label('eventAsset',good(target)) : ''),
        () => action('TRIGGER_EVENT',targeted.has(event) ? {event,assetId:target} : {event}))
    }))
    b.dataset.focusKey = 'event-' + event
    b.title = noStock ? tr('eventUnavailable') : left ? label('cooldown',ticks(left)) : tr(event+'_detail')
    b.disabled = view.ended || active || left > 0 || noStock
    return b
  }))
  const active = view.activeEvents.map(a =>
    tr(a.event) + ' ' + (a.assetId ? good(a.assetId) + ' ' : '') + label('activeUntil',format(a.endsAt)))
  $('active-events').textContent = active.join(' · ') || tr('none')
}

function eventText(event) {
  const p = event.payload
  const goods = counts => Object.entries(counts ?? {}).filter(([,n])=>n).map(([id,n])=>good(id)+'×'+n).join(lang === 'zh' ? '、' : ', ')
  if (event.type === 'TRADE') return tr('TRADE') + ' · ' + good(p.assetId) + ' × ' + p.qty + ' @ ' + format(p.price)
  if (event.type.startsWith('EVENT_')) return tr(event.type) + ' · ' + tr(p.event) + (p.assetId ? ' · ' + good(p.assetId) : '')
  if (event.type === 'SUPPLY_DROP_SKIPPED') return tr(event.type) + ' · ' + lookup.reason(p.reason)
  if (event.type === 'SUPPLY_DROP') return tr(event.type) + ' · ' + goods(p.goods)
  if (event.type === 'PREPARATION') return tr(event.type) + ' · ' + goods(p.consumed) + ' · ' + label('prepSpend',format(p.spent))
  if (event.type === 'PUBLIC_REBATE') return tr(event.type) + ' · ' + format(p.amount)
  if (event.type === 'CONTACT_REFRESH') return tr(event.type) + ' · ' + tr(p.id)
  if (event.type === 'BARTER_COMPLETED') return tr(event.type) + ' · ' + tr(p.offerId)
  if (p.assetId) return tr(event.type) + ' · ' + good(p.assetId)
  return tr(event.type)
}
function renderLog() {
  $('log').replaceChildren(...(recent.length ? recent.slice().reverse().map(event => {
    const row = element('div')
    row.append(element('time',format(event.tick)),element('span',eventText(event)))
    return row
  }) : [element('span',tr('none'),'muted')]))
}
function render(acceptNewQuote = false) {
  const status = view.ended ? 'finished' : view.running ? 'running' : 'paused'
  const p = view.player
  $('status-data').replaceChildren(
    element('strong',tr(status)), stat('tick',format(view.tick)), stat('cash',format(p.cash)), stat('locked',format(p.locked)),
    stat('rank',view.leaderboard.player.rank + '/' + view.leaderboard.total),
    stat('wealth',format(view.leaderboard.player.totalValue)),
  )
  $('toggle').textContent = tr(view.running ? 'pause' : 'play')
  $('toggle').disabled = view.ended
  $('step').disabled = view.ended || view.running
  $('speed').value = String(view.speed)
  $('speed').disabled = view.ended
  $('strategy').disabled = view.ended
  $('buy').disabled = view.ended
  $('sell').disabled = view.ended
  renderMarkets()
  if (!dragging) renderWarehouse()
  renderOrders()
  renderSupplies()
  renderContacts()
  renderEvents()
  renderFees(acceptNewQuote)
  renderLog()
  renderReceipt()
}

function translate() {
  lookup = language(lang)
  nf = new Intl.NumberFormat(lang === 'zh' ? 'zh-CN' : 'en-US')
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  document.title = tr('title')
  for (const node of documentText) node.textContent = tr(node.dataset.text)
  $('language').textContent = lang === 'zh' ? 'EN' : '中文'
  $('language').setAttribute('aria-label',lang === 'zh' ? 'Switch to English' : '切换为中文')
  $('grok-heading').textContent = grokIntegration.labels[lang].heading
  $('grok-mode').textContent = grokIntegration.labels[lang].mock
  $('grok-config').textContent = grokIntegration.model + ' · ' + grokIntegration.baseURL + '/chat/completions · ' +
    [grokIntegration.keyEnv, grokIntegration.modelEnv, grokIntegration.baseURLEnv].join(' / ')
  $('grok-status').textContent = tr(view.ai ? 'grokMockActive' : 'grokMockOff')
  $('speed').setAttribute('aria-label',tr('speed'))
  $('statusbar').setAttribute('aria-label',tr('market'))
  const asset = $('event-asset').value || selectedAsset
  $('event-asset').replaceChildren(...view.catalog.map(k => option(k.id, good(k.id))))
  $('event-asset').value = asset
  $('strategy').replaceChildren(...supplyStrategies.map(id=>option(id,tr(id))))
  render()
}
function begin() {
  const seed = $('seed').valueAsNumber
  if (!integer(seed,0,4294967295)) { standBy('badInput'); return }
  clearTimeout(timer)
  session = new MarketSession({mode:$('mode').value,seed,ai:$('mock-ai').checked})
  renderFault = false
  view = session.snapshot()
  commandId = 0
  aiCommandId = 0
  lastMockTick = 0
  cursor = view.lastEventSeq
  selectedAsset = view.catalog[0].id
  selectedItem = null
  readyPreview = null
  latestReceipt = null
  standbyMessage = null
  recent = []
  histories = new Map(view.catalog.map(c=>[c.id,[view.markets[c.id].price]]))
  $('price').value = String(currentMarket().asks[0]?.price ?? marketFields(selectedAsset).official)
  $('qty').value = '1'
  translate()
}
function standBy(key) {
  standbyMessage = key
  renderReceipt()
}
function confirmDialog(title, detail, handler) {
  $('confirm-title').textContent = title
  $('confirm-detail').textContent = detail
  $('confirmation').returnValue = 'cancel'
  confirmAction = handler
  $('confirmation').showModal()
}
$('confirmation').addEventListener('close', () => {
  const handler = confirmAction
  confirmAction = null
  if ($('confirmation').returnValue === 'confirm') handler?.()
})
$('restart').addEventListener('click', () => confirmDialog(tr('newRun'),tr('newRunDetail'),begin))
$('depth-panel').addEventListener('toggle', guard(() => {
  if ($('depth-panel').open) renderDepth(currentMarket())
}))
$('language').addEventListener('click', guard(() => { lang = lang === 'zh' ? 'en' : 'zh'; translate() }))
$('toggle').addEventListener('click', () => action(view.running ? 'PAUSE' : 'RESUME'))
$('step').addEventListener('click', () => action('STEP'))
$('speed').addEventListener('change', () => action('SET_SPEED',{speed:Number($('speed').value)}))
$('qty').addEventListener('input', guard(() => renderFees(true)))
$('price').addEventListener('input', guard(() => renderFees(true)))
$('best-price').addEventListener('click', guard(useAsk))
$('list').addEventListener('click', guard(postListing))
$('buy').addEventListener('click',guard(() => {
  const {qty,price} = tradeInput()
  const best = currentMarket().asks[0]?.price
  if (!best) { standBy('noStock'); return }
  if (!integer(qty,1,10)) { standBy('badInput'); return }
  action('BUY_NOW',{assetId:selectedAsset,qty,priceLimit:integer(price,1,Number.MAX_SAFE_INTEGER) ? price : best})
}))
$('sell').addEventListener('click',guard(() => {
  const {qty} = tradeInput()
  if (!integer(qty,1,10)) { standBy('badInput'); return }
  action('SELL_NOW',{assetId:selectedAsset,qty})
}))
$('rest').addEventListener('click',()=>action('SET_REST',{resting:!view.player.nextResting}))
$('strategy').addEventListener('change',()=>action('SET_SUPPLY_STRATEGY',{strategy:$('strategy').value}))
$('event-asset').addEventListener('change',guard(renderEvents))
$('organize').addEventListener('click',()=>action('AUTO_ORGANIZE_WAREHOUSE'))
$('deselect').addEventListener('click',guard(() => { selectedItem=null; renderWarehouse() }))
$('rotate').addEventListener('click',guard(() => {
  const item = byId(selectedItem)
  if (item) action('ROTATE_ITEM',{instanceId:item.instanceId,expectedRevision:item.revision})
}))
$('audit').addEventListener('click',guard(() => { session.audit(); standBy('auditOK') }))
$('download').addEventListener('click', guard(() => {
  const blob = new Blob([JSON.stringify(session.exportReplay(),null,2)+'\n'],{type:'application/json'})
  const href = URL.createObjectURL(blob)
  const link = element('a')
  link.href = href
  link.download = 'darkzone-' + view.seed + '-' + view.tick + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(href),1000)
  standBy('replaySaved')
}))
begin()
