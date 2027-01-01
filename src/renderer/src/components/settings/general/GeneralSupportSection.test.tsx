// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { GeneralSupportStarAction } from './GeneralSupportSection'

const openUrl = vi.fn<(url: string) => Promise<void>>()

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  openUrl.mockReset()
  vi.stubGlobal('api', {
    gh: { checkOrcaStarred: vi.fn(async () => null) },
    shell: { openUrl }
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const starButton = (): HTMLButtonElement =>
  screen.getByRole('button', { name: 'Star Orca on GitHub' }) as HTMLButtonElement

it('restores the Star action when opening the GitHub page rejects', async () => {
  openUrl.mockRejectedValueOnce(new Error('openExternal failed'))
  render(<GeneralSupportStarAction />)

  await waitFor(() => expect(starButton().disabled).toBe(false))
  fireEvent.click(starButton())

  await waitFor(() => expect(openUrl).toHaveBeenCalledWith('https://github.com/stablyai/orca'))
  await waitFor(() => expect(starButton().disabled).toBe(false))

  fireEvent.click(starButton())
  await waitFor(() => expect(openUrl).toHaveBeenCalledTimes(2))
})
