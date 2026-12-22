// @vitest-environment jsdom
// Unitaire — StashView : câblage bout en bout du 7e critère « État » du menu Filtrer
// (Task 5 du plan « refonte stock laine, fiche/navigation »). yarn-filter-usage.spec.js
// couvre déjà le matcher pur ; ce test-ci vérifie que le menu Filtrer, une fois ouvert,
// propose bien « État » et qu'un choix dedans réduit réellement les cartes rendues dans
// `.ylist` — pas seulement l'état interne `filters`.
import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import fr from '@/i18n/fr.json'
import StashView from '@/views/StashView.vue'
import { useYarnsStore } from '@/stores/yarns'
import { useProjectsStore } from '@/stores/projects'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

const i18n = createTestI18n()

function makeRouter() {
  return createTestRouter([
    { path: '/stash', name: 'stash', component: StashView },
    { path: '/stash/:id', name: 'stash-item', component: { template: '<div />' } },
    { path: '/stash/new', name: 'stash-new', component: { template: '<div />' } },
  ])
}

describe('StashView — menu Filtrer, critère État', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('choisir « Réservée » ne laisse que la carte réservée dans .ylist', async () => {
    const router = makeRouter()
    router.push('/stash')
    await router.isReady()
    const w = mount(StashView, {
      global: { plugins: [createPinia(), i18n, router], stubs: { AppHeader: true, ThumbImage: true, AppIcon: true } },
    })

    const yarnsStore = useYarnsStore()
    const projectsStore = useProjectsStore()
    // Projet en cours (statut != 'done') : la laine 2 reste donc « réservée », pas « utilisée ».
    projectsStore.projects = [{ id: 1, status: 'in_progress' }]
    projectsStore.loaded = true
    yarnsStore.yarns = [
      { id: 1, brand: 'Libre', colorName: 'Bleu', composition: [], quantity: 2 },
      { id: 2, brand: 'Reservee', colorName: 'Vert', composition: [], quantity: 2, reservations: { 1: 1 }, consumed: {} },
    ]
    yarnsStore.loaded = true
    await flushPromises()

    // Les deux cartes sont là avant filtrage.
    expect(w.findAll('.ylist .ycard').length).toBe(2)

    await w.find('[data-test="filter-menu-btn"]').trigger('click')
    await flushPromises()
    await w.find('[data-test="filter-crit-usage"]').trigger('click')
    await flushPromises()
    const options = w.findAll('[data-test="filter-option"]')
    // R6 (même règle que poids/couleur/composition) : seuls les états RÉELLEMENT présents
    // dans le stock apparaissent, dans l'ordre fixe libre → réservée — ni « utilisée » ni
    // « partiellement utilisée » (absents du stock seedé ci-dessus).
    const labels = options.map((o) => o.text())
    expect(labels).toEqual([fr.yarn.usage.free, fr.yarn.usage.reserved])
    const reservedOption = options.find((o) => o.text() === fr.yarn.usage.reserved)
    await reservedOption.trigger('click')
    await flushPromises()

    const cards = w.findAll('.ylist .ycard')
    expect(cards.length).toBe(1)
    expect(cards[0].text()).toContain('Reservee')
  })
})

describe('StashView — favorites et note : critères Filtrer et tri', () => {
  beforeEach(() => setActivePinia(createPinia()))

  async function mountStash(yarns) {
    const router = makeRouter()
    router.push('/stash')
    await router.isReady()
    const w = mount(StashView, {
      global: { plugins: [createPinia(), i18n, router], stubs: { AppHeader: true, ThumbImage: true, AppIcon: true } },
    })
    const yarnsStore = useYarnsStore()
    useProjectsStore().loaded = true
    yarnsStore.yarns = yarns
    yarnsStore.loaded = true
    await flushPromises()
    return w
  }

  const stock = () => [
    { id: 1, brand: 'Alpha', colorName: 'Bleu', composition: [], quantity: 1 },
    { id: 2, brand: 'Zeta', colorName: 'Vert', composition: [], quantity: 1, favorite: true },
  ]

  it('« Favorites uniquement » ne laisse que la carte favorite', async () => {
    const w = await mountStash(stock())
    expect(w.findAll('.ylist .ycard').length).toBe(2)
    await w.find('[data-test="filter-menu-btn"]').trigger('click')
    await flushPromises()
    await w.find('[data-test="filter-crit-favorite"]').trigger('click')
    await flushPromises()
    const options = w.findAll('[data-test="filter-option"]')
    expect(options.map((o) => o.text())).toEqual([fr.yarn.filterFavoriteOnly])
    await options[0].trigger('click')
    await flushPromises()
    const cards = w.findAll('.ylist .ycard')
    expect(cards.length).toBe(1)
    expect(cards[0].text()).toContain('Zeta')
    expect(w.find('[data-test="filter-badge"]').text()).toBe('1')
  })

  it('sans aucune laine favorite, le critère n’est pas proposé', async () => {
    const w = await mountStash([{ id: 1, brand: 'Alpha', composition: [], quantity: 1 }])
    await w.find('[data-test="filter-menu-btn"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-test="filter-crit-usage"]').exists()).toBe(true)
    expect(w.find('[data-test="filter-crit-favorite"]').exists()).toBe(false)
  })

  it('le tri « Favorites d’abord » met la favorite en tête de liste', async () => {
    const w = await mountStash(stock())
    // Tri par défaut (marque) : Alpha avant Zeta.
    expect(w.findAll('.ylist .ycard')[0].text()).toContain('Alpha')
    await w.find('[data-test="sort-menu-btn"]').trigger('click')
    await flushPromises()
    await w.find('[data-test="sort-option-favorites"]').trigger('click')
    await flushPromises()
    const cards = w.findAll('.ylist .ycard')
    expect(cards[0].text()).toContain('Zeta')
    expect(cards[1].text()).toContain('Alpha')
  })

  const notees = () => [
    { id: 1, brand: 'Alpha', colorName: 'Bleu', composition: [], quantity: 1 },
    { id: 2, brand: 'Beta', colorName: 'Noir', composition: [], quantity: 1, rating: 2 },
    { id: 3, brand: 'Zeta', colorName: 'Vert', composition: [], quantity: 1, rating: 4 },
  ]

  it('critère « Note » : libellés, cartes réduites et badge', async () => {
    const w = await mountStash(notees())
    await w.find('[data-test="filter-menu-btn"]').trigger('click')
    await flushPromises()
    await w.find('[data-test="filter-crit-rating"]').trigger('click')
    await flushPromises()
    const options = w.findAll('[data-test="filter-option"]')
    const { t } = i18n.global
    expect(options.map((o) => o.text())).toEqual([
      ...[1, 2, 3, 4].map((n) => t('yarn.filterRatingMin', n)),
      t('yarn.filterRatingMax'),
    ])
    expect(options[0].text()).toBe('1 étoile et plus')
    expect(options[1].text()).toBe('2 étoiles et plus')
    await options[2].trigger('click')
    await flushPromises()
    const cards = w.findAll('.ylist .ycard')
    expect(cards.length).toBe(1)
    expect(cards[0].text()).toContain('Zeta')
    expect(w.find('[data-test="filter-badge"]').text()).toBe('1')
  })

  it('sans aucune laine notée, le critère « Note » n’est pas proposé', async () => {
    const w = await mountStash([{ id: 1, brand: 'Alpha', composition: [], quantity: 1 }])
    await w.find('[data-test="filter-menu-btn"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-test="filter-crit-usage"]').exists()).toBe(true)
    expect(w.find('[data-test="filter-crit-rating"]').exists()).toBe(false)
  })

  it('filtre actif : le critère reste proposé après la perte de la dernière note, et se réinitialise', async () => {
    const w = await mountStash(notees())
    await w.find('[data-test="filter-menu-btn"]').trigger('click')
    await flushPromises()
    await w.find('[data-test="filter-crit-rating"]').trigger('click')
    await flushPromises()
    await w.findAll('[data-test="filter-option"]')[0].trigger('click')
    await flushPromises()
    useYarnsStore().yarns = [{ id: 1, brand: 'Alpha', composition: [], quantity: 1 }]
    await flushPromises()
    expect(w.find('[data-test="filter-crit-rating"]').exists()).toBe(true)
    await w.find('[data-test="filter-reset"]').trigger('click')
    await flushPromises()
    expect(w.findAll('.ylist .ycard').length).toBe(1)
    expect(w.find('[data-test="filter-badge"]').exists()).toBe(false)
  })

  it('le tri « Mieux notées d’abord » met la mieux notée en tête de liste', async () => {
    const w = await mountStash(notees())
    await w.find('[data-test="sort-menu-btn"]').trigger('click')
    await flushPromises()
    await w.find('[data-test="sort-option-rating"]').trigger('click')
    await flushPromises()
    const cards = w.findAll('.ylist .ycard')
    expect(cards.map((c) => c.text().match(/Alpha|Beta|Zeta/)[0])).toEqual(['Zeta', 'Beta', 'Alpha'])
  })
})
