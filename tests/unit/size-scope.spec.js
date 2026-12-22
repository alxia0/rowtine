// Portée par taille, lecture d'un titre à l'import (spec 2026-12-18 §3.3). Un doute = aucune portée.
import { describe, it, expect } from 'vitest'
import { resolveSizeScope } from '@/utils/pdf-import/size-scope'

const CROISSANT = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL']
const NUM = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const scoped = (title, labels, sizes) =>
  expect(resolveSizeScope(title, labels), title).toEqual({ status: 'scoped', sizes })
const status = (title, labels, s) => expect(resolveSizeScope(title, labels).status, title).toBe(s)

describe('resolveSizeScope', () => {
  it('lit les titres du Croissant Sweater', () => {
    scoped('Size XS', CROISSANT, ['XS'])
    scoped('Sizes S and XL', CROISSANT, ['S', 'XL'])
    scoped('Sizes M and 2XL', CROISSANT, ['M', '2XL'])
    scoped('Size 4XL', CROISSANT, ['4XL'])
    scoped('Only sizes S, L, XL, 3XL and 5XL', CROISSANT, ['S', 'L', 'XL', '3XL', '5XL'])
    scoped('Sizes XL, 2XL, 3XL, 4XL and 5XL', CROISSANT, ['XL', '2XL', '3XL', '4XL', '5XL'])
  })

  it('développe une plage sur l’ordre des tailles du patron', () => {
    scoped('Sizes S-5XL', CROISSANT, CROISSANT.slice(1))
    scoped('Sizes S–L', CROISSANT, ['S', 'M', 'L'])
    scoped('Tailles S à L seulement', CROISSANT, ['S', 'M', 'L'])
    scoped('Sizes M to XL only:', CROISSANT, ['M', 'L', 'XL'])
    scoped('Größe S bis M', CROISSANT, ['S', 'M'])
  })

  it('toutes les tailles : aucune portée, sans alerte', () => {
    for (const t of ['All sizes', 'All sizes (1)', 'Toutes les tailles', 'Alle Größen', 'Todas las tallas', 'Alle maten', 'Sizes XS-5XL'])
      status(t, CROISSANT, 'all')
  })

  it('un titre qui ne parle pas d’une portée', () => {
    for (const t of ['Body', 'Sizes', 'Sizes:', 'Size chart', 'Taille des aiguilles', 'Tailles et mesures', 'Sizing', 'Sleeves for size M'])
      status(t, CROISSANT, 'none')
  })

  it('patron à taille unique : jamais de portée', () => {
    status('Size 1', ['Taille unique'], 'none')
  })

  it('titres français, avec le suffixe de dédoublonnage du moteur', () => {
    scoped('Taille 3 uniquement (2)', NUM, ['3'])
    scoped('Tailles 5, 6 et 7 seulement', NUM, ['5', '6', '7'])
    scoped('TAILLE 2-4 ans seulement', ['1', '2', '3', '4', '5'], ['2', '3', '4'])
    scoped('Taille 9 mois', ['3 mois', '6 mois', '9 mois', '12 mois'], ['9 mois'])
  })

  it('une parenthèse finale qui n’est pas un dédoublonnage reste une taille', () => {
    scoped('Tailles 1 (2)', NUM, ['1', '2'])
  })

  it('autres langues', () => {
    scoped('Tallas 1, 2 y 3', NUM, ['1', '2', '3'])
    scoped('Nur Größe 2 und 5', NUM, ['2', '5'])
    scoped('Maten S en M alleen', CROISSANT, ['S', 'M'])
    scoped('Taglie 1 e 2', NUM, ['1', '2'])
    scoped('Sizes 1 (5, 8, 9) only', NUM, ['1', '5', '8', '9'])
  })

  it('libellé composé : le titre entier d’abord', () => {
    scoped('Taille S-M uniquement', ['S-M', 'L-XL'], ['S-M'])
    scoped('Size 1 (S)', ['1 (S)', '2 (M)'], ['1 (S)'])
  })

  it('notation par position avec tirets (lucent-sweater)', () => {
    scoped('Sizes XS (-, -, -, -) (2XL, -, 4XL, 5XL) only', CROISSANT, ['XS', '2XL', '4XL', '5XL'])
    // Jeton à la mauvaise place, ou nombre de jetons différent : illisible.
    status('Sizes S (-, -, -, -) (2XL, -, 4XL, 5XL) only', CROISSANT, 'unresolved')
    status('Sizes XS (-, -) only', CROISSANT, 'unresolved')
    status('Size - (-, -, -, -) (-, -, -, -) only', CROISSANT, 'unresolved')
  })

  // Titres réels rencontrés pendant la mesure du corpus.
  it('un tiret espacé seul est une plage, pas une notation par position', () => {
    scoped('Size L – 5XL', CROISSANT, ['L', 'XL', '2XL', '3XL', '4XL', '5XL'])
  })

  it('le tiret devant « Only » ne compte pas comme une position', () => {
    scoped('Sizes - (2) 3 (-) 5 (6) - (8) – Only', NUM.slice(0, 8), ['2', '3', '5', '6', '8'])
    scoped('Sizes 1 (-) - (4) - (-) 7 (-) – Only', NUM.slice(0, 8), ['1', '4', '7'])
  })

  it('les espaces autour du tiret d’un libellé composé ne comptent pas', () => {
    scoped('Tailles (XS - S) (2XL – 4XL)', ['XS-S', 'M-XL', '2XL-4XL', '5XL'], ['XS-S', '2XL-4XL'])
    scoped('Size XS-S', ['XS - S', 'M'], ['XS - S'])
  })

  it('une mesure ou un mot entre parenthèses n’est pas une portée', () => {
    status('Taille 53 cm', ['50', '53', '56'], 'none')
    status('TAILLE (CEINTURE)', CROISSANT, 'none')
  })

  it('un seul jeton inconnu : aucune portée', () => {
    status('TAILLE S UNIQUEMENT', ['S-M', 'L-XL'], 'unresolved')
    status('Taille S à L seulement', ['S/M', 'L', 'XL/XXL'], 'unresolved')
    status('Taille 36/37 et 38/39', ['T1', 'T2', 'T3'], 'unresolved')
    status('Taille M / Enfant seulement', CROISSANT, 'unresolved')
    status('Sizes M and 6XL', CROISSANT, 'unresolved')
    status('Sizes M and 2XL – body increases', CROISSANT, 'unresolved')
    status('Size S: cast on 20 sts', CROISSANT, 'unresolved')
  })

  it('une unité qui désigne deux tailles : illisible', () => {
    status('Taille 3', ['3 mois', '3 ans'], 'unresolved')
  })

  it('rend les tailles dans l’ordre du patron, sans doublon', () => {
    scoped('Sizes XL, S and S', CROISSANT, ['S', 'XL'])
  })
})
