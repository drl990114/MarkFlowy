import { expect, it, vi } from 'vitest'
import { createCapricornHeadingsApi } from './capricornHeadingNumbering'
import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'

function createSession(batchNumbering?: true) {
  const headings = {
    batchNumbering,
    applyNumbering: vi.fn(() => ({ complete: true, hasHeadings: true })),
    removeNumbering: vi.fn(() => ({ complete: false, hasHeadings: true })),
    getNumbering: vi.fn(() => ({ complete: false, hasHeadings: false })),
    getAll: vi.fn(() => []),
  }
  const execute = vi.fn((command: (controller: { flush: () => void }) => void) =>
    command({ flush: vi.fn() }),
  )
  const session = {
    headings,
    execute,
    getUiState: () => ({ mode: 'edit', readOnly: false }),
  } as unknown as CapricornRuntimeSession
  return { session, headings, execute }
}

it('uses runtime batch numbering directly even when legacy commands are available', () => {
  const { session, headings, execute } = createSession(true)
  const api = createCapricornHeadingsApi(session)
  expect(api).toBe(headings)
  expect(api.applyNumbering()).toEqual({ complete: true, hasHeadings: true })
  expect(api.removeNumbering()).toEqual({ complete: false, hasHeadings: true })
  expect(execute).not.toHaveBeenCalled()
  expect(headings.getAll).not.toHaveBeenCalled()
})

it('retains the batch bridge for a pinned runtime without batch numbering', () => {
  const { session, headings, execute } = createSession()
  const api = createCapricornHeadingsApi(session)
  api.applyNumbering()
  api.removeNumbering()
  expect(execute).toHaveBeenCalledTimes(2)
  expect(headings.getAll).toHaveBeenCalledTimes(2)
  expect(headings.applyNumbering).not.toHaveBeenCalled()
  expect(headings.removeNumbering).not.toHaveBeenCalled()
})
