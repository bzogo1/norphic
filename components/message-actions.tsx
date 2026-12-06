'use client'

import { useMemo, useState } from 'react'

import { UseChatHelpers } from '@ai-sdk/react'
import { IconBookmark as Bookmark, IconCopy as Copy } from '@tabler/icons-react'
import { toast } from 'sonner'

import { saveNote } from '@/lib/actions/notes'
import { captureClient } from '@/lib/analytics/posthog-client'
import { stripSourceContextBlocks } from '@/lib/render/strip-source-context-blocks'
import { stripSpecBlocks } from '@/lib/render/strip-spec-blocks'
import type { SearchResultItem } from '@/lib/types'
import type { UIDataTypes, UIMessage, UITools } from '@/lib/types/ai'
import { cn } from '@/lib/utils'
import { processCitations } from '@/lib/utils/citation'

import { useLibrary } from './library/library-context'
import { SaveNoteAuthDialog } from './library/save-note-auth-dialog'
import { Button } from './ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger
} from './ui/tooltip'
import { ChatShare } from './chat-share'
import { RetryButton } from './retry-button'

interface MessageActionsProps {
  message: string
  messageId: string
  traceId?: string
  feedbackScore?: number | null
  reload?: () => Promise<void | string | null | undefined>
  chatId?: string
  enableShare?: boolean
  isGuest?: boolean
  isCloudDeployment?: boolean
  libraryAvailable?: boolean
  className?: string
  status?: UseChatHelpers<UIMessage<unknown, UIDataTypes, UITools>>['status']
  visible?: boolean
  citationMaps?: Record<string, Record<number, SearchResultItem>>
}

export function MessageActions({
  message,
  messageId,
  reload,
  chatId,
  enableShare,
  isGuest = false,
  isCloudDeployment = false,
  libraryAvailable = true,
  className,
  status,
  visible = true,
  citationMaps
}: MessageActionsProps) {
  const [isSavingNote, setIsSavingNote] = useState(false)
  const [authPromptOpen, setAuthPromptOpen] = useState(false)
  const { openLibrary, upsertCachedNote } = useLibrary()
  const mappedMessage = useMemo(() => {
    if (!message) return ''
    return processCitations(message, citationMaps || {})
  }, [message, citationMaps])

  const isLoading = status === 'submitted' || status === 'streaming'
  const showSaveButton = libraryAvailable && (!isGuest || isCloudDeployment)

  // Keep the element mounted during loading to preserve layout; otherwise skip rendering.
  if (!visible && !isLoading) {
    return null
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(
      stripSpecBlocks(stripSourceContextBlocks(mappedMessage))
    )
    toast.success('Message copied to clipboard')
  }

  async function handleSaveNote() {
    if (isSavingNote) return

    const content = stripSpecBlocks(stripSourceContextBlocks(mappedMessage))
    captureClient('note_save_clicked', {
      source: 'button',
      chatId,
      chars: content.length,
      isGuest,
      isCloudDeployment
    })

    if (isGuest) {
      setAuthPromptOpen(true)
      captureClient('library_auth_prompt_opened', {
        source: 'save_button',
        chatId
      })
      return
    }

    setIsSavingNote(true)
    try {
      const result = await saveNote({
        content,
        chatId,
        sourceMessageId: messageId
      })

      if (!result.success) {
        captureClient('note_save_failed', {
          source: 'button',
          chatId,
          reason: result.error ?? 'unknown'
        })
        toast.error(result.error ?? 'Failed to save note')
        return
      }

      if (result.note) {
        upsertCachedNote(result.note)
      }
      captureClient('note_saved', {
        source: 'button',
        chatId,
        chars: content.length
      })
      toast.success('Saved to library', {
        action: {
          label: 'Open',
          onClick: () => {
            openLibrary()
            captureClient('library_opened', { source: 'toast' })
          }
        }
      })
    } catch (error) {
      console.error('Error saving note:', error)
      captureClient('note_save_failed', {
        source: 'button',
        chatId,
        reason: 'exception'
      })
      toast.error('Failed to save note')
    } finally {
      setIsSavingNote(false)
    }
  }

  return (
    <>
      <div
        aria-hidden={!visible}
        className={cn(
          'flex w-full items-center gap-3 self-stretch transition-opacity duration-200',
          visible ? 'opacity-100' : 'pointer-events-none opacity-0 invisible',
          className
        )}
      >
        <div className="flex items-center gap-0.5">
          {reload && <RetryButton reload={reload} messageId={messageId} />}
          <Button
            variant="ghost"
            size="icon"
            onClick={handleCopy}
            className="rounded-full"
          >
            <Copy size={14} />
          </Button>
          {enableShare && chatId && <ChatShare chatId={chatId} />}
          {showSaveButton && (
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleSaveNote}
                    disabled={isSavingNote}
                    className="rounded-full"
                    aria-label="Save to library"
                  >
                    <Bookmark size={14} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="text-xs">
                  Save to library
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </div>
      </div>

      <SaveNoteAuthDialog
        open={authPromptOpen}
        onOpenChange={setAuthPromptOpen}
        source="save_button"
        chatId={chatId}
      />
    </>
  )
}
