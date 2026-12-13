// Le bouton « recadrer » de la visionneuse n'a pas de libellé visible (icône seule, nom donné par
// `aria-label`) : le guide ne doit donc pas dire d'appuyer sur « Recadrer la photo » comme sur un
// bouton écrit. Il le décrit par son dessin, comme il décrit déjà le bouton d'enregistrement
// (« le bouton à flèche vers le bas »), dans les 4 langues. Le message qui suit et son action
// « Annuler » restent cités tels qu'à l'écran.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// Les retours à la ligne du Markdown ne comptent pas : on compare le texte sur une seule ligne.
const lire = (f) => fs.readFileSync(path.join(ROOT, 'src/content/guide', f), 'utf-8').replace(/[ \n]+/g, ' ')
const libelles = (lang) => JSON.parse(fs.readFileSync(path.join(ROOT, 'src/i18n', `${lang}.json`), 'utf-8')).photo

const DESSIN = {
  fr: 'le bouton aux deux équerres',
  en: 'the button with the two crossed corners',
  es: 'el botón de las dos escuadras',
  de: 'die Schaltfläche mit den zwei Winkeln',
}

describe('guide : le bouton « recadrer » de la visionneuse est décrit par son dessin', () => {
  for (const lang of Object.keys(DESSIN)) {
    it(`${lang}.md : pas de libellé écrit inexistant, le dessin du bouton, le message inchangé`, () => {
      const md = lire(`${lang}.md`)
      const { cropPhoto, cropped } = libelles(lang)
      expect(md).not.toContain(`**${cropPhoto}**`)
      expect(md).toContain(DESSIN[lang])
      // Le message affiché après le recadrage reste cité mot pour mot.
      expect(md.replace(/ /g, ' ')).toContain(cropped)
    })
  }
})
