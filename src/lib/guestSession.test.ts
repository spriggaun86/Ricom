import { beforeEach, describe, expect, it } from 'vitest'
import { GUEST_STRATEGIES_KEY, GUEST_TESTS_KEY, clearGuestData, loadGuestList, saveGuestList } from './guestSession'

type Item = { id: string }
const normalize = (value: unknown): Item | null =>
  value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string' ? { id: (value as Item).id } : null

const store = new Map<string, string>()
const install = (storage: unknown) => { (globalThis as { sessionStorage?: unknown }).sessionStorage = storage }
const workingStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, value) },
  removeItem: (key: string) => { store.delete(key) },
}
const blockedStorage = {
  getItem: () => { throw new Error('blocked') },
  setItem: () => { throw new Error('quota exceeded') },
  removeItem: () => { throw new Error('blocked') },
}

describe('guest session storage', () => {
  beforeEach(() => { store.clear(); install(workingStorage) })

  it('returns an empty list when nothing is stored', () => {
    expect(loadGuestList('k', normalize)).toEqual([])
  })
  it('round-trips a saved list', () => {
    expect(saveGuestList('k', [{ id: 'a' }, { id: 'b' }])).toBe(true)
    expect(loadGuestList('k', normalize)).toEqual([{ id: 'a' }, { id: 'b' }])
  })
  it('removes the key when saving an empty list', () => {
    saveGuestList('k', [{ id: 'a' }])
    expect(saveGuestList('k', [])).toBe(true)
    expect(store.has('k')).toBe(false)
  })
  it('keeps only the newest entries up to the cap', () => {
    saveGuestList('k', [{ id: '1' }, { id: '2' }, { id: '3' }], 2)
    expect(loadGuestList('k', normalize)).toEqual([{ id: '1' }, { id: '2' }])
  })
  it('ignores corrupt JSON and non-array data', () => {
    store.set('k', '{not json')
    expect(loadGuestList('k', normalize)).toEqual([])
    store.set('k', '{"id":"a"}')
    expect(loadGuestList('k', normalize)).toEqual([])
  })
  it('drops entries the validator rejects', () => {
    store.set('k', '[{"id":"a"},{"x":1},5,null,"text"]')
    expect(loadGuestList('k', normalize)).toEqual([{ id: 'a' }])
  })
  it('clears both guest keys', () => {
    store.set(GUEST_TESTS_KEY, '[]')
    store.set(GUEST_STRATEGIES_KEY, '[]')
    clearGuestData()
    expect(store.size).toBe(0)
  })
  it('never throws when storage is blocked or full', () => {
    install(blockedStorage)
    expect(loadGuestList('k', normalize)).toEqual([])
    expect(saveGuestList('k', [{ id: 'a' }])).toBe(false)
    expect(() => clearGuestData()).not.toThrow()
  })
})
