export const grokIntegration = Object.freeze({
  provider: 'xAI Grok',
  baseURL: 'https://api.x.ai/v1',
  model: 'grok-4.7',
  keyEnv: 'XAI_API_KEY',
  baseURLEnv: 'MARKET_AI_BASE_URL',
  modelEnv: 'MARKET_AI_MODEL',
  labels: Object.freeze({
    en: Object.freeze({ heading: 'Connect to xAI Grok', mock: 'xAI Grok integration · Local Mock fallback' }),
    zh: Object.freeze({ heading: '接入 xAI Grok 模型', mock: 'xAI Grok 接入模式 · 本地 Mock 兜底' }),
  }),
})
