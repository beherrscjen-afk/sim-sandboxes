import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { SimController, type Asset, type Snapshot } from '../engine'
import { useT } from './i18n'

export const sim = new SimController(42, 180)
sim.configurePolicy({
  enabled: true,
  endpoint: import.meta.env.VITE_LLM_ENDPOINT,
  model: import.meta.env.VITE_LLM_MODEL,
})
export const symbols = ['CHIP', 'CELL', 'H2O']
export function useSlice<K extends keyof Snapshot>(key: K) {
  return useSyncExternalStore(sim.subscribe, () => sim.getSnapshot()[key])
}

export function useMarket(asset: Asset) {
  return useSyncExternalStore(sim.subscribe, () => sim.getSnapshot().markets[asset])
}

const format = new Intl.NumberFormat('en-US')
export const num = (value: number) => format.format(value)
export const tickText = (value: number) => 'T' + String(value).padStart(4, '0')
export const sign = (value: number | null) => value == null || !value ? '' : value > 0 ? 'up' : 'down'
export const percent = (value: number | null, signed = false) => value == null ? '—'
  : (signed && value > 0 ? '+' : '') + (value * 100).toFixed(2) + '%'

export function Heading({icon, text, children}: {icon: ReactNode, text: string, children?: ReactNode}) {
  return <div className="heading">{icon}<h2>{text}</h2>{children}</div>
}

export function Modal({title, close, children}: {title: string, close: () => void, children: ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const t = useT()
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} onCancel={close} onClick={e => { if (e.target === dialog.current) close() }} aria-label={title}>
    <div className="modal-body">
      <div className="modal-head"><h2>{title}</h2><button type="button" className="icon-btn" aria-label={t('关闭', 'Close')} onClick={close}><X/></button></div>
      {children}
    </div>
  </dialog>
}

export function AssetIcon({asset}: {asset:Asset}) {
  return <svg aria-hidden viewBox="0 0 48 48" className={'asset-icon asset-' + asset} stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" strokeLinecap="round" fill="none">
    {asset === 0 ? <>
      <path fill="#402f1c" d="M5 20L24 9l19 11v6L24 37 5 26Z"/>
      <path fill="#6a4c20" d="M5 20L24 9l19 11-19 11Z"/>
      <path d="M24 31v6m-15-12-4 2v3m9-2-4 2v3m9-2-4 2v3m24-11 4 2v3m-9-2 4 2v3m-9-2 4 2v3"/>
      <path fill="#ffbb50" d="M14 19l10-6 10 6-10 6Z"/><path stroke="#382913" d="M21 19l3-2 3 2-3 2Z"/>
    </> : asset === 1 ? <>
      <path fill="#302849" d="M10 13L25 5l13 7v23l-15 8-13-7Z"/>
      <path fill="#635188" d="M10 13L25 5l13 7-15 8Z"/><path fill="#443867" d="M10 13l13 7v23l-13-7Z"/>
      <path d="M13 20l6 3m-6 1 6 3m-6 1 6 3m-6 1 6 3"/>
      <path fill="currentColor" d="M31 20l-4 10 4-2-1 7 4-11-4 2Z"/>
      <path strokeWidth="3.8" d="M20 14v-2m7-2V8"/>
    </> : <>
      <path fill="#1d4660" d="M24 5L10 25l2 11 12 7 12-7 2-11Z"/>
      <path fill="#469fd2" d="M24 5L10 25l9 5Z"/><path fill="#246887" d="M24 5l-5 25 12-2Z"/>
      <path d="M31 28l7-3m-7 3-7 15-5-13-7 6"/>
    </>}
  </svg>
}
