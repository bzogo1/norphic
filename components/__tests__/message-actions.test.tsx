import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { saveNote } from '@/lib/actions/notes'

import { MessageActions } from '../message-actions'

vi.mock('@/lib/actions/notes', () => ({
  saveNote: vi.fn()
}))

vi.mock('../library/library-context', () => ({
  useLibrary: () => ({
    openLibrary: vi.fn(),
    upsertCachedNote: vi.fn()
  })
}))

describe('MessageActions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('renders the save control in the same action group as copy', () => {
    const { container } = render(
      <MessageActions
        message="Answer"
        messageId="save-group-1"
        status="ready"
        visible
      />
    )

    const saveButton = screen.getByRole('button', {
      name: 'Save to library'
    })
    const copyButton = container
      .querySelector('.tabler-icon-copy')
      ?.closest('button')

    expect(copyButton).toBeTruthy()
    expect(saveButton.parentElement).toBe(copyButton?.parentElement)
  })

  test('does not render the save control when the library is unavailable', () => {
    render(
      <MessageActions
        message="Answer"
        messageId="save-unavailable-1"
        libraryAvailable={false}
        status="ready"
        visible
      />
    )

    expect(
      screen.queryByRole('button', { name: 'Save to library' })
    ).not.toBeInTheDocument()
  })

  test('does not render the save control for a local guest', () => {
    render(
      <MessageActions
        message="Answer"
        messageId="save-local-guest-1"
        isGuest
        status="ready"
        visible
      />
    )

    expect(
      screen.queryByRole('button', { name: 'Save to library' })
    ).not.toBeInTheDocument()
  })

  test('opens the auth dialog for a cloud guest', () => {
    render(
      <MessageActions
        message="Answer"
        messageId="save-cloud-guest-1"
        isGuest
        isCloudDeployment
        status="ready"
        visible
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save to library' }))

    expect(
      screen.getByRole('heading', { name: 'Save notes to your library' })
    ).toBeInTheDocument()
    expect(saveNote).not.toHaveBeenCalled()
  })

  test('saves the message from the save control', async () => {
    vi.mocked(saveNote).mockResolvedValue({ success: true })
    render(
      <MessageActions
        message="Answer"
        messageId="save-message-1"
        chatId="chat-1"
        status="ready"
        visible
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save to library' }))

    await waitFor(() => {
      expect(saveNote).toHaveBeenCalledWith({
        content: 'Answer',
        chatId: 'chat-1',
        sourceMessageId: 'save-message-1'
      })
    })
  })
})
