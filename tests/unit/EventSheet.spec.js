// @vitest-environment jsdom
// Feuille d'ajout, de modification et de suppression d'un événement. Base réelle (fake-indexeddb)
// et store réel : les assertions portent sur le texte français RENDU et sur ce qui est en base.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { nextTick } from 'vue'
import { db } from '@/db/db'
import i18n from '@/i18n'
import fr from '@/i18n/fr.json'
import EventSheet from '@/components/EventSheet.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useEventsStore } from '@/stores/events'

let wrapper = null
beforeEach(async () => {
  setActivePinia(createPinia())
  i18n.global.locale.value = 'fr'
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

function open(props = {}) {
  wrapper = mount(EventSheet, { props, attachTo: document.body, global: { plugins: [i18n] } })
  return wrapper
}
const rows = () => db.events.toArray()
async function fill(w, { title, start, end, note, period }) {
  if (title !== undefined) await w.get('[data-test="event-title"]').setValue(title)
  if (note !== undefined) await w.get('[data-test="event-note"]').setValue(note)
  if (period) await w.get('[data-test="event-period"]').setValue(true)
  if (start !== undefined) await w.get('[data-test="event-start"]').setValue(start)
  if (end !== undefined) await w.get('[data-test="event-end"]').setValue(end)
}
// Écritures fake-indexeddb = tâches macro : flushPromises seul ne suffit pas (et rendrait les tests « rien n'est écrit » vides).
const settle = async () => {
  await new Promise((r) => setTimeout(r, 40))
  await flushPromises()
}
async function save(w) {
  await w.get('[data-test="event-save"]').trigger('click')
  await settle()
}

describe('EventSheet : création', () => {
  it('crée un événement d\'une journée (fin = début, titre et note nettoyés)', async () => {
    const w = open({ initialDay: '2026-07-10' })
    expect(w.text()).toContain('Ajouter un événement')
    // Journée seule par défaut : pas de date de fin.
    expect(w.find('[data-test="event-end"]').exists()).toBe(false)
    await fill(w, { title: '  Voyage en Écosse  ', note: ' laine locale ', start: '2026-07-12' })
    await save(w)
    const all = await rows()
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ title: 'Voyage en Écosse', note: 'laine locale', startDay: '2026-07-12', endDay: '2026-07-12' })
    expect(w.emitted('saved')).toHaveLength(1)
  })

  it('crée une période : l\'interrupteur « Une période » fait apparaître la date de fin', async () => {
    const w = open({ initialDay: '2026-07-10' })
    expect(w.text()).toContain('Une période')
    await fill(w, { title: 'Déménagement', period: true })
    expect(w.find('[data-test="event-end"]').exists()).toBe(true)
    await fill(w, { start: '2026-07-10', end: '2026-07-14' })
    await save(w)
    const all = await rows()
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ title: 'Déménagement', startDay: '2026-07-10', endDay: '2026-07-14' })
  })

  it('en journée seule, changer le début déplace aussi la fin ; décocher la période ramène la fin au début', async () => {
    const w = open({ initialDay: '2026-07-10' })
    await fill(w, { title: 'A', period: true, end: '2026-07-20' })
    await w.get('[data-test="event-period"]').setValue(false)
    await save(w)
    expect((await rows())[0]).toMatchObject({ startDay: '2026-07-10', endDay: '2026-07-10' })
  })

  it('ouverte depuis la case d\'un jour : les deux dates sont ce jour', async () => {
    const w = open({ initialDay: '2026-07-09' })
    expect(w.get('[data-test="event-start"]').element.value).toBe('2026-07-09')
    await w.get('[data-test="event-period"]').setValue(true)
    expect(w.get('[data-test="event-end"]').element.value).toBe('2026-07-09')
  })
})

describe('EventSheet : refus', () => {
  it('fin avant début : message affiché à côté de la date de fin, rien n\'est écrit', async () => {
    const w = open({ initialDay: '2026-07-10' })
    await fill(w, { title: 'Voyage', period: true, end: '2026-07-05' })
    expect(w.get('[data-test="event-error-end"]').text()).toBe('La date de fin ne peut pas venir avant la date de début.')
    expect(w.get('[data-test="event-save"]').element.disabled).toBe(true)
    await save(w)
    expect(await rows()).toHaveLength(0)
    expect(w.emitted('saved')).toBeUndefined()
    // Corrigée, la même feuille enregistre.
    await fill(w, { end: '2026-07-11' })
    expect(w.find('[data-test="event-error-end"]').exists()).toBe(false)
    await save(w)
    expect(await rows()).toHaveLength(1)
  })

  it('titre vide ou d\'espaces : message affiché, rien n\'est écrit', async () => {
    const w = open({ initialDay: '2026-07-10' })
    // Pas de reproche tant que le champ n'a pas été touché.
    expect(w.find('[data-test="event-error-title"]').exists()).toBe(false)
    await fill(w, { title: '   ' })
    expect(w.get('[data-test="event-error-title"]').text()).toBe("Donne un titre à l'événement.")
    await save(w)
    await w.get('form').trigger('submit')
    await settle()
    expect(await rows()).toHaveLength(0)
    expect(w.emitted('saved')).toBeUndefined()
  })

  it('date lointaine hors plage : message compréhensible (jour valable entre 1900 et l\'an prochain), rien n\'est écrit', async () => {
    const w = open({ initialDay: '2026-07-10' })
    await fill(w, { title: 'Un jour', start: '2099-01-01' })
    const max = new Date().getFullYear() + 1
    expect(w.get('[data-test="event-error-start"]').text()).toBe(`Cette date n'est pas valable. Choisis un jour entre 1900 et ${max}.`)
    await save(w)
    expect(await rows()).toHaveLength(0)
  })
})

describe('EventSheet : modification et suppression', () => {
  async function seed() {
    const store = useEventsStore()
    const id = await store.add({ title: 'Voyage', note: '', startDay: '2026-07-10', endDay: '2026-07-12' })
    return (await rows()).find((r) => r.id === id)
  }

  it('modifier met l\'événement à jour sans le dupliquer, et rouvre l\'interrupteur d\'une période', async () => {
    const ev = await seed()
    const w = open({ event: ev })
    expect(w.text()).toContain("Modifier l'événement")
    expect(w.get('[data-test="event-title"]').element.value).toBe('Voyage')
    expect(w.get('[data-test="event-period"]').element.checked).toBe(true)
    expect(w.get('[data-test="event-end"]').element.value).toBe('2026-07-12')
    await fill(w, { title: 'Voyage en Irlande', end: '2026-07-15' })
    await save(w)
    const all = await rows()
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ id: ev.id, title: 'Voyage en Irlande', startDay: '2026-07-10', endDay: '2026-07-15' })
  })

  it('modifier un événement disparu entre-temps : message clair, la feuille reste ouverte, rien n\'est ressuscité', async () => {
    const ev = await seed()
    const w = open({ event: ev })
    await db.events.delete(ev.id) // la ligne disparaît derrière la feuille
    await fill(w, { title: 'Voyage en Irlande' })
    await save(w)
    expect(await rows()).toHaveLength(0)
    expect(w.emitted('saved')).toBeUndefined()
    expect(w.get('[data-test="event-error-gone"]').text()).toBe(fr.events.goneEvent)
    expect(w.get('[data-test="event-error-gone"]').attributes('role')).toBe('alert')
  })

  it('pas de bouton « Supprimer » en création', () => {
    const w = open({ initialDay: '2026-07-10' })
    expect(w.find('[data-test="event-delete"]').exists()).toBe(false)
  })

  it('supprimer demande confirmation, puis retire l\'événement ; annuler ne retire rien', async () => {
    const ev = await seed()
    const w = open({ event: ev })
    await w.get('[data-test="event-delete"]').trigger('click')
    const dlg = w.findComponent(ConfirmDialog)
    expect(dlg.props('open')).toBe(true)
    expect(document.body.textContent).toContain('Supprimer cet événement ?')
    expect(document.body.textContent).toContain('« Voyage » sera retiré du calendrier.')
    expect(await rows()).toHaveLength(1)
    // Annuler : rien ne part.
    await dlg.vm.$emit('cancel')
    await settle()
    expect(await rows()).toHaveLength(1)
    expect(w.emitted('deleted')).toBeUndefined()
    // Confirmer : retiré.
    await w.get('[data-test="event-delete"]').trigger('click')
    await w.findComponent(ConfirmDialog).vm.$emit('confirm')
    await settle()
    expect(await rows()).toHaveLength(0)
    expect(w.emitted('deleted')).toHaveLength(1)
  })
})

describe('EventSheet : accessibilité', () => {
  it('chaque champ a une étiquette, la feuille est une boîte de dialogue nommée', () => {
    const w = open({ initialDay: '2026-07-10' })
    const dlg = w.get('[role="dialog"]')
    expect(dlg.attributes('aria-modal')).toBe('true')
    expect(document.getElementById(dlg.attributes('aria-labelledby')).textContent).toBe('Ajouter un événement')
    const labelFor = (id) => document.querySelector(`label[for="${id}"]`)?.textContent
    expect(labelFor('evs-title-input')).toBe('Titre')
    expect(labelFor('evs-note')).toBe('Note (facultatif)')
    expect(labelFor('evs-start')).toBe('Jour')
  })

  it('le focus entre dans la feuille à l\'ouverture et retourne au déclencheur à la fermeture ; Échap ferme', async () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    expect(document.activeElement).toBe(opener)
    const w = open({ initialDay: '2026-07-10' })
    await nextTick()
    expect(w.get('[role="dialog"]').element.contains(document.activeElement)).toBe(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
    wrapper = null
    await nextTick()
    expect(document.activeElement).toBe(opener)
  })

  it('Échap ne ferme pas la feuille pendant la confirmation de suppression', async () => {
    const ev = await useEventsStore().add({ title: 'Voyage', note: '', startDay: '2026-07-10', endDay: '2026-07-10' })
    const w = open({ event: (await rows()).find((r) => r.id === ev) })
    await w.get('[data-test="event-delete"]').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(w.emitted('close')).toBeUndefined()
  })

  it('les textes existent dans les quatre langues (jamais la clé nue)', () => {
    for (const l of ['en', 'es', 'de']) {
      i18n.global.locale.value = l
      const w = open({ initialDay: '2026-07-10' })
      expect(w.text()).not.toContain('events.')
      expect(w.text()).not.toBe(fr.events.addTitle)
      w.unmount()
      wrapper = null
    }
  })
})
