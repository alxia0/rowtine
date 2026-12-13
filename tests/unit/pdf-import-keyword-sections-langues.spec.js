// Les paragraphes « Pointe : ... », « Talón: ... », « Ferse: ... » ouvrent des sections de
// travail cochables, comme « Toe: » en anglais (chantier B3). Fixtures synthetiques, meme
// geometrie que pdf-import-keyword-sections.spec.js (Boot Socks : taille 11,04, interligne
// 12,36, blanc de paragraphe 24,7).
import { describe, it, expect } from 'vitest'
import { segmentSections } from '@/utils/pdf-import/segment'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'

const SIZE = 11.04
const PITCH = 12.36
const PARA = 24.7

const wrap = (text) => {
  const out = []
  let rest = text
  while (rest.length > 80) {
    let cut = rest.lastIndexOf(' ', 80)
    if (cut < 50) cut = 80
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut).trimStart()
  }
  out.push(rest)
  return out
}
const page = (entries, size = SIZE) => {
  let y = 780
  const lines = []
  entries.forEach(([text, gap, bold = false], i) => {
    wrap(text).forEach((t, j) => {
      if (i > 0 || j > 0) y -= j === 0 ? gap : PITCH
      lines.push({ text: t, size, bold, y, parts: [{ x: 36, text: t }] })
    })
  })
  return lines
}
const cover = () => [
  { text: 'SOCKS', size: 24, bold: true, y: 780, parts: [{ x: 36, text: 'SOCKS' }] },
]
const pagesOf = (entries) => [cover(), page(entries)]
const titles = (secs) => secs.map((s) => s.title)

const KINDS = ['pointe', 'pied', 'talon', 'jambe', 'bordure']
const LANGS = {
  fr: {
    words: ['Pointe :', 'Pied :', 'Talon :', 'Jambe :', 'Bord-côte :'],
    intro: 'Une paire de chaussettes tricotées de la pointe vers la jambe, avec un talon simple et un bord-côte souple pour finir.',
    body: ' Tricoter en rond toutes les mailles en gardant le même nombre de mailles sur chaque aiguille du début à la fin.',
    row: 'Rang un - Tricoter une maille, glisser une maille et la passer par-dessus la maille tricotée.',
  },
  es: {
    words: ['Puntera:', 'Pie:', 'Talón:', 'Caña:', 'Puño:'],
    intro: 'Un par de calcetines tejidos desde la puntera hasta la caña, con un talón sencillo y un puño elástico al final del todo.',
    body: ' Tejer en redondo todos los puntos manteniendo el mismo número de puntos en cada aguja desde el principio hasta el final.',
    row: 'Vuelta uno - Tejer un punto, deslizar un punto y pasarlo por encima del punto tejido.',
  },
  de: {
    words: ['Spitze:', 'Fuß:', 'Ferse:', 'Schaft:', 'Bündchen:'],
    intro: 'Ein Paar Socken, von der Spitze bis zum Schaft gestrickt, mit einer einfachen Ferse und einem dehnbaren Bündchen am Ende.',
    body: ' In Runden alle Maschen stricken und dabei auf jeder Nadel die gleiche Anzahl Maschen behalten, vom Anfang bis zum Ende.',
    row: 'Runde eins - Eine Masche stricken, eine Masche abheben und über die gestrickte Masche ziehen.',
  },
}
const bare = (w) => w.replace(/\s*:$/, '')

const fixture = (lang, { words = LANGS[lang].words, firstGap = PARA } = {}) => {
  const L = LANGS[lang]
  const entries = [[L.intro, PARA]]
  words.forEach((w, i) => {
    entries.push([w + L.body, i === 0 ? firstGap : PARA])
    entries.push([L.row, PITCH])
  })
  return entries
}

describe.each(['fr', 'es', 'de'])('sections ouvertes par Mot : (%s)', (lang) => {
  const L = LANGS[lang]
  const names = L.words.map(bare)

  it("ouvre les cinq parties dans l'ordre, avec le bon kind", () => {
    const secs = segmentSections(pagesOf(fixture(lang)))
    expect(titles(secs).filter((t) => names.includes(t))).toEqual(names)
    names.forEach((n, i) => expect(secs.find((s) => s.title === n).kind).toBe(KINDS[i]))
  })

  it("la ligne d'ouverture reste verbatim", () => {
    const secs = segmentSections(pagesOf(fixture(lang)))
    const first = secs.find((s) => s.title === names[0])
    expect(first.lines[0].text).toBe(wrap(L.words[0] + L.body)[0])
  })

  it('chaque partie a des etapes cochables et aucune note', () => {
    const { reader } = buildReaderFromPages(pagesOf(fixture(lang)))
    for (const n of names) {
      const sec = reader.sections.find((s) => s.title === n)
      expect(sec, n).toBeTruthy()
      expect(sec.steps.filter((st) => !st.note).length, n).toBeGreaterThanOrEqual(1)
      expect(sec.steps.filter((st) => st.note).length, n).toBe(0)
    }
  })

  it("la presentation garde l'introduction", () => {
    const { reader } = buildReaderFromPages(pagesOf(fixture(lang)))
    expect(JSON.stringify(reader.sections[0])).toContain(L.intro.slice(0, 30))
  })
})

describe('Mot : ne change rien quand il ne doit pas ouvrir (fr)', () => {
  it('Pointe : colle a la ligne precedente, pas de section', () => {
    const secs = segmentSections(pagesOf(fixture('fr', { firstGap: PITCH })))
    expect(titles(secs)).not.toContain('Pointe')
  })

  it("Côtes : n'ouvre rien", () => {
    const words = ['Pointe :', 'Pied :', 'Talon :', 'Jambe :', 'Côtes :']
    const t = titles(segmentSections(pagesOf(fixture('fr', { words }))))
    expect(t).not.toContain('Côtes')
    expect(t).not.toContain('Bord-côte')
  })

  it('Pointe : dans un bloc de reference (Fournitures) : pas de section', () => {
    const e = [
      ['Une paire de chaussettes tricotées de la pointe vers la jambe, avec un talon simple, très rapides à faire.', PARA],
      ['Fournitures', PARA],
      ['Fil : 100 g de laine fingering dans la couleur de votre choix, quelle que soit la marque.', PITCH],
      [LANGS.fr.words[0] + LANGS.fr.body, PARA],
    ]
    expect(titles(segmentSections(pagesOf(e)))).not.toContain('Pointe')
  })

  it('Talón: dans un bloc de reference (Materiales) : pas de section', () => {
    const e = [
      ['Un par de calcetines tejidos desde la puntera hasta la caña, con un talón sencillo, muy rápidos de hacer.', PARA],
      ['Materiales', PARA],
      ['Hilo: 100 g de lana fingering en el color que prefieras, de cualquier marca que tengas.', PITCH],
      [LANGS.es.words[2] + LANGS.es.body, PARA],
    ]
    expect(titles(segmentSections(pagesOf(e)))).not.toContain('Talón')
  })
})
