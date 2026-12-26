// Événements du calendrier — CRUD local, modèle : stores/tools.js.
// Un événement n'écrit jamais dans `activeDays` ni dans les sessions.
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db, plain } from '@/db/db'
import { createLoadGuard } from '@/stores/load-guard'
import { emptyEvent, validateEvent } from '@/utils/events'

// Refuse en levant une erreur dont `.reason` est un code de EVENT_INVALID (la vue le traduit).
function assertValid(event) {
  const check = validateEvent(event)
  if (!check.ok) throw Object.assign(new Error('invalid event'), { reason: check.reason })
}

export const useEventsStore = defineStore('events', () => {
  const events = ref([])
  const loaded = ref(false)
  const loadGuard = createLoadGuard()
  function load() {
    return loadGuard.run(async (isCurrent) => {
      const rows = await db.events.toArray()
      if (!isCurrent()) return
      rows.sort((a, b) => (a.startDay < b.startDay ? 1 : a.startDay > b.startDay ? -1 : b.id - a.id))
      events.value = rows
      loaded.value = true
    })
  }
  async function add(data) {
    const event = { ...emptyEvent(), ...plain(data) }
    event.title = String(event.title ?? '').trim()
    assertValid(event)
    delete event.id
    const id = await db.events.add(event)
    await load()
    return id
  }
  async function update(id, data) {
    const current = await db.events.get(Number(id))
    // Événement disparu entre-temps : ne rien écrire, sinon `put` le ressusciterait.
    if (!current) return false
    const event = { ...current, ...plain(data), id: Number(id) }
    event.title = String(event.title ?? '').trim()
    assertValid(event)
    await db.events.put(event)
    await load()
    return true
  }
  async function remove(id) {
    await db.events.delete(Number(id))
    await load()
  }
  return { events, loaded, load, add, update, remove }
})
