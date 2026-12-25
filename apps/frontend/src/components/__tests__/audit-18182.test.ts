import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useCountdown } from '@/practice/hooks/useTimer'
import {
  attachRepositoryForTest,
  hasPendingWrites,
  resetStoreForTest,
  retryPendingWrites,
  useAppStore,
} from '@/practice/store/useAppStore'
import { DEFAULT_SETTINGS, emptySnapshot, type Repository } from '@/practice/services/repository'
import { normalizeTutorSettings } from '@/practice/lib/tutor/config'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function makeRepo(overrides: Partial<Repository> = {}): Repository {
  return {
    driver: 'memory',
    location: 'test',
    load: vi.fn(async () => emptySnapshot()),
    saveSettings: vi.fn(async () => undefined),
    setLastCollection: vi.fn(async () => undefined),
    setPendingSession: vi.fn(async () => undefined),
    addBankSnapshot: vi.fn(async () => undefined),
    removeBankSnapshot: vi.fn(async () => undefined),
    clearBankSnapshots: vi.fn(async () => undefined),
    setFavorite: vi.fn(async () => undefined),
    clearFavorites: vi.fn(async () => undefined),
    recordWrong: vi.fn(async () => undefined),
    removeWrong: vi.fn(async () => undefined),
    clearWrongBook: vi.fn(async () => undefined),
    addHistory: vi.fn(async () => undefined),
    clearHistory: vi.fn(async () => undefined),
    upsertBank: vi.fn(async () => undefined),
    deleteBank: vi.fn(async () => undefined),
    addPaper: vi.fn(async () => undefined),
    removePaper: vi.fn(async () => undefined),
    resetProgress: vi.fn(async () => undefined),
    replaceAll: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    ...overrides,
  }
}

afterEach(() => {
  resetStoreForTest()
})

describe('practice store durability fixes', () => {
  it('drops failed favorite writes after clearFavorites so retry cannot resurrect data', async () => {
    const setFavorite = vi.fn(async () => {
      throw new Error('disk full')
    })
    const repo = makeRepo({ setFavorite })
    attachRepositoryForTest(repo)
    useAppStore.setState({ ...emptySnapshot(), hydration: 'ready' })

    useAppStore.getState().toggleFavorite('q-1')
    await tick()
    expect(hasPendingWrites()).toBe(true)

    await useAppStore.getState().clearFavorites()
    expect(hasPendingWrites()).toBe(false)
    const before = setFavorite.mock.calls.length
    expect(await retryPendingWrites()).toBe(true)
    expect(setFavorite.mock.calls.length).toBe(before)
  })

  it('keeps the local tutor API key when restoring a backup that stripped it', async () => {
    const repo = makeRepo()
    attachRepositoryForTest(repo)
    const localSettings = {
      ...DEFAULT_SETTINGS,
      tutor: normalizeTutorSettings({ ...DEFAULT_SETTINGS.tutor, apiKey: 'sk-local-secret' }),
    }
    useAppStore.setState({ ...emptySnapshot(), settings: localSettings, hydration: 'ready' })

    await useAppStore.getState().restoreBackup({
      settings: {
        ...DEFAULT_SETTINGS,
        tutor: normalizeTutorSettings({ ...DEFAULT_SETTINGS.tutor, apiKey: '' }),
      },
      favorites: [],
      wrongBook: {},
      history: [],
      daily: {},
      banks: [],
      papers: [],
    })

    expect(useAppStore.getState().settings.tutor?.apiKey).toBe('sk-local-secret')
  })

  it('clears pending session and failed writes when its bank is deleted', async () => {
    const repo = makeRepo()
    attachRepositoryForTest(repo)
    const pending = {
      id: 's1',
      mode: 'practice' as const,
      collectionId: 'bank-1',
      collectionTitle: '已删题库',
      questionIds: ['bank-1-q1'],
      answers: {},
      checkedIds: [],
      index: 0,
      startedAt: Date.now(),
      remainingSec: null,
      title: '已删题库',
    }
    useAppStore.setState({
      ...emptySnapshot(),
      hydration: 'ready',
      banks: [
        {
          id: 'bank-1',
          title: '已删题库',
          description: '',
          category: '',
          questions: [],
          importedAt: Date.now(),
          source: 'import',
        } as never,
      ],
      pendingSession: pending,
      lastCollectionId: 'bank-1',
    })

    await useAppStore.getState().removeBank('bank-1')
    await tick()

    expect(useAppStore.getState().pendingSession).toBeNull()
    expect(useAppStore.getState().lastCollectionId).toBeNull()
    expect(repo.setPendingSession).toHaveBeenCalledWith(null)
    expect(repo.setLastCollection).toHaveBeenCalledWith(null)
  })
  it('resumes a timed exam from the saved remaining seconds instead of a full limit', () => {
    const { result, unmount } = renderHook(() =>
      useCountdown(true, 1800, () => undefined, 90),
    )
    expect(result.current.remainingSec).toBe(90)
    expect(result.current.remaining).not.toBe('30:00')
    unmount()
  })
})
