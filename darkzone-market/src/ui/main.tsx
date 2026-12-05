import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CircuitBoard, KeyRound, Pause, Play, RotateCcw, Settings, Shuffle } from 'lucide-react'
import './style.css'
import './hub.css'
import { type Asset, type Side } from '../engine'
import { Modal, sim, tickText, useSlice } from './shared'
import { LanguageProvider, useLang, useT } from './i18n'
import { AssetTabs, Candles, Depth, Tape } from './market'
import { Account } from './account'
import { Compare, Events, MacroPanel, Shocks } from './metrics'

function Clock() {
  const tick = useSlice('tick')
  const running = useSlice('running')
  const t = useT()
  return <span className={'clock ' + (running ? 'up' : 'gold')}>
    <i className="dot"/><span>{running ? t('运行中', 'Running') : t('已暂停', 'Paused')}</span><b>{tickText(tick)}</b>
  </span>
}

function PolicyControl() {
  const policy = useSlice('policy')
  const [open, setOpen] = useState(false)
  const t = useT()
  const title = t('AI 策略中枢', 'LLM Policy Hub')
  const status = {
    off: t('已关闭', 'Off'),
    local: t('本地策略', 'Local'),
    pending: t('请求中', 'Requesting'),
    live: t('在线', 'Live'),
  }
  const keyStatus = policy.hasKey ? t('已设置密钥', 'Key set') : t('未设置密钥', 'No API key')
  return <div className="policy">
    <button className="policy-btn" role="switch" aria-checked={policy.enabled} aria-label={title} title={title}
      onClick={() => sim.configurePolicy({enabled: !policy.enabled})}>
      <CircuitBoard aria-hidden/>
      <b>{title}</b><i className="switch"/>
    </button>
    <button className={'status mode-' + policy.mode} title={t('策略模式与设置', 'Policy mode and settings')} onClick={() => setOpen(true)}>
      <i className="dot"/>{status[policy.mode]}
    </button>
    <button className={'icon-btn ' + (policy.hasKey ? 'gold' : '')} title={keyStatus} aria-label={t('API 连接设置', 'API connection settings')} onClick={() => setOpen(true)}>
      {policy.hasKey ? <KeyRound/> : <Settings/>}
    </button>
    {open && <Modal title={title} close={() => setOpen(false)}>
      <form className="policy-form" autoComplete="off" onSubmit={e => {
        e.preventDefault()
        const fields = new FormData(e.currentTarget)
        const endpoint = String(fields.get('endpoint') ?? '').trim()
        const model = String(fields.get('model') ?? '').trim()
        const key = String(fields.get('token') ?? '').trim()
        sim.configurePolicy({enabled: true, endpoint, model, key: key || undefined})
        setOpen(false)
      }}>
        <p className="policy-state"><span className={'mode-' + policy.mode}>{status[policy.mode]}</span><span>{keyStatus}</span></p>
        <p>{t('填写任意 OpenAI 兼容的 Chat Completions 地址与模型标识。地址需允许来自本页面的跨域请求。', 'Enter an OpenAI-compatible Chat Completions URL and model ID. The endpoint must allow cross-origin requests from this page.')}</p>
        <label>{t('接口地址', 'Endpoint URL')}
          <input type="url" name="endpoint" maxLength={2048} defaultValue={policy.endpoint}
            placeholder="https://gateway.example/v1/chat/completions" spellCheck={false}/>
        </label>
        <label>{t('模型标识', 'Model ID')}
          <input name="model" maxLength={200} defaultValue={policy.model}
            placeholder={t('服务端提供的模型标识', 'Model ID from your provider')} spellCheck={false}/>
        </label>
        <label>{t('API 密钥', 'API key')}
          <input type="password" name="token" autoComplete="off" placeholder={policy.hasKey
            ? t('地址未变时留空保留', 'Leave blank to keep for the same URL')
            : t('留空使用本地策略', 'Leave blank for local policy')}/>
        </label>
        <p>{t('密钥仅保存在页面内存中。在线策略最多每分钟请求一次，报价偏移上限为 ±0.20%。无密钥或请求失败时自动使用确定性的本地策略。', 'Keys stay in page memory. Remote policy requests run at most once a minute and can shift quotes by up to ±0.20%. Missing credentials or a failed request activates deterministic local policy.')}</p>
        <div className="modal-actions">
          {policy.hasKey && <button type="button" className="secondary" onClick={() => {
            sim.configurePolicy({enabled: policy.enabled, key: ''})
            setOpen(false)
          }}>{t('清除密钥', 'Clear key')}</button>}
          <button className="primary">{t('应用并启用', 'Apply and enable')}</button>
        </div>
      </form>
    </Modal>}
  </div>
}

function LanguageSwitch() {
  const {lang, toggle} = useLang()
  return <button type="button" className="language-switch" onClick={toggle}
    aria-label={lang === 'zh' ? '切换到英文' : 'Switch to Chinese'}>
    <span lang="zh-CN" className={lang === 'zh' ? 'current' : ''}>中文</span>
    <span aria-hidden>/</span>
    <span lang="en" className={lang === 'en' ? 'current' : ''}>EN</span>
  </button>
}

function Header() {
  const running = useSlice('running')
  const speed = useSlice('speed')
  const [seed, setSeed] = useState<string | null>(null)
  const t = useT()
  return <header>
    <h1>
      <svg viewBox="0 0 48 40" fill="currentColor" aria-hidden>
        <path d="M12 4h25l4 5H16L8 31h6l-7 5H0Z M19 13h24l2 3-21 15h9l5-4h7l-10 9H12l-1-2 22-16H17Z"/>
      </svg>
      <strong>DARKZONE</strong><span>{t('暗区市场模拟器', 'Market Simulator')}</span>
    </h1>
    <div className="transport">
      <Clock/>
      <button className="play" onClick={() => sim.setRunning(!running)}>
        {running ? <Pause/> : <Play/>}{running ? t('暂停', 'Pause') : t('播放', 'Play')}
      </button>
      <div className="segment speed" role="group" aria-label={t('模拟倍速', 'Simulation speed')}>{([1,2,5] as const).map(s =>
        <button key={s} aria-pressed={speed === s} onClick={() => sim.setSpeed(s)}>{s}×</button>)}</div>
      <button className="reset" onClick={() => setSeed(String(sim.getSnapshot().seed))}><RotateCcw/>{t('重置', 'Reset')}</button>
    </div>
    <div className="header-controls"><PolicyControl/><LanguageSwitch/></div>
    {seed !== null && <Modal title={t('重置模拟', 'Reset simulation')} close={() => setSeed(null)}>
      <form onSubmit={e => {e.preventDefault(); sim.reset(Number(seed)); setSeed(null)}}>
        <p>{t('清空当前挂单和模拟记录，恢复初始持仓。使用相同种子可重现初始行情。', 'Clear orders and market history and restore starting positions. Reuse the same seed to replay the opening market.')}</p>
        <label htmlFor="seed">{t('随机种子', 'Random seed')}</label>
        <div className="seed-input">
          <input id="seed" required type="number" min={0} max={4294967295} value={seed} onChange={e => setSeed(e.target.value)}/>
          <button type="button" className="icon-btn" aria-label={t('随机生成', 'Generate seed')} onClick={() => setSeed(String(crypto.getRandomValues(new Uint32Array(1))[0]))}><Shuffle/></button>
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={() => setSeed(null)}>{t('取消', 'Cancel')}</button>
          <button className="primary">{t('确认重置', 'Confirm reset')}</button>
        </div>
      </form>
    </Modal>}
  </header>
}

function Footer() {
  const seed = useSlice('seed')
  const t = useT()
  return <footer>
    <span><i className="dot gold"/>{t('模拟市场', 'Simulated market')}</span><span>{t('种子', 'SEED')} {seed}</span>
    <span>{t('计价单位 柯恩币', 'Currency · Koen')}</span>
    <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Lightweight Charts™ © 2026 TradingView, Inc.</a>
  </footer>
}

function Terminal() {
  const [asset, setAsset] = useState<Asset>(0)
  const [quote, setQuote] = useState<{asset: Asset; price: number; side: Side; runId: number} | null>(null)
  const runId = useSlice('runId')
  useEffect(() => {
    sim.start()
    return () => sim.stop()
  }, [])
  return <>
    <Header/>
    <main>
      <div className="market-grid">
        <AssetTabs asset={asset} choose={a => {setAsset(a); setQuote(null)}}/>
        <Candles asset={asset} runId={runId}/>
        <Depth asset={asset} onQuote={(price, side) => setQuote({asset, price, side, runId})}/>
        <Tape asset={asset}/>
        <Account key={runId} asset={asset} quote={quote?.runId === runId ? quote : null}/>
      </div>
      <div className="insight-grid">
        <MacroPanel/><Compare/><Shocks/><Events/>
      </div>
    </main>
    <Footer/>
  </>
}

createRoot(document.getElementById('root')!).render(<LanguageProvider><Terminal/></LanguageProvider>)
