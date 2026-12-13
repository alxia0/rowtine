// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { useLandscape, LANDSCAPE_QUERY } from '@/composables/useLandscape'

const Host = defineComponent({
  setup: () => useLandscape(),
  template: '<div>{{ landscape }}</div>',
})

// Faux matchMedia pilotable (jsdom n'a pas matchMedia) : garde les écouteurs pour simuler
// une rotation, et espionne l'ajout et le retrait.
function fakeMatchMedia(matches) {
  const listeners = []
  const removeEventListener = vi.fn()
  window.matchMedia = vi.fn((q) => ({
    media: q,
    matches,
    addEventListener: (_, cb) => listeners.push(cb),
    removeEventListener,
  }))
  return { fire: (m) => listeners.forEach((cb) => cb({ matches: m })), removeEventListener }
}

// Variante ancienne WebView : seulement addListener / removeListener.
function fakeOldMatchMedia(matches) {
  const listeners = []
  const addListener = vi.fn((cb) => listeners.push(cb))
  const removeListener = vi.fn()
  window.matchMedia = vi.fn((q) => ({ media: q, matches, addListener, removeListener }))
  return { fire: (m) => listeners.forEach((cb) => cb({ matches: m })), addListener, removeListener }
}

const mm0 = window.matchMedia
afterEach(() => {
  if (mm0) window.matchMedia = mm0
  else delete window.matchMedia
})

describe('useLandscape', () => {
  it('interroge exactement (orientation: landscape)', () => {
    fakeMatchMedia(false)
    mount(Host)
    expect(LANDSCAPE_QUERY).toBe('(orientation: landscape)')
    expect(window.matchMedia).toHaveBeenCalledWith(LANDSCAPE_QUERY)
  })

  it('portrait : faux', () => {
    fakeMatchMedia(false)
    expect(mount(Host).text()).toBe('false')
  })

  it('paysage : vrai', () => {
    fakeMatchMedia(true)
    expect(mount(Host).text()).toBe('true')
  })

  it('suit une rotation sans remontage', async () => {
    const mm = fakeMatchMedia(false)
    const w = mount(Host)
    mm.fire(true)
    await w.vm.$nextTick()
    expect(w.text()).toBe('true')
    mm.fire(false)
    await w.vm.$nextTick()
    expect(w.text()).toBe('false')
  })

  it('repli addListener pour les WebView anciennes', async () => {
    const mm = fakeOldMatchMedia(false)
    const w = mount(Host)
    expect(mm.addListener).toHaveBeenCalledTimes(1)
    mm.fire(true)
    await w.vm.$nextTick()
    expect(w.text()).toBe('true')
  })

  it('retire l’écoute au démontage', () => {
    const mm = fakeMatchMedia(false)
    mount(Host).unmount()
    expect(mm.removeEventListener).toHaveBeenCalledTimes(1)
  })

  it('retire l’écoute au démontage (variante ancienne)', () => {
    const mm = fakeOldMatchMedia(false)
    mount(Host).unmount()
    expect(mm.removeListener).toHaveBeenCalledTimes(1)
  })

  it('sans matchMedia : faux, sans erreur', () => {
    delete window.matchMedia
    let w
    expect(() => { w = mount(Host) }).not.toThrow()
    expect(w.text()).toBe('false')
  })
})
