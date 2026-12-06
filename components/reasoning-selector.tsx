'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'

import {
  IconBrain as Brain,
  IconCheck as Check,
  IconChevronDown as ChevronDown
} from '@tabler/icons-react'

import {
  MODEL_SELECTION_COOKIE,
  parseModelSelectionCookie
} from '@/lib/config/model-selection-cookie'
import {
  DEFAULT_REASONING_EFFORTS,
  REASONING_EFFORT_COOKIE,
  REASONING_EFFORTS,
  ReasoningEffort
} from '@/lib/config/reasoning-effort'
import { Model } from '@/lib/types/models'
import { cn } from '@/lib/utils'
import {
  deleteCookie,
  getCookie,
  setCookie,
  subscribeToCookieChange
} from '@/lib/utils/cookies'

import { Button } from './ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList
} from './ui/command'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'

const EFFORT_LABELS: Record<ReasoningEffort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  max: 'Max'
}

const EFFORT_DESCRIPTIONS: Record<ReasoningEffort, string> = {
  low: 'Fastest, least reasoning',
  medium: 'Balanced reasoning',
  high: 'More thorough reasoning',
  max: 'Maximum reasoning effort'
}

interface ReasoningSelectorProps {
  modelsByProvider: Record<string, Model[]>
  fallbackModelKey?: string
}

export function ReasoningSelector({
  modelsByProvider,
  fallbackModelKey = ''
}: ReasoningSelectorProps) {
  const [open, setOpen] = useState(false)
  const selectedModelKey = useSyncExternalStore(
    subscribeToCookieChange,
    () => getCookie(MODEL_SELECTION_COOKIE) ?? '',
    () => ''
  )
  const effort = useSyncExternalStore(
    subscribeToCookieChange,
    () => getCookie(REASONING_EFFORT_COOKIE) ?? '',
    () => ''
  )

  const selectedModel = useMemo(() => {
    const parsed = parseModelSelectionCookie(selectedModelKey)
    const fallback = parseModelSelectionCookie(fallbackModelKey)
    const wanted = parsed ?? fallback
    if (!wanted) return null
    for (const models of Object.values(modelsByProvider)) {
      const match = models.find(
        model =>
          model.providerId === wanted.providerId && model.id === wanted.modelId
      )
      if (match) return match
    }
    return null
  }, [modelsByProvider, selectedModelKey, fallbackModelKey])

  const supportedEfforts = useMemo<ReasoningEffort[]>(() => {
    const efforts = selectedModel?.reasoningEfforts
    if (!efforts || efforts.length === 0) {
      return [...DEFAULT_REASONING_EFFORTS]
    }
    return REASONING_EFFORTS.filter(e => efforts.includes(e))
  }, [selectedModel])

  const currentEffort = REASONING_EFFORTS.includes(effort as ReasoningEffort)
    ? (effort as ReasoningEffort)
    : undefined

  const handleSelect = (value: ReasoningEffort | 'default') => {
    if (value === 'default') {
      deleteCookie(REASONING_EFFORT_COOKIE)
    } else {
      setCookie(REASONING_EFFORT_COOKIE, value)
    }
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="h-auto gap-1 rounded-full border-none bg-muted px-3 py-2 text-sm shadow-none transition-[background-color,color,box-shadow,transform]"
          title={
            selectedModel?.reasoningEfforts
              ? 'Reasoning effort'
              : 'Reasoning effort (model support unknown)'
          }
        >
          <Brain className="size-3.5 opacity-70" />
          <span className="truncate max-w-28 text-xs font-medium">
            {currentEffort ? EFFORT_LABELS[currentEffort] : 'Reasoning'}
          </span>
          <ChevronDown
            className={cn(
              'ml-0.5 h-3 w-3 opacity-50 transition-transform duration-[160ms] ease-[var(--motion-ease-out)]',
              open && 'rotate-180'
            )}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[calc(100vw-1.5rem)] max-w-[280px] p-0"
        align="start"
        sideOffset={6}
        collisionPadding={8}
      >
        <Command>
          <CommandList>
            <CommandEmpty>No options.</CommandEmpty>
            <CommandGroup heading="Reasoning effort">
              <CommandItem
                value="default reasoning effort"
                onSelect={() => handleSelect('default')}
                className="cursor-pointer"
              >
                <Check
                  className={cn(
                    'h-4 w-4',
                    currentEffort ? 'opacity-0' : 'opacity-100'
                  )}
                />
                <Brain className="size-4 opacity-50" />
                <div className="flex flex-col">
                  <span className="text-sm">Default</span>
                  <span className="text-xs text-muted-foreground">
                    Let the model decide
                  </span>
                </div>
              </CommandItem>
              {supportedEfforts.map(effortLevel => (
                <CommandItem
                  key={effortLevel}
                  value={`${effortLevel} ${EFFORT_LABELS[effortLevel]}`}
                  onSelect={() => handleSelect(effortLevel)}
                  className="cursor-pointer"
                >
                  <Check
                    className={cn(
                      'h-4 w-4',
                      currentEffort === effortLevel
                        ? 'opacity-100'
                        : 'opacity-0'
                    )}
                  />
                  <Brain className="size-4 opacity-50" />
                  <div className="flex flex-col">
                    <span className="text-sm">
                      {EFFORT_LABELS[effortLevel]}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {EFFORT_DESCRIPTIONS[effortLevel]}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
