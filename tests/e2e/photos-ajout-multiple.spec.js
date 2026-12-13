// Parcours : « Ajouter une photo » ajoute plusieurs photos d'un coup depuis la galerie, à 360 px.
// Le seam `window.__E2E_PHOTOS__` (photo.js, build de test) tient lieu de sélecteur de fichiers :
// les photos sont rendues telles quelles, sans fenêtre de recadrage.
import { test, expect } from '@playwright/test'
import { completeOnboarding, openDemoProjectFromHome } from './helpers'

test.use({ viewport: { width: 360, height: 740 } })

test('trois photos d’un coup : trois vignettes de plus, bilan, aucun recadrage', async ({ page }) => {
  await completeOnboarding(page, { firstName: 'Alex' })
  await openDemoProjectFromHome(page)
  await page.locator('#tab-photos').click()
  const before = await page.locator('.pthumb').count()
  await page.evaluate(() => {
    window.__E2E_PHOTOS__ = [0, 1, 2].map((n) => {
      const c = document.createElement('canvas')
      c.width = 120
      c.height = 120
      const g = c.getContext('2d')
      g.fillStyle = `hsl(${(n * 97) % 360} 55% 60%)`
      g.fillRect(0, 0, 120, 120)
      return c.toDataURL('image/jpeg', 0.8)
    })
  })
  await page.getByRole('button', { name: 'Ajouter une photo' }).click()
  await expect(page.locator('.pthumb')).toHaveCount(before + 3)
  await expect(page.getByText('3 photos ajoutées.')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('[data-test="photos-add"]')).toBeEnabled()
})

test('visionneuse : recadrer une photo après coup, puis « Annuler » la rétablit', async ({ page }) => {
  await completeOnboarding(page, { firstName: 'Alex' })
  await openDemoProjectFromHome(page)
  await page.locator('#tab-photos').click()
  await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 200
    c.height = 120
    const g = c.getContext('2d')
    g.fillStyle = 'hsl(200 55% 60%)'
    g.fillRect(0, 0, 200, 120)
    window.__E2E_PHOTOS__ = [c.toDataURL('image/jpeg', 0.8)]
  })
  await page.getByRole('button', { name: 'Ajouter une photo' }).click()
  await expect(page.getByText('1 photo ajoutée.')).toBeVisible()
  const thumb = page.locator('.pthumb__open').last()
  const srcOf = () => thumb.locator('img').first().getAttribute('src')
  const before = await srcOf()
  await thumb.click()
  await page.locator('[data-test="viewer-crop"]').click()
  // Le recadreur s'ouvre par-dessus la visionneuse ; son bouton de validation s'appelle « Recadrer ».
  await page.locator('.cr').getByRole('button', { name: 'Recadrer', exact: true }).click()
  await expect(page.locator('.cr')).toHaveCount(0)
  await expect(page.locator('.viewer')).toBeVisible()
  await page.locator('.viewer__close').click()
  await expect(page.locator('.viewer')).toHaveCount(0)
  await expect.poll(srcOf).not.toBe(before)
  await expect(page.locator('.snack__msg:visible')).toHaveText('Photo recadrée.')
  await page.locator('.snack__action:visible').click()
  await expect.poll(srcOf).toBe(before)
})
