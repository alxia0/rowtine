// Le guide décrit l'état des outils par pictogrammes (lot 1.5.2) : plus l'ancien affichage écrit
// (« en cours : <projet> », « disponible » sur la ligne d'un kit), dans les 4 langues.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..', 'src/content/guide')
const lire = (f) => fs.readFileSync(path.join(DIR, f), 'utf-8')
const NB = ' '

// Ancien texte de la ligne d'un kit, par langue.
const ANCIEN = {
  'fr.md': [`dit «${NB}en cours${NB}: 4 mm (Bonnet)${NB}»`, `porte «${NB}en cours${NB}:${NB}»`],
  'en.md': ['says "in use: 4 mm (Hat)"', 'shows “in use:” followed'],
  'es.md': ['dice «en uso: 4 mm (Gorro)»', 'muestra «en uso:» seguido'],
  'de.md': ['zeigt die Zeile des Sets „in Gebrauch: 4 mm (Mütze)“', 'den Hinweis „in Gebrauch:“ mit dem Namen'],
}
// Mots propres au nouveau passage, par langue (coche, croix, demi-rond, flèches).
const NOUVEAU = {
  'fr.md': ['coche verte', 'croix rouge', 'demi-rond orange', 'deux flèches opposées', 'flèches en cercle'],
  'en.md': ['green tick', 'red cross', 'orange half circle', 'two opposite arrows', 'arrows in a circle'],
  'es.md': ['marca verde', 'cruz roja', 'semicírculo naranja', 'dos flechas opuestas', 'flechas en círculo'],
  'de.md': ['grüner Haken', 'rotes Kreuz', 'orangen Halbkreis', 'zwei gegenläufige Pfeile', 'Pfeile im Kreis'],
}

describe('guide : état des outils par pictogrammes', () => {
  it('es.md : le mot écrit est « dañado » comme dans l\'app, jamais « estropead… »', () => {
    expect(lire('es.md')).not.toContain('estropead')
    expect(lire('es.md')).toContain('perdido y dañado')
    expect(lire('es.md')).toContain('Perdida y dañada')
  })
  for (const f of Object.keys(ANCIEN)) {
    it(`${f} : plus l'ancien affichage écrit`, () => {
      const md = lire(f)
      for (const vieux of ANCIEN[f]) expect(md, vieux).not.toContain(vieux)
    })
    it(`${f} : décrit les cinq pictogrammes`, () => {
      const md = lire(f)
      for (const mot of NOUVEAU[f]) expect(md, mot).toContain(mot)
    })
  }
})
