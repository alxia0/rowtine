// Portée par taille (spec 2026-12-18) : de l'import d'un fichier .rowtine au lecteur.
import { test, expect } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
import { completeOnboarding, openAddPatternSheet } from './helpers'

const MD = `---
rowtine: 1
title: Pull à variantes
sizes: S · M · L · XL · 2XL
---

## Empiècement pour les grandes tailles {body}

> {tailles L, XL, 2XL}

- Rang large 1
- Rang large 2

## Corps {body}

- Rang 1
`

test('une partie d’une autre taille est dépliée, repliable, sans case, et ne déborde pas à 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await completeOnboarding(page, { firstName: 'Alex', technique: 'knitting' })
  await page.goto('/library')
  await openAddPatternSheet(page)
  await page.locator('.pas__options .lib-import__input--rowtine').setInputFiles({
    name: 'variantes.rowtine',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'patron.md': strToU8(MD) })),
  })
  await page.getByRole('button', { name: 'Prévisualiser le patron' }).click()
  await expect(page).toHaveURL(/\/pattern\/\d+\/read$/)
  await expect(page.locator('.rsec__scope')).toHaveText('Tailles L, XL, 2XL')

  await page.goBack()
  await page.getByRole('button', { name: /Créer un projet/ }).click()
  await page.locator('#name').fill('Essai portée')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page).toHaveURL(/\/project\/\d+$/)
  await page.getByRole('button', { name: /Suivre le patron/ }).click()
  await page.locator('.szpill', { hasText: /^S$/ }).click()

  const out = page.locator('.rsec--out')
  await expect(out).toContainText('Réservée aux tailles L, XL, 2XL. Ne concerne pas ta taille (S).')
  await expect(out.locator('.rstep')).toHaveCount(2)
  const fold = out.getByRole('button', { name: /Replier la partie/ })
  const box = await fold.boundingBox()
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  await fold.click()
  await expect(out.locator('.rstep')).toHaveCount(0)
  // Mémorisé : quitter le lecteur, puis recharger l'app.
  await page.goBack()
  await page.getByRole('button', { name: /Suivre le patron/ }).click()
  await expect(out.locator('.rsec__fold')).toHaveAttribute('aria-expanded', 'false')
  await page.reload()
  await expect(out.locator('.rsec__fold')).toHaveAttribute('aria-expanded', 'false')
  await expect(out.locator('.rstep')).toHaveCount(0)
  await out.getByRole('button', { name: /Déplier la partie/ }).click()
  await expect(out.locator('.rstep')).toHaveCount(2)
  await expect(out.locator('.rcheck')).toHaveCount(0)
  await expect(page.locator('.rsec:not(.rsec--out) .rcheck')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await out.scrollIntoViewIfNeeded()
  await page.screenshot({ path: process.env.SHOT || 'test-results/section-scope.png' })
})
