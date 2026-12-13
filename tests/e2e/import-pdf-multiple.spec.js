// Parcours — import de PLUSIEURS PDF d'un coup (lot 1.5.2) : file d'attente, indicateur
// « Patron n sur N », bilan par fichier avec accès à chaque fiche, à 360 px de large.
// Fichiers : les fixtures du dépôt uniquement (Pull Sabai Test, vector-pattern, mini-patron.zip)
// et un PDF vide fabriqué ici (une page sans texte : refusé comme « scanné »).
import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { completeOnboarding, openAddPatternSheet } from './helpers'

// Plafond décidé par Julien le 30/11 : 5 fichiers. Écrit ICI en dur à dessein : le lire dans le
// code rendrait le test complice d'un plafond faux (une mutation 6 ou 20 restait verte).
const MAX_BATCH_FILES = 5
const fr = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../src/i18n/fr.json', import.meta.url)), 'utf8'))

const fixture = (name) => fs.readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)))

// PDF minimal à une page vide : aucun caractère, donc refusé comme « scanné » par le moteur.
function blankPdf() {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

// Captures de contrôle, hors dépôt : seulement si E2E_SHOTS_DIR est fourni.
async function shot(page, name) {
  const dir = process.env.E2E_SHOTS_DIR
  if (!dir) return
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true })
}

test.use({ viewport: { width: 360, height: 740 } })

test('plusieurs PDF : « Patron n sur N », puis un bilan par fichier et l’accès à chaque fiche', async ({ page }) => {
  test.setTimeout(240_000)
  await completeOnboarding(page, { firstName: 'Alex', technique: 'knitting' })
  await page.goto('/library')
  await openAddPatternSheet(page)
  await page.locator('.lib-import__input--pdf').setInputFiles([
    { name: 'pull-sabai.pdf', mimeType: 'application/pdf', buffer: fixture('Pull Sabai Test.pdf') },
    // Un 2e fichier LENT en 2e position : l'indicateur « Patron 2 sur 5 » dure assez pour être vu.
    { name: 'pull-sabai-bis.pdf', mimeType: 'application/pdf', buffer: fixture('Pull Sabai Test.pdf') },
    { name: 'page-vide.pdf', mimeType: 'application/pdf', buffer: blankPdf() },
    { name: 'vector-pattern.pdf', mimeType: 'application/pdf', buffer: fixture('vector-pattern.pdf') },
    { name: 'mini-patron.zip', mimeType: 'application/zip', buffer: fixture('mini-patron.zip') },
  ])
  await expect(page).toHaveURL(/\/import-batch$/)

  // Indicateur : le 1er fichier, puis le 2e (transitoire, d'où l'attente longue).
  const now = page.locator('[data-test="batch-now"]')
  await expect(now).toContainText('Patron 1 sur 5', { timeout: 60_000 })
  await expect(now).toContainText('pull-sabai.pdf')
  await shot(page, '01-patron-1-sur-5')
  // Vérifié à chaque image affichée (polling 'raf'), pas toutes les secondes : un état court
  // n'échappe pas à la vérification. Le fichier en 2e position est lent de toute façon.
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-test="batch-now"]')
      return !!el && el.textContent.includes('Patron 2 sur 5') && el.textContent.includes('pull-sabai-bis.pdf')
    },
    null,
    { polling: 'raf', timeout: 120_000 },
  )
  await shot(page, '02-patron-2-sur-5')

  // Bilan : 3 importés, le PDF vide refusé, l'archive laissée à l'import seul.
  const summary = page.locator('[data-test="batch-summary"]')
  await expect(summary).toBeVisible({ timeout: 180_000 })
  await expect(summary).toContainText("Bilan de l'import")
  await expect(summary).toContainText('3 patrons importés sur 5 fichiers')
  await expect(summary).toContainText('Relis le patron avant de commencer')
  const rows = page.locator('[data-test="batch-files"] li')
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(0)).toHaveAttribute('data-status', 'imported')
  await expect(rows.nth(1)).toHaveAttribute('data-status', 'imported')
  await expect(rows.nth(2)).toHaveAttribute('data-status', 'rejected')
  await expect(rows.nth(2)).toContainText('PDF scanné')
  await expect(rows.nth(3)).toHaveAttribute('data-status', 'imported')
  await expect(rows.nth(4)).toHaveAttribute('data-status', 'rejected')
  await expect(rows.nth(4)).toContainText('à importer seul')
  await shot(page, '03-bilan')

  // Rien ne déborde à 360 px.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)

  // Accès direct à la fiche, puis retour au bilan, toujours complet.
  await page.locator('[data-test="batch-open"]').nth(1).click()
  await expect(page).toHaveURL(/\/pattern\/\d+$/)
  await shot(page, '04-fiche-ouverte')
  await page.goBack()
  await expect(page).toHaveURL(/\/import-batch$/)
  await expect(page.locator('[data-test="batch-open"]')).toHaveCount(3)
})

// Plafond : au-delà de MAX_BATCH_FILES, les premiers seuls sont lus, le reste est noté.
test('plafond : 6 PDF choisis, les 5 premiers sont lus, le 6e est noté non traité et le message le dit', async ({ page }) => {
  test.setTimeout(120_000)
  const max = MAX_BATCH_FILES
  await completeOnboarding(page, { firstName: 'Alex', technique: 'knitting' })
  await page.goto('/library')
  await openAddPatternSheet(page)
  // Des PDF vides : refusés tout de suite (« scanné »), la file va vite.
  await page.locator('.lib-import__input--pdf').setInputFiles(
    Array.from({ length: max + 1 }, (_, i) => ({ name: `vide-${i + 1}.pdf`, mimeType: 'application/pdf', buffer: blankPdf() })),
  )
  await expect(page).toHaveURL(/\/import-batch$/)
  const summary = page.locator('[data-test="batch-summary"]')
  await expect(summary).toBeVisible({ timeout: 90_000 })
  const attendu = fr.importBatch.overLimit.replace('{chosen}', String(max + 1)).replaceAll('{max}', String(max))
  await expect(page.locator('[data-test="batch-over-limit"]')).toContainText(attendu)
  const rows = page.locator('[data-test="batch-files"] li')
  await expect(rows).toHaveCount(max + 1)
  for (let i = 0; i < max; i++) await expect(rows.nth(i)).toHaveAttribute('data-status', 'rejected')
  await expect(rows.nth(max)).toHaveAttribute('data-status', 'notProcessed')
  await expect(rows.nth(max)).toContainText(`vide-${max + 1}.pdf`)
})
