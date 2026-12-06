import { isStepCount, ToolLoopAgent } from 'ai'

import type { DraftVersion } from '@/lib/draft/draft'
import type {
  ResearcherRuntimeContext,
  ResearcherTools
} from '@/lib/types/agent'
import { type Model } from '@/lib/types/models'

import { createDraftTools } from '../tools/draft'
import { createFetchTool } from '../tools/fetch'
import { createQuestionTool } from '../tools/question'
import { createSearchTool } from '../tools/search'
import { createTodoTools } from '../tools/todo'
import { SearchMode } from '../types/search'
import { createCitationLabelAllocator } from '../utils/citation'
import { getModel } from '../utils/registry'
import { isTracingEnabled } from '../utils/telemetry'

import {
  getAdaptiveModePrompt,
  QUICK_MODE_PROMPT
} from './prompts/search-mode-prompts'

// Enhanced researcher function with improved type safety using ToolLoopAgent
// Note: abortSignal should be passed to agent.stream() or agent.generate() calls, not to the agent constructor
export function createResearcher({
  model,
  modelConfig,
  chatId,
  searchMode = 'adaptive',
  citationLabelSeed,
  currentDraft = null,
  alternativesOnly = false,
  spaceInstructions = ''
}: {
  model: string
  modelConfig?: Model
  chatId?: string
  searchMode?: SearchMode
  citationLabelSeed?: number
  currentDraft?: DraftVersion | null
  alternativesOnly?: boolean
  spaceInstructions?: string
}) {
  try {
    // Date only: a second-precision timestamp sits at the head of the prompt
    // prefix and changes on every request, which alone voids the prompt cache.
    const currentDate = new Date().toLocaleDateString()

    // Create model-specific tools with proper typing
    const labelAllocator = createCitationLabelAllocator(citationLabelSeed)
    const originalSearchTool = createSearchTool(model, {
      labelAllocator
    })
    const fetchTool = createFetchTool({ labelAllocator })
    const askQuestionTool = createQuestionTool(model)
    const todoTools = createTodoTools()
    const draftTools = createDraftTools(currentDraft, alternativesOnly)

    let systemPrompt: string
    let activeToolsList: (keyof ResearcherTools)[] = []
    let maxSteps: number

    // Configure based on search mode
    switch (searchMode) {
      case 'quick':
        console.log('[Researcher] Quick mode: maxSteps=10, tools=[editDraft]')
        systemPrompt = QUICK_MODE_PROMPT
        activeToolsList = ['editDraft']
        maxSteps = 10
        break

      case 'adaptive':
      default:
        systemPrompt = getAdaptiveModePrompt()
        activeToolsList = ['search', 'fetch', 'todoWrite', 'editDraft']
        console.log(
          `[Researcher] Search mode: maxSteps=50, tools=[${activeToolsList.join(', ')}]`
        )
        maxSteps = 50
        break
    }

    // Build tools object with proper typing
    const tools: ResearcherTools = {
      search: originalSearchTool,
      fetch: fetchTool,
      askQuestion: askQuestionTool,
      ...todoTools,
      ...draftTools
    } as ResearcherTools

    const providerOptions =
      modelConfig?.providerId === 'openai' && chatId
        ? {
            ...modelConfig.providerOptions,
            openai: {
              ...modelConfig.providerOptions?.openai,
              promptCacheKey: chatId
            }
          }
        : modelConfig?.providerId === 'anthropic'
          ? {
              ...modelConfig.providerOptions,
              anthropic: {
                ...modelConfig.providerOptions?.anthropic,
                cacheControl: { type: 'ephemeral' }
              }
            }
          : modelConfig?.providerOptions

    // Create ToolLoopAgent with all configuration
    const agent = new ToolLoopAgent({
      model: getModel(model),
      instructions: `${systemPrompt}${spaceInstructions ? `\n\n${spaceInstructions}` : ''}\nCurrent date: ${currentDate}`,
      tools,
      activeTools: activeToolsList,
      stopWhen: isStepCount(maxSteps),
      ...(providerOptions && { providerOptions }),
      runtimeContext: {
        modelId: model,
        agentType: 'researcher',
        searchMode
      } satisfies ResearcherRuntimeContext,
      // Spans join the parent Langfuse trace via OTel context propagation
      telemetry: {
        isEnabled: isTracingEnabled(),
        functionId: 'research-agent',
        includeRuntimeContext: {
          modelId: true,
          agentType: true,
          searchMode: true
        }
      }
    })

    return agent
  } catch (error) {
    console.error('Error in createResearcher:', error)
    throw error
  }
}

// Helper function to access agent tools
export function getResearcherTools(
  agent: ToolLoopAgent<never, ResearcherTools, ResearcherRuntimeContext>
): ResearcherTools {
  return agent.tools
}

// Export the legacy function name for backward compatibility
export const researcher = createResearcher
