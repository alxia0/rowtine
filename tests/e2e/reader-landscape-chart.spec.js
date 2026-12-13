// Largeur de la carte du diagramme suivi dans le fil du lecteur, selon la taille d'écran.
// Caractérisation posée AVANT le chantier « paysage » : elle fige l'état actuel, pour que le
// diff du chantier ne touche que les lignes en paysage et montre de lui-même que le portrait
// n'a pas bougé.
import { test, expect } from '@playwright/test'
import { completeOnboarding, openDemoReaderWithChart, attendreFinFondu } from './helpers'

async function monter(page, width, height) {
  await page.setViewportSize({ width, height })
  await completeOnboarding(page, { firstName: 'Alex' })
  await openDemoReaderWithChart(page)
  await attendreFinFondu(page)
}

async function mesurer(page) {
  return page.evaluate(() => {
    const larg = (sel) => {
      const el = document.querySelector(sel)
      return el ? el.getBoundingClientRect().width : null
    }
    const carte = document.querySelector('#rchart-corps')
    return {
      card: larg('#rchart-corps'),
      cardLeft: carte ? carte.getBoundingClientRect().left : null,
      step: carte?.closest('.rsec')?.querySelector('.rstep')?.getBoundingClientRect().width ?? null,
      head: larg('.rhdr'),
      over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
}

test.describe('largeur de la carte du diagramme dans le fil', () => {
  test('téléphone portrait 393×727 : la carte suit la colonne', async ({ page }) => {
    await monter(page, 393, 727)
    const m = await mesurer(page)
    expect(m.card).toBeCloseTo(393 - 32, 0)
    expect(m.step).toBeCloseTo(m.card, 0)
    expect(m.over).toBeLessThanOrEqual(0)
  })

  test('tablette portrait 768×1024 : la carte reste à 688', async ({ page }) => {
    await monter(page, 768, 1024)
    const m = await mesurer(page)
    expect(m.card).toBeCloseTo(688, 0)
    expect(m.head).toBeCloseTo(720, 0)
    expect(m.over).toBeLessThanOrEqual(0)
  })

  test('téléphone paysage 844×390 : la carte prend toute la largeur, le reste ne bouge pas', async ({ page }) => {
    await monter(page, 844, 390)
    const m = await mesurer(page)
    expect(m.card).toBeCloseTo(844 - 32, 0)
    expect(m.cardLeft).toBeCloseTo(16, 0)
    expect(m.step).toBeCloseTo(688, 0)
    expect(m.head).toBeCloseTo(720, 0)
    expect(m.over).toBeLessThanOrEqual(0)
  })

  test('téléphone paysage 844×390 : la page défile au-delà du diagramme', async ({ page }) => {
    await monter(page, 844, 390)
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(page.locator('.actionbar')).toBeVisible()
    // Le cadre défilant du diagramme ne bloque pas la page : après défilement, le bas de la
    // dernière section est dans l'écran (échoue si la page ne peut plus défiler).
    const bas = await page.evaluate(() => {
      const secs = document.querySelectorAll('.rsec')
      return { bottom: secs[secs.length - 1].getBoundingClientRect().bottom, h: window.innerHeight }
    })
    expect(bas.bottom).toBeLessThanOrEqual(bas.h)
  })

  test('tablette paysage 1024×768, volet décroché : la carte prend la largeur', async ({ page }) => {
    await monter(page, 1024, 768)
    await expect(page.locator('.rpane')).toBeVisible()
    await page.locator('.rchart-unpin').click()
    await expect(page.locator('.rpane')).toHaveCount(0)
    const m = await mesurer(page)
    expect(m.card).toBeCloseTo(1024 - 32, 0)
    expect(m.over).toBeLessThanOrEqual(0)
  })

  test('téléphone paysage 915×412 : pas de volet', async ({ page }) => {
    await monter(page, 915, 412)
    await expect(page.locator('.rpane')).toHaveCount(0)
    const m = await mesurer(page)
    // 915 px de large franchit le palier de 900 px : colonne de 840 (en-tête), mais la carte
    // prend toute la largeur en paysage hors deux volets (915 - 32).
    expect(m.card).toBeCloseTo(915 - 32, 0)
    expect(m.head).toBeCloseTo(840, 0)
    expect(m.over).toBeLessThanOrEqual(0)
  })
})
