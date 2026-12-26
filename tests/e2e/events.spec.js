// Événements du calendrier : de l'ajout d'une période de 3 jours dans Statistiques jusqu'à la
// suppression, en passant par les bandes de la grille, la page d'un projet dont la période
// recoupe l'événement, et la modification du titre. Garde centrale : un événement n'est JAMAIS
// un jour de travail, donc la tuile « Jours actifs » est identique au début et à la fin.
// Libellés français. Semis des séances : `seedHeatmapSessions` (4 séances, 1 à 4 jours en arrière,
// sur le projet 1 : sa vie va de la 1re séance à aujourd'hui, donc elle recoupe l'événement).
import { test, expect } from '@playwright/test'
import { completeOnboarding, seedHeatmapSessions } from './helpers'

// Touche une case à bande : le détail du jour liste l'événement, dont le bouton ouvre la feuille.
async function ouvrirEvenementDuJour(page) {
  // Un second appui sur la case déjà marquée l'efface : on ne touche que si la liste est fermée.
  if (!(await page.locator('[data-test="heat-event-list"]').isVisible())) {
    await page.locator('.hm__cell', { has: page.locator('[data-test="heat-event"]') }).first().click()
  }
  await page.locator('[data-test="heat-event-list"] button').first().click()
  await expect(page.locator('[data-test="event-sheet"]')).toBeVisible()
}

test('événement de 3 jours : bandes, projet, titre, suppression, jours actifs inchangés', async ({ page }) => {
  await completeOnboarding(page, { firstName: 'Alex', technique: 'knitting' })
  await seedHeatmapSessions(page)
  await page.goto('/stats')

  const joursActifs = page.locator('[data-stat="activeDays"] .stat__v')
  await expect(joursActifs).toContainText('4')
  const avant = (await joursActifs.innerText()).trim()
  await expect(page.locator('[data-test="heat-event"]')).toHaveCount(0)

  // Jours calculés dans le navigateur (même fuseau que l'app) : aujourd'hui moins 2, et aujourd'hui.
  const [debut, fin] = await page.evaluate(() => {
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const a = new Date(); a.setDate(a.getDate() - 2)
    return [ymd(a), ymd(new Date())]
  })

  // 1. Ajouter une période de 3 jours depuis le bouton toujours visible.
  await page.locator('[data-test="stats-add-event"]').click()
  const feuille = page.locator('[data-test="event-sheet"]')
  await expect(feuille).toBeVisible()
  await page.locator('[data-test="event-title"]').fill('Vacances')
  await page.locator('[data-test="event-period"]').check()
  await page.locator('[data-test="event-start"]').fill(debut)
  await page.locator('[data-test="event-end"]').fill(fin)
  await page.locator('[data-test="event-save"]').click()
  await expect(feuille).toHaveCount(0)

  // 2. Trois cases portent une bande ; la liste « Tes événements » est permanente,
  //    même avec de l'activité (un seul élément ici).
  await expect(page.locator('[data-test="heat-event"]')).toHaveCount(3)
  await expect(page.locator('[data-test="stats-event-item"]')).toHaveCount(1)
  await expect(joursActifs).toHaveText(avant)

  // 3. La page du projet 1 (sa vie recoupe l'événement) montre les mêmes bandes.
  await page.goto('/project/1')
  await page.getByRole('tab', { name: 'Stats' }).click()
  await expect(page.locator('[data-test="heat-event"]')).toHaveCount(3)

  // 4. Modifier le titre depuis la liste de Statistiques.
  await page.goto('/stats')
  await ouvrirEvenementDuJour(page)
  await expect(page.locator('[data-test="event-title"]')).toHaveValue('Vacances')
  await page.locator('[data-test="event-title"]').fill('Congés')
  await page.locator('[data-test="event-save"]').click()
  await expect(page.locator('[data-test="event-sheet"]')).toHaveCount(0)
  await expect(page.locator('[data-test="heat-event-list"]')).toContainText('Congés')
  await expect(page.locator('[data-test="heat-event"]')).toHaveCount(3)

  // 5. Supprimer avec confirmation : les bandes et la liste disparaissent.
  await ouvrirEvenementDuJour(page)
  await page.locator('[data-test="event-delete"]').click()
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(page.locator('[data-test="event-sheet"]')).toHaveCount(0)
  await expect(page.locator('[data-test="heat-event"]')).toHaveCount(0)

  // 6. Jours actifs : strictement la valeur du début, un événement n'ayant jamais compté.
  await expect(joursActifs).toHaveText(avant)
})
