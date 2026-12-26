// @vitest-environment jsdom
// tests/unit/events.store.spec.js
import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { db } from '@/db/db'
import { useEventsStore } from '@/stores/events'
import { EVENT_INVALID } from '@/utils/events'

beforeEach(async () => {
  setActivePinia(createPinia())
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

async function refus(promise) {
  try {
    await promise
  } catch (e) {
    return e
  }
  return null
}

describe('store événements', () => {
  it('ajoute, charge et trie par début décroissant puis id décroissant', async () => {
    const store = useEventsStore()
    const a = await store.add({ title: 'A', startDay: '2026-12-01', endDay: '2026-12-02' })
    const b = await store.add({ title: 'B', startDay: '2026-12-20', endDay: '2026-12-21' })
    const c = await store.add({ title: 'C', startDay: '2026-12-01', endDay: '2026-12-05' })
    expect(store.loaded).toBe(true)
    expect(store.events.map((e) => e.id)).toEqual([b, c, a])
    expect(store.events[0]).toMatchObject({ title: 'B', note: '' })
  })

  it('rogne le titre à l\'ajout et à la mise à jour', async () => {
    const store = useEventsStore()
    const id = await store.add({ title: '  Voyage  ', startDay: '2026-12-01', endDay: '2026-12-02' })
    expect((await db.events.get(id)).title).toBe('Voyage')
    await store.update(id, { title: '  Camp  ' })
    expect((await db.events.get(id)).title).toBe('Camp')
  })

  it('refuse un événement invalide en levant une erreur codée, sans rien écrire', async () => {
    const store = useEventsStore()
    const base = { title: 'X', startDay: '2026-12-10', endDay: '2026-12-12' }
    expect((await refus(store.add({ ...base, title: '   ' }))).reason).toBe(EVENT_INVALID.TITLE)
    expect((await refus(store.add({ ...base, endDay: '2026-12-09' }))).reason).toBe(EVENT_INVALID.ORDER)
    expect((await refus(store.add({ ...base, startDay: '1800-01-01' }))).reason).toBe(EVENT_INVALID.DAY)
    expect(await db.events.count()).toBe(0)
  })

  it('refuse une mise à jour invalide sans toucher la ligne', async () => {
    const store = useEventsStore()
    const id = await store.add({ title: 'X', startDay: '2026-12-10', endDay: '2026-12-12' })
    expect((await refus(store.update(id, { endDay: '2026-12-01' }))).reason).toBe('order')
    expect((await refus(store.update(id, { title: ' ' }))).reason).toBe('title')
    expect(await db.events.get(id)).toMatchObject({ title: 'X', startDay: '2026-12-10', endDay: '2026-12-12' })
  })

  it('met à jour un événement existant', async () => {
    const store = useEventsStore()
    const id = await store.add({ title: 'X', startDay: '2026-12-10', endDay: '2026-12-12' })
    await store.update(id, { endDay: '2026-12-15', note: 'au chaud' })
    expect(store.events[0]).toMatchObject({ id, endDay: '2026-12-15', note: 'au chaud', title: 'X' })
  })

  it('update d\'un id inconnu : ne ressuscite rien', async () => {
    const store = useEventsStore()
    await store.update(999, { title: 'Fantôme', startDay: '2026-12-10', endDay: '2026-12-12' })
    expect(await db.events.count()).toBe(0)
  })

  it('supprime', async () => {
    const store = useEventsStore()
    const id = await store.add({ title: 'X', startDay: '2026-12-10', endDay: '2026-12-12' })
    await store.remove(id)
    expect(store.events).toEqual([])
    expect(await db.events.count()).toBe(0)
  })

  it('n\'écrit jamais dans activeDays ni sessions', async () => {
    const store = useEventsStore()
    await store.add({ title: 'X', startDay: '2026-12-10', endDay: '2026-12-12' })
    expect(await db.activeDays.count()).toBe(0)
    expect(await db.sessions.count()).toBe(0)
  })
})
