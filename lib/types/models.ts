export interface Model {
  id: string
  name: string
  provider: string
  providerId: string
  providerOptions?: Record<string, any>
  /** Reasoning effort levels the model supports, when known. */
  reasoningEfforts?: string[]
}
