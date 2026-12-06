'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'

import {
  IconCheck as Check,
  IconCopy as Copy,
  IconLock as Lock,
  IconShare as Share,
  IconWorld as World,
  IconX as X
} from '@tabler/icons-react'
import { toast } from 'sonner'

import {
  addChatShareUser,
  getChatShareInfo,
  removeChatShareUser,
  setChatShareVisibility
} from '@/lib/actions/chat'
import { useCopyToClipboard } from '@/lib/hooks/use-copy-to-clipboard'
import { cn } from '@/lib/utils'

import { Button } from './ui/button'
import { Input } from './ui/input'
import { Spinner } from './ui/spinner'
import { Switch } from './ui/switch'

interface ChatShareProps {
  chatId: string
  className?: string
}

type ShareInfo = {
  visibility: 'public' | 'private'
  sharedUsers: { id: string; email: string }[]
}

export function ChatShare({ chatId, className }: ChatShareProps) {
  const [open, setOpen] = useState(false)
  const [linkReady, setLinkReady] = useState(false)
  const [shareUrl, setShareUrl] = useState('')
  const [shareInfo, setShareInfo] = useState<ShareInfo | null>(null)
  const [email, setEmail] = useState('')
  const [pending, startTransition] = useTransition()
  const [copied, setCopied] = useState(false)
  const { copyToClipboard } = useCopyToClipboard({ timeout: 1500 })
  const panelRef = useRef<HTMLDivElement>(null)

  const loadShareInfo = useCallback(async () => {
    const info = await getChatShareInfo(chatId)
    if (!info) {
      toast.error('Only the chat owner can manage sharing.')
      setOpen(false)
      return
    }
    setShareInfo(info)
  }, [chatId])

  const handleToggle = useCallback(() => {
    setOpen(prev => {
      const next = !prev
      if (next && !shareInfo) {
        void loadShareInfo()
      }
      return next
    })
  }, [shareInfo, loadShareInfo])

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const handleGetLink = () => {
    const url = new URL(`/search/${chatId}`, window.location.origin)
    setShareUrl(url.toString())
    setLinkReady(true)
  }

  const handleCopy = () => {
    if (!shareUrl) return
    copyToClipboard(shareUrl)
    setCopied(true)
    toast.success('Link copied to clipboard')
    setTimeout(() => setCopied(false), 1500)
  }

  const handleVisibilityChange = (isPublic: boolean) => {
    const visibility = isPublic ? 'public' : 'private'
    startTransition(async () => {
      const updated = await setChatShareVisibility(chatId, visibility)
      if (updated) {
        setShareInfo(prev =>
          prev ? { ...prev, visibility: updated.visibility } : prev
        )
      } else {
        toast.error('Failed to update sharing setting.')
      }
    })
  }

  const handleAddUser = () => {
    const value = email.trim()
    if (!value) return
    startTransition(async () => {
      const result = await addChatShareUser(chatId, value)
      if (result?.success) {
        setEmail('')
        await loadShareInfo()
        toast.success(`${value} can now view this chat`)
      } else {
        toast.error(result?.error ?? 'Failed to share with that user.')
      }
    })
  }

  const handleRemoveUser = (shareId: string) => {
    startTransition(async () => {
      const result = await removeChatShareUser(chatId, shareId)
      if (result?.success) {
        setShareInfo(prev =>
          prev
            ? {
                ...prev,
                sharedUsers: prev.sharedUsers.filter(u => u.id !== shareId)
              }
            : prev
        )
      } else {
        toast.error(result?.error ?? 'Failed to remove access.')
      }
    })
  }

  const isPublic = shareInfo?.visibility === 'public'

  return (
    <div ref={panelRef} className={cn('relative', className)}>
      <Button
        className={cn('rounded-full', open && 'bg-muted')}
        size="icon"
        variant="ghost"
        onClick={handleToggle}
        aria-label="Share chat"
        aria-expanded={open}
      >
        <Share size={14} />
      </Button>

      {/* Animated expanding share panel */}
      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity,transform] duration-300 ease-out',
          open
            ? 'grid-rows-[1fr] translate-y-0 opacity-100'
            : 'pointer-events-none grid-rows-[0fr] translate-y-1 opacity-0'
        )}
      >
        <div className="overflow-hidden">
          <div className="absolute bottom-full left-0 z-50 mb-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border bg-popover p-3 text-popover-foreground shadow-md">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium">Share chat</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close share panel"
                className="text-muted-foreground hover:text-foreground rounded-sm p-0.5"
              >
                <X size={14} />
              </button>
            </div>

            {/* Smoothly expands once the link exists */}
            <div
              className={cn(
                'grid transition-[grid-template-rows] duration-300 ease-out',
                linkReady ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
              )}
            >
              <div className="min-h-0 overflow-hidden">
                {linkReady && (
                  <div className="flex flex-col gap-3">
                    {/* Public / Private toggle */}
                    <div className="flex items-center justify-between rounded-md border px-2.5 py-2">
                      <div className="flex items-center gap-2 text-xs">
                        {isPublic ? (
                          <World size={14} className="text-muted-foreground" />
                        ) : (
                          <Lock size={14} className="text-muted-foreground" />
                        )}
                        <span>{isPublic ? 'Public' : 'Private'}</span>
                      </div>
                      <Switch
                        checked={isPublic}
                        onCheckedChange={handleVisibilityChange}
                        disabled={pending || !shareInfo}
                        aria-label="Toggle public sharing"
                      />
                    </div>

                    {/* Link + copy */}
                    <div className="flex items-center gap-1.5">
                      <Input
                        readOnly
                        value={shareUrl}
                        onFocus={event => event.target.select()}
                        className="h-8 flex-1 text-xs"
                        aria-label="Share link"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 shrink-0 gap-1 px-2 text-xs"
                        onClick={handleCopy}
                      >
                        {copied ? <Check size={12} /> : <Copy size={12} />}
                        {copied ? 'Copied' : 'Copy'}
                      </Button>
                    </div>

                    {/* Private: share with specific users by email */}
                    {!isPublic && (
                      <div className="flex flex-col gap-2">
                        <p className="text-muted-foreground text-xs">
                          Only you and the people you add can open this link.
                        </p>
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="email"
                            value={email}
                            onChange={event => setEmail(event.target.value)}
                            onKeyDown={event => {
                              if (event.key === 'Enter') {
                                event.preventDefault()
                                handleAddUser()
                              }
                            }}
                            placeholder="Add user by email"
                            className="h-8 flex-1 text-xs"
                            aria-label="Add user by email"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 shrink-0 px-2 text-xs"
                            onClick={handleAddUser}
                            disabled={pending || !email.trim()}
                          >
                            Add
                          </Button>
                        </div>
                        {shareInfo && shareInfo.sharedUsers.length > 0 && (
                          <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto">
                            {shareInfo.sharedUsers.map(user => (
                              <li
                                key={user.id}
                                className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1 text-xs"
                              >
                                <span className="truncate">{user.email}</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveUser(user.id)}
                                  disabled={pending}
                                  aria-label={`Remove ${user.email}`}
                                  className="text-muted-foreground hover:text-destructive shrink-0 rounded-sm p-0.5"
                                >
                                  <X size={12} />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {!linkReady && (
              <div className="flex flex-col gap-2">
                <p className="text-muted-foreground text-xs">
                  Create a link to this chat. Keep it private and share it with
                  specific people, or make it public for anyone with the link.
                </p>
                <Button
                  size="sm"
                  className="w-full"
                  onClick={handleGetLink}
                  disabled={pending || !shareInfo}
                >
                  {pending ? <Spinner /> : 'Get Link'}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
