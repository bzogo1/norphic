import { Model } from '@/lib/types/models'

export const REASONING_EFFORT_COOKIE = 'reasoningEffort'

export const REASONING_EFFORTS = ['low', 'medium', 'high', 'max'] as const
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number]

// Fallback efforts shown for models whose reasoning support is unknown.
export const DEFAULT_REASONING_EFFORTS: ReasoningEffort[] = [
  'low',
  'medium',
  'high'
]

const OPENAI_REASONING_MODEL_PATTERN = /^(o[1-9]|gpt-5)/

export function parseReasoningEffortCookie(
  value: string | undefined | null
): ReasoningEffort | undefined {
  return REASONING_EFFORTS.includes(value as ReasoningEffort)
    ? (value as ReasoningEffort)
    : undefined
}

/**
 * Returns a copy of the model with the chosen reasoning effort merged into
 * its provider options. Providers without a known mapping are returned
 * unchanged so the effort is simply ignored.
 */
export function applyReasoningEffort(
  model: Model,
  effort: ReasoningEffort
): Model {
  const providerOptions: Record<string, any> = {
    ...(model.providerOptions ?? {})
  }

  switch (model.providerId) {
    case 'openai-compatible':
      // @ai-sdk/openai-compatible maps `reasoningEffort` to the
      // `reasoning_effort` request field, which OpenRouter understands.
      providerOptions.openaiCompatible = {
        ...providerOptions.openaiCompatible,
        reasoningEffort: effort
      }
      break
    case 'openai':
      if (!OPENAI_REASONING_MODEL_PATTERN.test(model.id)) {
        return model
      }
      providerOptions.openai = {
        ...providerOptions.openai,
        reasoningEffort: effort === 'max' ? 'high' : effort
      }
      break
    case 'nvidia':
    case 'kilo':
      // Both are OpenAI-compatible gateways; `reasoning_effort` is understood
      // by their reasoning models and ignored elsewhere. 'max' is
      // OpenRouter-only.
      providerOptions[model.providerId] = {
        ...providerOptions[model.providerId],
        reasoningEffort: effort === 'max' ? 'high' : effort
      }
      break
    default:
      return model
  }

  return { ...model, providerOptions }
}
