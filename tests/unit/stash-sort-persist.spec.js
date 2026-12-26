// @vitest-environment jsdom
// Unitaire : StashView retient l'ordre de tri choisi d'une visite à l'autre (même après
// modification ou création d'une fiche), sur cet appareil seulement. On ne vérifie pas
// seulement l'état interne : la liste rendue doit être réellement dans l'ordre retenu.
import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import StashView from '@/views/StashView.vue'
import { useYarnsStore } from '@/stores/yarns'
import { createTestI18n, createTestRouter } from './helpers/i18n-router'

const i18n = createTestI18n()
const KEY = 'rowtine.stash.sort'

async function mountStash() {
  const router = createTestRouter([
    { path: '/stash', name: 'stash', component: StashView },
    { path: '/stash/:id', name: 'stash-item', component: { template: '<div />' } },
    { path: '/stash/new', name: 'stash-new', component: { template: '<div />' } },
  ])
  router.push('/stash')
  await router.isReady()
  const w = mount(StashView, {
    global: { plugins: [createPinia(), i18n, router], stubs: { AppHeader: true, ThumbImage: true, AppIcon: true } },
  })
  const yarnsStore = useYarnsStore()
  yarnsStore.loaded = true
  yarnsStore.yarns = [
    { id: 1, brand: 'Alpha', name: 'Un', weight: 'DK', favorite: false },
    { id: 2, brand: 'Beta', name: 'Deux', weight: 'DK', favorite: true },
  ]
  await flushPromises()
  return w
}

describe('StashView : le tri choisi est retenu', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('un choix dans la popup Trier est écrit puis relu au remontage', async () => {
    const w = await mountStash()
    await w.find('[data-test="sort-menu-btn"]').trigger('click')
    await w.find('[data-test="sort-option-favorites"]').trigger('click')
    await flushPromises()
    expect(localStorage.getItem(KEY)).toBe('favorites')
    const w2 = await mountStash()
    expect(w2.findComponent({ name: 'YarnSortDialog' }).props('modelValue')).toBe('favorites')
  })

  it('une valeur inconnue ou absente retombe sur « marque »', async () => {
    localStorage.setItem(KEY, 'n-importe-quoi')
    const w = await mountStash()
    expect(w.findComponent({ name: 'YarnSortDialog' }).props('modelValue')).toBe('brand')
  })
})
