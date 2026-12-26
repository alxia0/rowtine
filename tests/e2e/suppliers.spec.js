// Fournisseurs (lot A) : de la saisie libre « Autre » dans une laine jusqu'à la suppression de
// la fiche, en passant par le sous-onglet « Fournisseurs » de Dépenses. Libellés français.
import { test, expect } from '@playwright/test'
import { completeOnboarding } from './helpers'
import { readYarns, readRows } from './helpers-seed-yarns'

test.beforeEach(async ({ page }) => {
  await completeOnboarding(page, { firstName: 'Alex', technique: 'knitting' })
})

// Même geste que project-yarn-brand-filter : la marque est un champ libre, la couleur une pastille.
async function ajouterLaine(page, marque, fournisseur) {
  await page.goto('/stash')
  await page.getByRole('button', { name: 'Ajouter une laine' }).click()
  await page.waitForURL('**/stash/new')
  await page.locator('#yarn-brand').selectOption('__other__')
  await page.locator('input[placeholder="Saisis la marque"]').fill(marque)
  await page.locator('.palette__sw[aria-label="moutarde"]').click()
  if (fournisseur.autre) {
    await page.locator('#yarn-supplier').selectOption('__other__')
    await page.locator('[data-test="supplier-custom"]').fill(fournisseur.autre)
  } else {
    await page.locator('#yarn-supplier').selectOption({ label: fournisseur.liste })
  }
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await page.waitForURL(/\/stash\/\d+$/)
}

async function ouvrirOngletFournisseurs(page) {
  await page.goto('/expenses')
  await page.locator('[data-test="expenses-tab-suppliers"]').click()
  await expect(page).toHaveURL(/onglet=fournisseurs/)
}

test('fournisseur : création par « Autre », fiche, réutilisation, suppression qui détache', async ({ page }) => {
  // 1. Première laine, fournisseur saisi librement.
  await ajouterLaine(page, 'Drops', { autre: 'Wollplatz' })

  // 2. Dépenses > Fournisseurs : une ligne, un élément lié.
  await ouvrirOngletFournisseurs(page)
  const rows = page.locator('[data-test^="supplier-row-"]')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Wollplatz')
  await expect(rows.first()).toContainText('1 laine')

  // 3. La fiche : on renseigne le site et on enregistre.
  await rows.first().click()
  await page.waitForURL(/\/suppliers\/\d+\/edit/)
  await page.locator('#supplier-name').waitFor()
  await expect(page.locator('#supplier-name')).toHaveValue('Wollplatz')
  await page.getByLabel('Site web').fill('wollplatz.de')
  await page.locator('[data-test="supplier-save"]').click()

  // 4. Retour sur l'onglet Fournisseurs, et le site est bien enregistré.
  await expect(page).toHaveURL(/\/expenses\?onglet=fournisseurs/)
  await expect(page.locator('[data-test="supplier-list"]')).toBeVisible()
  const sup = await readRows(page, 'suppliers')
  expect(sup).toHaveLength(1)
  expect(sup[0].website).toBe('wollplatz.de')

  // 5. Seconde laine : on CHOISIT Wollplatz dans la liste. Aucune fiche de plus, 2 laines liées.
  await ajouterLaine(page, 'Katia', { liste: 'Wollplatz' })
  await ouvrirOngletFournisseurs(page)
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('2 laines')

  // 6. Suppression depuis la fiche : le dialogue annonce les laines détachées.
  await rows.first().click()
  await page.waitForURL(/\/suppliers\/\d+\/edit/)
  await expect(page.locator('#supplier-name')).toHaveValue('Wollplatz')
  await page.locator('[data-test="supplier-delete"]').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('2 laines')
  await expect(dialog).toContainText('sans lien avec une fiche')
  await dialog.getByRole('button', { name: 'Supprimer' }).click()

  // 7. Retour sur la liste, vide ; les laines gardent le nom en texte, sans lien.
  await expect(page).toHaveURL(/\/expenses\?onglet=fournisseurs/)
  await expect(page.locator('[data-test="supplier-empty"]')).toBeVisible()
  await expect(rows).toHaveCount(0)
  let yarns = await readYarns(page)
  expect(yarns).toHaveLength(2)
  for (const y of yarns) {
    expect(y.supplierName).toBe('Wollplatz')
    expect(y.supplierId ?? null).toBeNull()
  }

  // 8. Le formulaire d'une laine montre le nom en texte (saisie « Autre » préremplie)...
  const id = yarns.find((y) => y.brand === 'Drops').id
  await page.goto(`/stash/${id}/edit`)
  await expect(page.locator('#yarn-supplier')).toHaveValue('__other__')
  await expect(page.locator('[data-test="supplier-custom"]')).toHaveValue('Wollplatz')

  // 9. ...et enregistrer en ne changeant que les notes ne recrée PAS la fiche (détaché reste détaché).
  await page.locator('#yarn-notes').fill('Commande de décembre')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await page.waitForURL(/\/stash\/\d+$/)
  yarns = await readYarns(page)
  const edited = yarns.find((y) => y.id === id)
  expect(edited.notes).toBe('Commande de décembre')
  expect(edited.supplierName).toBe('Wollplatz')
  expect(edited.supplierId ?? null).toBeNull()
  await ouvrirOngletFournisseurs(page)
  await expect(page.locator('[data-test="supplier-empty"]')).toBeVisible()
  await expect(rows).toHaveCount(0)
  expect(await readRows(page, 'suppliers')).toHaveLength(0)
})
