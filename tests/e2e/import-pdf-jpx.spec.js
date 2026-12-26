// Une image JPEG 2000 d'un PDF doit se retrouver dans la couverture : pdf.js la décode avec des
// fichiers servis par l'app (`pdfjs-wasm/`). Sans eux, la couverture sort blanche.
import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { completeOnboarding, openAddPatternSheet } from './helpers'

const FIXTURE = fileURLToPath(new URL('./fixtures/jpx-cover.pdf', import.meta.url))

test('la couverture d’un PDF à image JPEG 2000 montre l’image', async ({ page }) => {
  await completeOnboarding(page, { firstName: 'Alex', technique: 'knitting' })
  await page.goto('/library')
  await openAddPatternSheet(page)
  await page.locator('.lib-import__input[accept*="pdf"]').setInputFiles(FIXTURE)
  await page.getByRole('button', { name: 'Prévisualiser le patron' }).click({ timeout: 60_000 })
  await expect(page).toHaveURL(/\/pattern\/\d+\/read$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/pattern\/\d+$/)

  const cover = page.locator('.pphotos__img').first()
  await expect(cover).toBeVisible()
  // Part des pixels au rouge de l'image inventée : le texte noir sur blanc n'en produit aucun.
  const red = await cover.evaluate(async (img) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let n = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] < 90) n++
    return n / (data.length / 4)
  })
  expect(red).toBeGreaterThan(0.2)
})
