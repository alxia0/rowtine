import { describe, it, expect } from 'vitest'
import { itemsToLines } from '@/utils/pdf-import/lines'
import { decouperPage, lignesXY, pageToLines } from '@/utils/pdf-import/blocks'

const at = (str, x, y, h = 10, extra = {}) => ({ str, transform: [h, 0, 0, h, x, y], width: str.length * h * 0.5, height: h, fontName: 'f1', ...extra })
// Colonne de n lignes de prose (>= 12 caractères) depuis (x, y0), interligne 12 pt.
const colonne = (nom, x, y0, n) => Array.from({ length: n }, (_, k) => at(`${nom} ligne ${k + 1} du texte`, x, y0 - 12 * k))
const textes = (lines) => lines.map((l) => l.text)
const mots = (s) => (s.match(/[\p{L}\p{N}]+/gu) || []).sort()

const titre = at('Le titre du patron', 40, 760, 16)
const troisColonnes = () => [titre, ...colonne('Gauche', 40, 700, 8), ...colonne('Milieu', 220, 700, 8), ...colonne('Droite', 400, 700, 8)]
const attendu = (nom) => Array.from({ length: 8 }, (_, k) => `${nom} ligne ${k + 1} du texte`)

describe('blocks (découpage de base)', () => {
  it('page que le moteur ne lit pas en colonnes : pageToLines rend exactement itemsToLines', () => {
    // Protège : une page sans multiCol n'est jamais touchée, même quand le découpage la lirait autrement (préconditions).
    const items = [...colonne('Gauche', 40, 700, 10), ...colonne('Droite', 320, 700, 4)]
    expect(itemsToLines(items).some((l) => l.multiCol)).toBe(false)
    expect(lignesXY(items)).not.toEqual(itemsToLines(items))
    expect(pageToLines(items)).toEqual(itemsToLines(items))
  })

  it('trois colonnes sous un titre : titre, puis gauche, milieu, droite', () => {
    // Protège : l'ordre de lecture des blocs (haut en bas, gauche avant droite).
    expect(textes(lignesXY(troisColonnes()))).toEqual([
      'Le titre du patron', ...attendu('Gauche'), ...attendu('Milieu'), ...attendu('Droite'),
    ])
  })

  it('pageToLines découpe une page que le moteur lit en trois colonnes', () => {
    // Protège : le branchement sur multiCol (la précondition garde le test honnête).
    const items = troisColonnes()
    expect(itemsToLines(items).some((l) => l.multiCol)).toBe(true)
    expect(pageToLines(items)).toEqual(lignesXY(items))
  })

  it('pied de page pleine largeur lu en dernier', () => {
    // Protège : un pied de page ne s'intercale jamais dans une colonne.
    const pied = 'Pied de page du patron, page 3 sur 4, tous droits réservés'
    const out = textes(lignesXY([...troisColonnes(), at(pied, 40, 60)]))
    expect(out[out.length - 1]).toBe(pied)
    expect(out.slice(0, -1).some((t) => t === pied)).toBe(false)
  })

  it('tableau des tailles jamais coupé en colonnes', () => {
    // Protège : le test de prose (jetons courts, nombres) empêche de couper un tableau.
    const xs = [200, 260, 320, 380]
    const rangee = (nom, vals, y) => [at(nom, 40, y), ...vals.map((v, k) => at(v, xs[k], y))]
    const items = [
      ...rangee('Taille', ['S', 'M', 'L', 'XL'], 500),
      ...rangee('Tour de poitrine', ['84', '92', '100', '108'], 488),
      ...rangee('Longueur totale', ['84', '92', '100', '108'], 476),
      ...rangee('Longueur de manche', ['84', '92', '100', '108'], 464),
    ]
    expect(decouperPage(items)).toHaveLength(1)
    expect(lignesXY(items)).toEqual(itemsToLines(items))
  })

  it('un ornement de caractères de contrôle ne relie pas le titre aux colonnes', () => {
    // Protège : le fragment d'ornement ne compte pas dans la géométrie (sinon il fait pont sur la gouttière).
    const items = [titre, at('\u001f\u001e', 100, 722, 45), ...colonne('Gauche', 40, 700, 8), ...colonne('Droite', 170, 700, 8)]
    expect(decouperPage(items)[0].map((i) => i.str)).toEqual(['Le titre du patron'])
  })

  it('aucune perte de texte : un espace qui seul sépare deux mots reste avec eux', () => {
    // Protège : le fragment d'espace entre deux mots (écart de 4 pt, sous la gouttière de 5 pt et sous X_GAP = 18) est rattaché à son bloc, sinon les mots se collent.
    const rangee = (nom, x, y, k) => [at(`${nom} ligne ${k}`, x, y), at(' ', x + 70, y, 10, { width: 4 }), at('du texte suivi', x + 74, y)]
    const items = [titre]
    for (const [nom, x] of [['Gauche', 40], ['Milieu', 220], ['Droite', 400]]) {
      for (let k = 0; k < 8; k++) items.push(...rangee(nom, x, 700 - 12 * k, k + 1))
    }
    const sortie = textes(lignesXY(items))
    expect(sortie[1]).toBe('Gauche ligne 1 du texte suivi')
    expect(mots(sortie.join(' '))).toEqual(mots(items.map((i) => i.str).join(' ')))
  })

  it('texte vertical sans perte ni plantage', () => {
    // Protège : des fragments pivotés (transform[3] nul) ne cassent pas la géométrie.
    const verticaux = Array.from({ length: 5 }, (_, k) => ({ str: 'Répéter', transform: [0, 10, -10, 0, 380, 600 - 20 * k], width: 35, height: 10, fontName: 'f1' }))
    const items = [...troisColonnes(), ...verticaux]
    const sortie = textes(lignesXY(items)).join(' ')
    expect(mots(sortie)).toEqual(mots(items.map((i) => i.str).join(' ')))
  })

  it('fragments sans largeur ni hauteur', () => {
    // Protège : une boîte sans width/height (une par colonne et le titre) se lit comme avant, sans NaN qui fausserait les coupes.
    const items = troisColonnes().map((it, k) => ([0, 2, 11, 20].includes(k) ? { str: it.str, transform: it.transform, fontName: 'f1' } : it))
    const aplati = decouperPage(items).flat()
    expect(decouperPage(items).map((b) => b.length)).toEqual([1, 8, 8, 8])
    expect(aplati).toHaveLength(items.length)
    expect(new Set(aplati).size).toBe(items.length)
    expect(textes(lignesXY(items))).toEqual(['Le titre du patron', ...attendu('Gauche'), ...attendu('Milieu'), ...attendu('Droite')])
  })

  it('moins de 8 fragments utiles : sortie du moteur', () => {
    // Protège : sous le seuil (7 fragments utiles), aucun découpage, même sur deux colonnes qui se couperaient.
    const items = [...colonne('Gauche', 40, 700, 4), ...colonne('Droite', 320, 700, 3)]
    expect(lignesXY(items)).toEqual(itemsToLines(items))
  })

  it('page lourde découpée en moins de 3 s', () => {
    // Protège : le découpage reste praticable sur une très grande page.
    const items = [titre, ...colonne('Gauche', 40, 8000, 660), ...colonne('Milieu', 220, 8000, 660), ...colonne('Droite', 400, 8000, 660)]
    const t0 = performance.now()
    lignesXY(items)
    expect(performance.now() - t0).toBeLessThan(3000)
  })
})

describe('blocks (suite de colonne)', () => {
  const suite = (ys = [590, 578], extra = []) => [
    ...colonne('Gauche', 40, 700, 8), ...colonne('Droite', 220, 700, 5),
    at('Suite de la gauche, un', 40, ys[0]), at('Suite de la gauche, deux', 40, ys[1]), ...extra,
  ]
  const ordre = (items) => textes(lignesXY(items))
  const apresDroite = (out) => out.indexOf('Suite de la gauche, un') > out.indexOf('Droite ligne 5 du texte')

  it('une colonne qui continue sous un espace est lue avant la colonne voisine', () => {
    // Protège : la suite de la colonne gauche reste avec elle, avant la colonne droite.
    expect(ordre(suite())).toEqual([...attendu('Gauche'), 'Suite de la gauche, un', 'Suite de la gauche, deux', ...attendu('Droite').slice(0, 5)])
  })

  it('une suite trop éloignée ouvre un nouveau groupe', () => {
    // Protège : au-delà de 2 corps sous le bas du groupe, ce n'est plus une suite.
    expect(apresDroite(ordre(suite([560, 548])))).toBe(true)
  })

  it("une suite qui commence par un titre n'est pas une suite", () => {
    // Protège : un titre (grand corps, ou capitales) ouvre une nouvelle section.
    const grand = [...colonne('Gauche', 40, 700, 8), ...colonne('Droite', 220, 700, 5), at('Suite de la gauche, un', 40, 590, 14), at('Suite de la gauche, deux', 40, 574)]
    expect(apresDroite(ordre(grand))).toBe(true)
    const capitales = [...colonne('Gauche', 40, 700, 8), ...colonne('Droite', 220, 700, 5), at('MATÉRIEL ET FIL', 40, 590), at('Suite de la gauche, deux', 40, 578)]
    const out = ordre(capitales)
    expect(out.indexOf('MATÉRIEL ET FIL')).toBeGreaterThan(out.indexOf('Droite ligne 5 du texte'))
  })

  it("une suite qui refermerait la gouttière n'est pas prise", () => {
    // Protège : si la suite recouvre la gouttière (x1 = 219, il n'en reste qu'un point), le groupe n'est pas allongé.
    const items = [...colonne('Gauche', 40, 700, 8), ...colonne('Droite', 220, 700, 5), at('Suite qui déborde', 40, 590, 10, { width: 179 }), at('Suite de la gauche, deux', 40, 578)]
    const out = ordre(items)
    expect(out.indexOf('Suite qui déborde')).toBeGreaterThan(out.indexOf('Droite ligne 5 du texte'))
    // Sans la garde, le groupe n'a plus de couloir et la page entière tomberait en un seul bloc.
    expect(decouperPage(items).length).toBeGreaterThan(1)
  })

  it('une suite de chiffres ne fait pas perdre la gouttière', () => {
    // Protège : le groupe allongé garde son couloir même si la suite (des chiffres) n'est pas de la prose.
    const chiffres = [6, 5, 4, 3, 2, 1].map((n, k) => at(String(n), 330, 680 - 12 * k))
    const items = [at('Phrase de démonstration sans lien avec un patron.', 40, 700), at('GRILLE 2 MOTIF DE DÉMONSTRATION', 290, 700), ...chiffres]
    expect(textes(lignesXY(items)).some((t) => t.includes('patron.') && t.includes('GRILLE'))).toBe(false)
  })
})
