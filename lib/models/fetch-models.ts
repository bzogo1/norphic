import { createGateway } from '@ai-sdk/gateway'

import { Model } from '@/lib/types/models'
import { isProviderEnabled } from '@/lib/utils/registry'

export type ModelsByProvider = Record<string, Model[]>

const MODEL_CACHE_TTL_MS = 2 * 60 * 1000
const DATE_SNAPSHOT_SUFFIX_REGEX = /-\d{4}-\d{2}-\d{2}$/
const GOOGLE_PREVIEW_SNAPSHOT_REGEX = /preview-\d{2}-\d{2,4}$/i
const OPENAI_ALLOWED_PATTERN = /^(gpt-([5-9]|\d{2,})|o[134])/
const OPENAI_EXCLUDED_KEYWORDS = [
  'embed',
  'tts',
  'whisper',
  'dall-e',
  'davinci',
  'babbage',
  'ft:',
  'image',
  'audio',
  'realtime',
  'codex',
  'search',
  'transcribe',
  'deep-research',
  'oss',
  'instruct',
  'chat-latest'
]
const ANTHROPIC_ALLOWED_PATTERN =
  /^claude-(opus|sonnet|haiku|fable)-([4-9]|\d{2,})/
const GOOGLE_ALLOWED_PREFIXES = ['gemini-2.5', 'gemini-3']
const GOOGLE_EXCLUDED_KEYWORDS = ['image', 'live', 'native-audio', 'embedding']
const OPENAI_COMPATIBLE_EXCLUDED_KEYWORDS = [
  'embed',
  'tts',
  'whisper',
  'audio',
  'transcribe',
  'image',
  'realtime'
]
// Optional regex (OPENAI_COMPATIBLE_MODEL_ID_FILTER) applied to model ids,
// e.g. ':free$' to list only OpenRouter's free models.
let openAICompatibleIdFilter: RegExp | null | undefined
function getOpenAICompatibleIdFilter(): RegExp | null {
  if (openAICompatibleIdFilter !== undefined) {
    return openAICompatibleIdFilter
  }
  const raw = process.env.OPENAI_COMPATIBLE_MODEL_ID_FILTER
  if (!raw) {
    openAICompatibleIdFilter = null
    return null
  }
  try {
    openAICompatibleIdFilter = new RegExp(raw)
  } catch (error) {
    console.warn(
      '[ModelFetch] Invalid OPENAI_COMPATIBLE_MODEL_ID_FILTER, ignoring:',
      error
    )
    openAICompatibleIdFilter = null
  }
  return openAICompatibleIdFilter
}

// Reasoning effort levels offered for models that advertise reasoning
// support (OpenRouter's supported_parameters includes 'reasoning' or
// 'reasoning_effort'). 'max' maps to OpenRouter's highest effort.
const OPENAI_COMPATIBLE_REASONING_EFFORTS = ['low', 'medium', 'high', 'max']
const OPENAI_REASONING_PATTERN = /^(o[1-9]|gpt-5)/
// NVIDIA NIM hosts embedding, safety, translation, and vision models alongside
// chat models; keep only conversational ones in the selector.
const NVIDIA_EXCLUDED_KEYWORDS = [
  ...OPENAI_COMPATIBLE_EXCLUDED_KEYWORDS,
  'embed',
  'safety',
  'guard',
  'clip',
  'translate',
  'detector',
  'calibrat',
  'gliner',
  'pii',
  'decider',
  'retriever',
  'ising'
]
// Models listed in the NIM catalog that are playground-only or return 404 for
// API keys (verified against integrate.api.nvidia.com). Kimi K3.1 Pro is
// published "for preview and playground use only" per its model page.
const NVIDIA_EXCLUDED_MODEL_IDS = new Set([
  'bigcode/starcoder2-15b',
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'moonshotai/kimi-k3.1-pro',
  'nvidia/cosmos-reason2-8b'
])

let modelsCache:
  | {
      expiresAt: number
      value: ModelsByProvider
    }
  | undefined

function sortModels(models: Model[]): Model[] {
  return [...models].sort((a, b) => a.name.localeCompare(b.name))
}

function dedupeModels(models: Model[]): Model[] {
  const seen = new Set<string>()
  const deduped: Model[] = []

  for (const model of models) {
    const key = `${model.provider}|${model.providerId}|${model.id}`
    if (seen.has(key)) {
      continue
    }

    seen.add(key)
    deduped.push(model)
  }

  return deduped
}

function groupByProvider(models: Model[]): ModelsByProvider {
  return models.reduce<ModelsByProvider>((acc, model) => {
    const key = model.provider
    if (!acc[key]) {
      acc[key] = []
    }
    acc[key].push(model)
    return acc
  }, {})
}

function hasDateSnapshotSuffix(modelId: string): boolean {
  return DATE_SNAPSHOT_SUFFIX_REGEX.test(modelId)
}

function passesOpenAIFilters(id: string): boolean {
  if (hasDateSnapshotSuffix(id)) {
    return false
  }

  if (!OPENAI_ALLOWED_PATTERN.test(id)) {
    return false
  }

  return !OPENAI_EXCLUDED_KEYWORDS.some(keyword =>
    id.toLowerCase().includes(keyword)
  )
}

function passesAnthropicFilters(id: string): boolean {
  if (hasDateSnapshotSuffix(id)) {
    return false
  }

  return ANTHROPIC_ALLOWED_PATTERN.test(id)
}

function passesGoogleFilters(id: string): boolean {
  if (hasDateSnapshotSuffix(id)) {
    return false
  }

  if (GOOGLE_PREVIEW_SNAPSHOT_REGEX.test(id)) {
    return false
  }

  if (!GOOGLE_ALLOWED_PREFIXES.some(prefix => id.startsWith(prefix))) {
    return false
  }

  return !GOOGLE_EXCLUDED_KEYWORDS.some(keyword =>
    id.toLowerCase().includes(keyword)
  )
}

function passesOpenAICompatibleFilters(id: string): boolean {
  return !OPENAI_COMPATIBLE_EXCLUDED_KEYWORDS.some(keyword =>
    id.toLowerCase().includes(keyword)
  )
}

function passesGatewayFilters(id: string): boolean {
  if (hasDateSnapshotSuffix(id)) {
    return false
  }

  const separatorIndex = id.indexOf('/')
  if (separatorIndex <= 0) {
    return true
  }

  const provider = id.slice(0, separatorIndex)
  const modelId = id.slice(separatorIndex + 1)
  if (!modelId) {
    return false
  }

  switch (provider) {
    case 'openai':
      return passesOpenAIFilters(modelId)
    case 'anthropic':
      return passesAnthropicFilters(modelId)
    case 'google':
      return passesGoogleFilters(modelId)
    default:
      return true
  }
}

async function fetchJson(
  url: string,
  headers: HeadersInit
): Promise<Record<string, any>> {
  const response = await fetch(url, { headers, method: 'GET' })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`)
  }
  return (await response.json()) as Record<string, any>
}

export async function fetchOpenAIModels(): Promise<Model[]> {
  if (!isProviderEnabled('openai')) {
    return []
  }

  try {
    const json = await fetchJson('https://api.openai.com/v1/models', {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
    })

    const data = Array.isArray(json?.data) ? json.data : []
    return sortModels(
      dedupeModels(
        data
          .map(item => String(item?.id ?? ''))
          .filter(Boolean)
          .filter(passesOpenAIFilters)
          .map(id => ({
            id,
            name: id,
            provider: 'OpenAI',
            providerId: 'openai',
            ...(OPENAI_REASONING_PATTERN.test(id) && {
              reasoningEfforts: ['low', 'medium', 'high']
            })
          }))
      )
    )
  } catch (error) {
    console.warn('[ModelFetch] Failed to fetch OpenAI models:', error)
    return []
  }
}

export async function fetchAnthropicModels(): Promise<Model[]> {
  if (!isProviderEnabled('anthropic')) {
    return []
  }

  try {
    const models: Model[] = []
    const baseUrl = 'https://api.anthropic.com/v1/models'
    let afterId: string | undefined
    let hasMore = true

    while (hasMore) {
      const url = new URL(baseUrl)
      url.searchParams.set('limit', '100')
      if (afterId) {
        url.searchParams.set('after_id', afterId)
      }

      const json = await fetchJson(url.toString(), {
        'x-api-key': process.env.ANTHROPIC_API_KEY!,
        'anthropic-version': '2023-06-01'
      })

      const data = Array.isArray(json?.data) ? json.data : []
      models.push(
        ...data
          .map(item => {
            const id = String(item?.id ?? '')
            if (!id) return null
            return {
              id,
              name: String(item?.display_name ?? id),
              provider: 'Anthropic',
              providerId: 'anthropic'
            } satisfies Model
          })
          .filter((model): model is Model => model !== null)
          .filter(model => passesAnthropicFilters(model.id))
      )

      hasMore = Boolean(json?.has_more)
      afterId = typeof json?.last_id === 'string' ? json.last_id : undefined

      if (!hasMore || !afterId) {
        break
      }
    }

    return sortModels(dedupeModels(models))
  } catch (error) {
    console.warn('[ModelFetch] Failed to fetch Anthropic models:', error)
    return []
  }
}

export async function fetchGoogleModels(): Promise<Model[]> {
  if (!isProviderEnabled('google')) {
    return []
  }

  try {
    const models: Model[] = []
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY
    let nextPageToken: string | undefined
    while (true) {
      const url = new URL(
        'https://generativelanguage.googleapis.com/v1beta/models'
      )
      url.searchParams.set('key', apiKey!)
      if (nextPageToken) {
        url.searchParams.set('pageToken', nextPageToken)
      }

      const json = await fetchJson(url.toString(), {})
      const data = Array.isArray(json?.models) ? json.models : []

      models.push(
        ...data
          .filter(item =>
            Array.isArray(item?.supportedGenerationMethods)
              ? item.supportedGenerationMethods.includes('generateContent')
              : false
          )
          .map(item => {
            const rawName = String(item?.name ?? '')
            const id = rawName.startsWith('models/')
              ? rawName.slice('models/'.length)
              : rawName
            if (!id) return null
            return {
              id,
              name: String(item?.displayName ?? id),
              provider: 'Google',
              providerId: 'google'
            } satisfies Model
          })
          .filter((model): model is Model => model !== null)
          .filter(model => passesGoogleFilters(model.id))
      )

      nextPageToken =
        typeof json?.nextPageToken === 'string' ? json.nextPageToken : undefined
      if (!nextPageToken) {
        break
      }
    }

    return sortModels(dedupeModels(models))
  } catch (error) {
    console.warn('[ModelFetch] Failed to fetch Google models:', error)
    return []
  }
}

export async function fetchOpenAICompatibleModels(): Promise<Model[]> {
  if (!isProviderEnabled('openai-compatible')) {
    return []
  }

  const providerName =
    process.env.OPENAI_COMPATIBLE_PROVIDER_NAME || 'OpenAI Compatible'

  const idFilter = getOpenAICompatibleIdFilter()

  // Static-list path: when OPENAI_COMPATIBLE_MODELS is set, skip the
  // network call and trust the comma-separated list. Useful when the
  // provider has no /v1/models endpoint, or when that endpoint is
  // slow / unreachable.
  const staticList = process.env.OPENAI_COMPATIBLE_MODELS
  if (staticList) {
    return sortModels(
      dedupeModels(
        staticList
          .split(',')
          .map(id => id.trim())
          .filter(Boolean)
          .filter(id => !idFilter || idFilter.test(id))
          .map(id => ({
            id,
            name: id,
            provider: providerName,
            providerId: 'openai-compatible'
          }))
      )
    )
  }

  try {
    const rawBaseURL = process.env.OPENAI_COMPATIBLE_API_BASE_URL || ''
    if (!rawBaseURL) {
      return []
    }
    const baseURL = rawBaseURL.replace(/\/+$/, '').replace(/\/v1$/, '')

    const json = await fetchJson(`${baseURL}/v1/models`, {
      Authorization: `Bearer ${process.env.OPENAI_COMPATIBLE_API_KEY}`
    })

    const data = Array.isArray(json?.data) ? json.data : []
    return sortModels(
      dedupeModels(
        data
          .map(item => {
            const id = String(item?.id ?? '')
            if (!id) return null
            const supportedParameters = Array.isArray(
              item?.supported_parameters
            )
              ? item.supported_parameters.map(String)
              : []
            const supportsReasoning = supportedParameters.some(
              (param: string) =>
                ['reasoning', 'reasoning_effort'].includes(param)
            )
            return {
              id,
              name: String(item?.name ?? id),
              provider: providerName,
              providerId: 'openai-compatible',
              ...(supportsReasoning && {
                reasoningEfforts: OPENAI_COMPATIBLE_REASONING_EFFORTS
              })
            } satisfies Model
          })
          .filter((model): model is Model => model !== null)
          .filter(model => passesOpenAICompatibleFilters(model.id))
          .filter(model => !idFilter || idFilter.test(model.id))
      )
    )
  } catch (error) {
    console.warn(
      '[ModelFetch] Failed to fetch OpenAI-compatible models:',
      error
    )
    return []
  }
}

export async function fetchNvidiaModels(): Promise<Model[]> {
  if (!isProviderEnabled('nvidia')) {
    return []
  }

  try {
    const json = await fetchJson('https://integrate.api.nvidia.com/v1/models', {
      Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`
    })

    const data = Array.isArray(json?.data) ? json.data : []
    return sortModels(
      dedupeModels(
        data
          .map(item => String(item?.id ?? ''))
          .filter(Boolean)
          .filter(id => !NVIDIA_EXCLUDED_MODEL_IDS.has(id))
          .filter(
            id =>
              !NVIDIA_EXCLUDED_KEYWORDS.some(keyword =>
                id.toLowerCase().includes(keyword)
              )
          )
          .map(id => ({
            id,
            name: id,
            provider: 'NVIDIA',
            providerId: 'nvidia'
          }))
      )
    )
  } catch (error) {
    console.warn('[ModelFetch] Failed to fetch NVIDIA models:', error)
    return []
  }
}

const KILO_MODELS_URL = 'https://ai-gateway.kilo.ai/api/v1/models'

export async function fetchKiloModels(): Promise<Model[]> {
  if (!isProviderEnabled('kilo')) {
    return []
  }

  try {
    const json = await fetchJson(KILO_MODELS_URL, {
      Authorization: `Bearer ${process.env.KILO_API_KEY}`
    })

    const data = Array.isArray(json?.data) ? json.data : []
    return sortModels(
      dedupeModels(
        data
          .filter(
            item =>
              item?.isFree === true || String(item?.id ?? '').endsWith(':free')
          )
          .map(item => {
            const id = String(item?.id ?? '')
            if (!id) return null
            const supportedParameters = Array.isArray(
              item?.supported_parameters
            )
              ? item.supported_parameters.map(String)
              : []
            const supportsReasoning = supportedParameters.some(
              (param: string) =>
                ['reasoning', 'reasoning_effort'].includes(param)
            )
            return {
              id,
              name: String(item?.name ?? id),
              provider: 'Kilo',
              providerId: 'kilo',
              ...(supportsReasoning && {
                reasoningEfforts: OPENAI_COMPATIBLE_REASONING_EFFORTS
              })
            } satisfies Model
          })
          .filter((model): model is Model => model !== null)
      )
    )
  } catch (error) {
    console.warn('[ModelFetch] Failed to fetch Kilo models:', error)
    return []
  }
}

export async function fetchOllamaModels(): Promise<Model[]> {
  if (!isProviderEnabled('ollama')) {
    return []
  }

  try {
    const baseUrl = process.env.OLLAMA_BASE_URL
    const url = new URL('/api/tags', baseUrl).toString()
    const json = await fetchJson(url, {})
    const data = Array.isArray(json?.models) ? json.models : []

    return sortModels(
      dedupeModels(
        data
          .map(item => String(item?.name ?? ''))
          .filter(Boolean)
          .filter(name => !name.toLowerCase().includes('embed'))
          .map(
            name =>
              ({
                id: name,
                name,
                provider: 'Ollama',
                providerId: 'ollama',
                providerOptions: {
                  ollama: {
                    think: true
                  }
                }
              }) satisfies Model
          )
      )
    )
  } catch (error) {
    console.warn('[ModelFetch] Failed to fetch Ollama models:', error)
    return []
  }
}

export async function fetchGatewayModels(): Promise<Model[]> {
  if (!isProviderEnabled('gateway')) {
    return []
  }

  try {
    const gateway = createGateway({
      apiKey: process.env.AI_GATEWAY_API_KEY
    })

    const metadata = await gateway.getAvailableModels()
    const availableModels = metadata.models ?? []

    return sortModels(
      dedupeModels(
        availableModels
          .filter(model => model?.modelType === 'language')
          .map(model => {
            const id = String(model?.id ?? '')
            if (!id) return null
            return {
              id,
              name: String(model?.name ?? id),
              provider: 'Gateway',
              providerId: 'gateway'
            } satisfies Model
          })
          .filter((model): model is Model => model !== null)
          .filter(model => passesGatewayFilters(model.id))
      )
    )
  } catch (error) {
    console.warn('[ModelFetch] Failed to fetch Gateway models:', error)
    return []
  }
}

export async function fetchAvailableModels(options?: {
  forceRefresh?: boolean
}): Promise<ModelsByProvider> {
  const forceRefresh = options?.forceRefresh === true
  const now = Date.now()

  if (!forceRefresh && modelsCache && modelsCache.expiresAt > now) {
    return modelsCache.value
  }

  const [
    openai,
    anthropic,
    google,
    openaiCompatible,
    nvidia,
    kilo,
    ollama,
    gateway
  ] = await Promise.all([
    fetchOpenAIModels(),
    fetchAnthropicModels(),
    fetchGoogleModels(),
    fetchOpenAICompatibleModels(),
    fetchNvidiaModels(),
    fetchKiloModels(),
    fetchOllamaModels(),
    fetchGatewayModels()
  ])

  const grouped = groupByProvider(
    dedupeModels([
      ...openai,
      ...anthropic,
      ...google,
      ...openaiCompatible,
      ...nvidia,
      ...kilo,
      ...ollama,
      ...gateway
    ])
  )

  // Keep stable ordering for each provider list.
  const normalized = Object.fromEntries(
    Object.entries(grouped).map(([provider, models]) => [
      provider,
      sortModels(models)
    ])
  )

  modelsCache = {
    value: normalized,
    expiresAt: now + MODEL_CACHE_TTL_MS
  }

  return normalized
}
