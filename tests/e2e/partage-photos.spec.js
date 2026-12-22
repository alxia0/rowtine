// Parcours — enregistrer sur le téléphone le badge et les photos d'un projet (lot 1.5.2,
// intent du 29/11) : mode « Sélectionner » de l'onglet Photos, barre du bas, progression au-delà
// de cinq images, confirmation, à 360 px de large.
// Le web n'a pas de pont SAF : le seam `window.__E2E_PARTAGE__` (backup-service.js, build de
// test seulement) fournit un stockage en mémoire, relu ici pour vérifier les noms écrits.
// Ce que voit la galerie d'un vrai téléphone ne se vérifie que sur appareil.
import { test, expect } from '@playwright/test'
import path from 'node:path'
import { completeOnboarding, openDemoProjectFromHome } from './helpers'

// Captures de contrôle, hors dépôt : seulement si E2E_SHOTS_DIR est fourni.
async function shot(page, name) {
  const dir = process.env.E2E_SHOTS_DIR
  if (!dir) return
  await page.screenshot({ path: path.join(dir, `${name}.png`) })
}

test.use({ viewport: { width: 360, height: 740 } })

// Photos de test fabriquées dans la page : un aplat de couleur par photo, en JPEG.
async function addPhotos(page, count) {
  for (let i = 0; i < count; i++) {
    await page.evaluate((n) => {
      const c = document.createElement('canvas')
      c.width = 120
      c.height = 120
      const g = c.getContext('2d')
      g.fillStyle = `hsl(${(n * 47) % 360} 55% 60%)`
      g.fillRect(0, 0, 120, 120)
      window.__E2E_PHOTO__ = c.toDataURL('image/jpeg', 0.8)
    }, i)
    const before = await page.locator('.pthumb').count()
    await page.getByRole('button', { name: 'Ajouter une photo' }).click()
    await expect(page.locator('.pthumb')).toHaveCount(before + 1)
  }
}

// Vrai si l'élément est réellement au premier plan à son centre (pas recouvert par une couche
// plus haute) : `toBeVisible` ne le dit pas, un message dessiné SOUS la visionneuse ou sous la
// barre du bas passe ce contrôle-là.
async function expectOnTop(locator) {
  await expect(locator).toBeVisible()
  // Attendre la fin de l'animation d'entrée (opacité/translation).
  await locator.page().waitForTimeout(400)
  const onTop = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return !!hit && (el === hit || el.contains(hit))
  })
  expect(onTop).toBe(true)
}

// La barre du bas (`.chrono-dock`) a un fond peint mais `pointer-events: none` hors de ses
// boutons : `elementFromPoint` la traverse, alors qu'elle RECOUVRE à l'œil un message dessiné
// dessous. Le message doit donc soit vivre DANS cette barre, soit ne pas la chevaucher.
async function expectNotUnderDock(page, snack) {
  const ok = await snack.evaluate((el) => {
    const dock = document.querySelector('.chrono-dock')
    if (!dock || dock.contains(el)) return true
    const a = el.getBoundingClientRect()
    const b = dock.getBoundingClientRect()
    return a.bottom <= b.top || a.top >= b.bottom
  })
  expect(ok).toBe(true)
}

// Version souple, pour la confirmation qui suit la fermeture de la sélection (décision de
// Julien du 13/12/2026) : le message peut passer quelques secondes sur la pastille du chrono
// revenue, à condition d'être peint DEVANT la barre (z-index plus haut), jamais dessous.
async function expectAboveDock(page, snack) {
  const ok = await snack.evaluate((el) => {
    const dock = document.querySelector('.chrono-dock')
    if (!dock || dock.contains(el)) return true
    const a = el.getBoundingClientRect()
    const b = dock.getBoundingClientRect()
    if (a.bottom <= b.top || a.top >= b.bottom) return true
    const z = (n) => Number.parseInt(getComputedStyle(n).zIndex, 10) || 0
    return z(el) > z(dock)
  })
  expect(ok).toBe(true)
}

async function partageNames(page) {
  return page.evaluate(async () => (await window.__E2E_PARTAGE_STORAGE__.readdir('Partage')).map((e) => e.name).sort())
}

test.beforeEach(async ({ page }) => {
  await completeOnboarding(page, { firstName: 'Alex' })
  await page.evaluate(() => {
    window.__E2E_PARTAGE__ = true
  })
  await openDemoProjectFromHome(page)
  await page.locator('#tab-photos').click()
})

test('sélection de photos : coche, tout sélectionner, enregistrement avec progression et confirmation', async ({ page }) => {
  await addPhotos(page, 7)
  const total = await page.locator('.pthumb').count()
  await shot(page, '01-photos-avant-selection')

  await page.locator('[data-test="photos-select"]').click()
  // En mode sélection : plus de suppression ni de couverture, une case par vignette.
  await expect(page.locator('.pthumb__del')).toHaveCount(0)
  const cases = page.getByRole('checkbox', { name: /Sélectionner la photo/ })
  await expect(cases).toHaveCount(total)
  const save = page.locator('[data-test="photos-save-to-phone"]')
  await expect(save).toBeDisabled()
  await expect(save).toHaveText(/Enregistrer sur le téléphone \(0\)/)

  await cases.nth(1).click()
  await cases.nth(3).click()
  await expect(cases.nth(1)).toHaveAttribute('aria-checked', 'true')
  await expect(save).toHaveText(/\(2\)/)
  await shot(page, '02-selection-deux-photos')

  // La barre tient dans la largeur, au-dessus du bas de l'écran.
  const bar = await page.locator('[data-test="photos-save-bar"]').boundingBox()
  expect(bar.x).toBeGreaterThanOrEqual(0)
  expect(bar.x + bar.width).toBeLessThanOrEqual(360)
  expect(bar.y + bar.height).toBeLessThanOrEqual(740)

  await page.locator('[data-test="photos-select-all"]').click()
  await expect(save).toHaveText(new RegExp(`\\(${total}\\)`))
  await expect(page.locator('[data-test="photos-select-all"]')).toHaveText('Tout désélectionner')

  // Plus de cinq images : la progression s'affiche pendant l'enregistrement.
  await page.evaluate(() => {
    window.__E2E_PARTAGE_DELAY__ = 250
  })
  await save.click()
  const progress = page.locator('[data-test="photos-save-progress"]')
  await expect(progress).toBeVisible()
  await expect(progress).toContainText(`sur ${total}`)
  await shot(page, '03-progression')

  await expectOnTop(page.getByText(`${total} photos enregistrées dans Rowtine/Partage`))
  await expectAboveDock(page, page.locator('.snack', { hasText: 'photos enregistrées' }))
  await shot(page, '04-confirmation')
  // Réussite : la sélection se referme.
  await expect(page.locator('[data-test="photos-save-bar"]')).toHaveCount(0)
  const names = await partageNames(page)
  expect(names).toHaveLength(total)
  // Nom au contenu (empreinte), une image différente par fichier.
  for (const n of names) expect(n).toMatch(/^bonnet-torsade-photo-[0-9a-f]{8}\.jpg$/)
})

test('une seule photo : progression visible dès la première image ; une photo seule depuis la visionneuse', async ({ page }) => {
  await addPhotos(page, 1)
  await page.locator('[data-test="photos-select"]').click()
  await page.getByRole('checkbox', { name: /Sélectionner la photo/ }).first().click()
  await page.evaluate(() => {
    window.__E2E_PARTAGE_DELAY__ = 250
  })
  await page.locator('[data-test="photos-save-to-phone"]').click()
  await expect(page.locator('[data-test="photos-save-progress"]')).toContainText('sur 1')
  await expect(page.getByText('1 photo enregistrée dans Rowtine/Partage')).toBeVisible()

  // Visionneuse : bouton « Enregistrer la photo sur le téléphone ».
  await page.locator('.pthumb__open').last().click()
  const viewerSave = page.getByRole('button', { name: 'Enregistrer la photo sur le téléphone' })
  await expect(viewerSave).toBeVisible()
  await viewerSave.click()
  // Le bouton grisé ne disait rien pendant l'écriture : la progression se lit aussi ici.
  await expect(page.locator('[data-test="viewer-save-progress"]')).toContainText('sur 1')
  // Au-dessus de la couche sombre de la visionneuse, pas dessous.
  await expectOnTop(page.locator('.viewer').getByText('1 photo enregistrée dans Rowtine/Partage'))
  await shot(page, '05-visionneuse')
})

test('accès au dossier perdu : message et action « Choisir le dossier »', async ({ page }) => {
  await addPhotos(page, 1)
  await page.evaluate(() => {
    window.__E2E_PARTAGE__ = 'permission'
  })
  await page.locator('[data-test="photos-select"]').click()
  await page.getByRole('checkbox', { name: /Sélectionner la photo/ }).first().click()
  await page.locator('[data-test="photos-save-to-phone"]').click()
  // Message et action AU-DESSUS de la barre « Enregistrer sur le téléphone », action cliquable.
  await expectOnTop(page.getByText(/n'est plus accessible/))
  await expectNotUnderDock(page, page.locator('.snack', { hasText: /n'est plus accessible/ }))
  const choose = page.getByRole('button', { name: 'Choisir le dossier' })
  await expectOnTop(choose)
  await shot(page, '06-acces-perdu')
  // Clic réel (Playwright refuse un élément recouvert) : il referme le message.
  await choose.click({ timeout: 2000 })
  await expect(choose).toHaveCount(0)
  // La sélection reste ouverte : rien n'a été enregistré.
  await expect(page.locator('[data-test="photos-save-bar"]')).toBeVisible()
})

test('badge : « Enregistrer sur le téléphone » à côté de « Partager », dans les quatre langues à 360 px', async ({ page }) => {
  await page.locator('#tab-stats').click()
  await page.locator('[data-test="open-badge-composer"]').click()
  const save = page.locator('[data-test="badge-save-to-phone"]')
  await expect(save).toBeVisible()
  await expect(page.locator('[data-test="badge-share"]')).toBeVisible()
  await shot(page, '07-badge-composeur')
  for (const [key, label] of Object.entries({
    fr: 'Enregistrer sur le téléphone',
    en: 'Save to phone',
    es: 'Guardar en el teléfono',
    de: 'Auf dem Telefon speichern',
  })) {
    // Largeur du libellé de chaque langue, mesurée dans le vrai bouton.
    const fits = await save.evaluate((el, text) => {
      const span = el.querySelector('span')
      const old = span.textContent
      span.textContent = text
      const r = el.getBoundingClientRect()
      const ok = r.left >= 0 && r.right <= window.innerWidth && el.scrollWidth <= el.clientWidth + 1
      span.textContent = old
      return ok
    }, label)
    expect(fits, key).toBe(true)
  }
  // Pas de chevauchement avec « Partager ».
  const a = await page.locator('[data-test="badge-share"]').boundingBox()
  const b = await save.boundingBox()
  expect(b.y).toBeGreaterThanOrEqual(a.y + a.height)

  await save.click()
  await expect(page.getByText('Badge enregistré dans Rowtine/Partage')).toBeVisible()
  await shot(page, '08-badge-enregistre')
  expect(await partageNames(page)).toEqual(['badge-bonnet-torsade.jpg'])
})
