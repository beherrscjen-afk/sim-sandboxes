import { ArrowRight, CheckCircle2, RefreshCw } from 'lucide-react'
import type { ActionV1, CommodityId, SnapshotV1 } from 'darkzone-market'
import { getContactLabel, getGoodName, uiCopy, type Language } from '../i18n/copy'
import { CommodityIcon } from './CommodityIcon'

type ContactsPanelProps = {
  lang: Language
  snapshot: SnapshotV1
  onDispatch: (action: ActionV1) => unknown
}

export function ContactsPanel({ lang, snapshot, onDispatch }: ContactsPanelProps) {
  const t = uiCopy[lang]
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const fmt = (n: number) => n.toLocaleString(locale)

  // Count warehouse-only vs backpack-only items for accurate barter readiness hint
  const whCounts: Record<CommodityId, number> = {
    field_medkit: 0,
    weapon_parts: 0,
    circuit_board: 0,
    ap_ammo_box: 0,
    ballistic_vest: 0,
    thermal_optic: 0,
    secret_dossier: 0,
  }
  const bpCounts: Record<CommodityId, number> = { ...whCounts }
  for (const item of snapshot.player.warehouse.items) {
    if (item.zone === 'warehouse') whCounts[item.assetId]++
    else if (item.zone === 'backpack') bpCounts[item.assetId]++
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title-group">
          <h2>{t.contactsTitle}</h2>
          <span className="panel-sub">{t.contactsSub}</span>
        </div>
      </div>

      <div className="contacts-grid">
        {snapshot.contacts.map((contact) => {
          const usesLeft = contact.remaining.player ?? 0
          const reqs = Object.entries(contact.inputs).filter(([, qty]) => qty > 0) as [CommodityId, number][]
          const hasAllInWh = reqs.every(([id, qty]) => whCounts[id] >= qty)
          const hasWithBp = reqs.every(([id, qty]) => whCounts[id] + bpCounts[id] >= qty)
          const hasCash = snapshot.player.cash >= contact.cashFee
          const canBarter = !snapshot.ended && usesLeft > 0 && hasAllInWh && hasCash

          let statusHint: string = t.contactReady
          let statusTone = 'hint-ok'
          if (!hasCash) {
            statusHint = t.contactMissingCash
            statusTone = 'hint-err'
          } else if (!hasAllInWh && hasWithBp) {
            statusHint = t.contactInBackpackOnly
            statusTone = 'hint-warn'
          } else if (!hasAllInWh) {
            statusHint = t.contactMissingStock
            statusTone = 'hint-muted'
          }

          return (
            <article key={contact.id} className={`contact-card ${canBarter ? 'contact-ready' : ''}`}>
              <div className="contact-head">
                <strong>{getContactLabel(lang, contact.id)}</strong>
                <div className="contact-badges">
                  <span className="chip-muted">
                    <RefreshCw size={11} />
                    {t.contactRefreshIn(contact.remainingTicks)}
                  </span>
                  <span className={usesLeft > 0 ? 'chip-amber' : 'chip-muted'}>
                    {t.contactUsesLeft(usesLeft)}
                  </span>
                </div>
              </div>

              <div className="contact-recipe-flow">
                <div className="contact-inputs">
                  {reqs.map(([id, qty]) => {
                    const owned = whCounts[id]
                    const enough = owned >= qty
                    return (
                      <div key={id} className={`recipe-ing ${enough ? 'ing-ok' : 'ing-short'}`}>
                        <CommodityIcon id={id} className="w-3.5 h-3.5" />
                        <span>{getGoodName(lang, id)}</span>
                        <strong className="mono-num">
                          {owned}/{qty}
                        </strong>
                      </div>
                    )
                  })}
                  {contact.cashFee > 0 && (
                    <div className={`recipe-ing ${hasCash ? 'ing-ok' : 'ing-short'}`}>
                      <span>{t.contactFee}</span>
                      <strong className="mono-num">{fmt(contact.cashFee)}</strong>
                    </div>
                  )}
                </div>

                <ArrowRight size={15} className="icon-amber shrink-0" />

                <div className="contact-output">
                  <CommodityIcon id={contact.output} className="w-5 h-5 icon-amber" />
                  <strong>{getGoodName(lang, contact.output)} ×1</strong>
                </div>
              </div>

              <div className="contact-footer">
                <span className={`contact-status ${statusTone}`}>
                  {canBarter && <CheckCircle2 size={12} />}
                  <span>{statusHint}</span>
                </span>

                <button
                  type="button"
                  className={canBarter ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}
                  disabled={snapshot.ended || usesLeft <= 0}
                  onClick={() =>
                    onDispatch({
                      type: 'BARTER',
                      payload: { offerId: contact.id, offerRevision: contact.revision },
                    })
                  }
                >
                  {t.contactExchangeBtn}
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
