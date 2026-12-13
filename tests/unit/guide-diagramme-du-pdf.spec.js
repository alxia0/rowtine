// Le guide présente le bouton « Ajouter un diagramme du PDF » (libellé lu dans les
// fichiers i18n, jamais recopié) et ne cite plus « Parcourir les fichiers » comme source
// des photos du patron : cette source a été retirée le 22/09/2026 (PhotoSourceSheet ne
// propose que galerie / appareil photo, plus « Depuis le PDF » quand le patron en a un).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')
const LANGS = ['fr', 'en', 'es', 'de']
const ANCIENNE_SOURCE = {
  fr: 'Parcourir les fichiers',
  en: 'Browse files',
  es: 'Buscar archivos',
  de: 'Dateien durchsuchen',
}
const ANCIEN_TITRE = {
  fr: 'trois portes',
  en: 'three doors',
  es: 'tres puertas',
  de: 'drei Türen',
}

// Espaces normalisés : le guide coupe ses lignes à la main, au milieu des libellés.
const guide = (l) =>
  readFileSync(resolve(root, `src/content/guide/${l}.md`), 'utf8').replace(/\s+/g, ' ')
const locale = (l) => JSON.parse(readFileSync(resolve(root, `src/i18n/${l}.json`), 'utf8'))

describe('guide : diagramme du PDF', () => {
  for (const l of LANGS) {
    it(`${l} : le libellé du bouton est cité tel quel`, () => {
      const label = locale(l).correction.pdfDiagramAdd
      expect(label).toBeTruthy()
      expect(guide(l)).toContain(`**${label}**`)
    })
    it(`${l} : l'ancienne source « fichiers » n'est plus présentée`, () => {
      expect(guide(l)).not.toContain(ANCIENNE_SOURCE[l])
    })
    it(`${l} : l'ancien mot du titre (« ${ANCIEN_TITRE[l]} ») a disparu du guide`, () => {
      expect(guide(l)).not.toContain(ANCIEN_TITRE[l])
    })
    it(`${l} : le libellé du bouton figure aussi dans le guide généré`, () => {
      const label = locale(l).correction.pdfDiagramAdd
      const gen = readFileSync(resolve(root, `src/generated/guide-content.${l}.json`), 'utf8')
      expect(gen).toContain(label)
      expect(gen).not.toContain(ANCIEN_TITRE[l])
    })
    it(`${l} : les deux vraies sources de la galerie sont citées`, () => {
      const loc = locale(l)
      const g = guide(l)
      expect(g).toContain(loc.patternExtras.addImagePdf)
      expect(g).toContain(loc.photo.cameraChoose)
      expect(g).toContain(loc.photo.cameraTake)
    })
  }
})
