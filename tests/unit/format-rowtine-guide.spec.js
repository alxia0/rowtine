// Unitaire — les guides publics du format .rowtine (docs/format-rowtine.md et .en.md).
// Le test relit l'exemple de la page et le donne au VRAI parseur : si le code change et que
// l'exemple de la page ne se lit plus sans avertissement, le test rougit. Les deux pages
// portent le même exemple, à l'octet près.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mdToPattern } from '@/utils/pattern-md'

const lirePage = (nom) => readFileSync(fileURLToPath(new URL(`../../docs/${nom}`, import.meta.url)), 'utf8')
const fr = () => lirePage('format-rowtine.md')
const en = () => lirePage('format-rowtine.en.md')

// Contenu de la clôture ```markdown comprise entre <!-- nom --> et <!-- /nom -->.
function extract(page, nom) {
  const re = new RegExp(`<!-- ${nom} -->\\s*\`\`\`markdown\\n([\\s\\S]*?)\`\`\`\\s*<!-- /${nom} -->`, 'g')
  const trouves = [...page.matchAll(re)]
  if (trouves.length !== 1) throw new Error(`bloc « ${nom} » : ${trouves.length} occurrence(s), 1 attendue`)
  return trouves[0][1]
}

const EN_TETE_MINIMAL = '---\nrowtine: 1\ntitle: Essai\n---\n\n'
const lire = (md) => mdToPattern(md)
const exempleComplet = () => lire(extract(fr(), 'exemple-complet'))
const etapes = (pattern, id) => pattern.reader.sections.find((s) => s.id === id).steps

describe('guide du format .rowtine : page française', () => {
  it("l'exemple complet se lit sans avertissement", () => {
    expect(exempleComplet().warnings).toEqual([])
  })

  it("l'exemple complet donne les bonnes parties et étapes", () => {
    const { pattern } = exempleComplet()
    const sections = pattern.reader.sections
    expect(sections.map((s) => s.id)).toEqual(['presentation', 'bordure', 'corps', 'finitions'])
    expect(sections.map((s) => s.kind)).toEqual(['autre', 'bordure', 'corps', 'finitions'])
    expect(sections.map((s) => s.steps.length)).toEqual([1, 3, 2, 2])
  })

  it("l'en-tête est lu", () => {
    const { pattern } = exempleComplet()
    expect(pattern.name).toBe('Bonnet simple')
    expect(pattern.author).toBe('Prénom Nom')
    expect(pattern.authorUrl).toBe('https://exemple.org')
    expect(pattern.sizes).toEqual(['S', 'M', 'L'])
    expect(pattern.reader.easeHint).not.toBe('')
  })

  it('les nombres par taille, la répétition et la cadence sont lus', () => {
    const { pattern } = exempleComplet()
    const bordure = etapes(pattern, 'bordure')
    expect(bordure[0].c).toEqual([[96, 104, 112]])
    expect(bordure[1].repeat).toBe(true)
    expect(bordure[1].total).toEqual([8, 8, 8])
    expect(bordure[2].note).toBe(true)
    const corps = etapes(pattern, 'corps')
    expect(corps[1].every).toBe(2)
    expect(corps[1].total).toEqual([6, 6, 6])
  })

  it("les rubriques de l'aide-mémoire sont lues", () => {
    const { pattern } = exempleComplet()
    const ref = pattern.reader.reference
    expect(ref.abbrFull).toHaveLength(2)
    const tailles = ref.tabs.find((t) => t.id === 'tailles')
    expect(tailles.blocks[0].sizeTable.rows).toHaveLength(1)
    const materiel = ref.tabs.find((t) => t.id === 'materiel')
    expect(materiel.blocks).toHaveLength(4)
    expect(pattern.reader.sections.some((s) => s.id.endsWith('-notes'))).toBe(false)
  })

  it("l'extrait images se lit comme décrit", () => {
    const { pattern, warnings } = lire(EN_TETE_MINIMAL + extract(fr(), 'extrait-images'))
    expect(warnings).toEqual([])
    const diagramme = pattern.reader.sections.find((s) => s.kind === 'diagramme')
    expect(diagramme.chart).toMatchObject({ cols: 18, rows: 52, readDir: 'rtl', reps: 2 })
    expect(diagramme.steps.find((s) => s.imgs).imgs).toEqual(['img/etape-1.jpg'])
    expect(pattern.gallery.map((g) => g.page)).toEqual([3, 0])
  })

  it('la page ne contient ni tiret long ni le mot interdit', () => {
    const page = fr()
    expect(page).not.toMatch(/[—–]/)
    expect(page).not.toMatch(/tricoche/i)
  })
})

describe('guide du format .rowtine : page anglaise', () => {
  it('la page anglaise porte le même exemple', () => {
    expect(extract(en(), 'exemple-complet')).toBe(extract(fr(), 'exemple-complet'))
    expect(extract(en(), 'extrait-images')).toBe(extract(fr(), 'extrait-images'))
  })

  it('la page anglaise ne contient ni tiret long ni le mot interdit', () => {
    const page = en()
    expect(page).not.toMatch(/[—–]/)
    expect(page).not.toMatch(/tricoche/i)
  })
})

describe('guide du format .rowtine : partie réservée à certaines tailles', () => {
  it.each([['fr', fr], ['en', en]])("page %s : l'extrait se lit sans avertissement et pose la portée", (_l, page) => {
    const md = EN_TETE_MINIMAL.replace('title: Essai\n', 'title: Essai\nsizes: S · M · L · XL\n') + extract(page(), 'extrait-portee')
    const { pattern, warnings } = lire(md)
    expect(warnings).toEqual([])
    expect(pattern.reader.sections[0].sizes).toEqual(['L', 'XL'])
    expect(pattern.reader.sections[0].steps).toHaveLength(1)
  })
})
