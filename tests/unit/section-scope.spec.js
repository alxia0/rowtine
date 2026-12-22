// Portée par taille d'une section (spec 2026-12-18) : `section.sizes` = libellés des tailles
// concernées ; absente = toutes les tailles.
import { describe, it, expect } from 'vitest'
import { normalizeReaderForSave } from '@/utils/reader-edit'
import { mdToPattern, patternToMd } from '@/utils/pattern-md'
import { zipSync, strToU8 } from 'fflate'
import { readerToEditable, editableToReader } from '@/utils/pattern-md/reader-editable'
import { retagLine } from '@/utils/pattern-md/md-retag'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'
import { sectionScope } from '@/utils/pdf-import/size-scope'
import { mergePatternFromMd } from '@/backup/merge-pattern-md'
import { unzipToPattern } from '@/utils/zip-import'
import { W, WARNING_CODES, formatWarningFr } from '@/utils/pattern-md/warning-codes'
import { validateReader, sectionAppliesToSize, scopedSections, effectiveSizeIndex, readerProgress, withReaderProgress } from '@/utils/reader'
import { toggleSectionDone } from '@/utils/section-mark'
import { buildRowNotification } from '@/utils/row-notification'
import { aggregateProjectStats } from '@/utils/project-stats'

const LABELS = ['S', 'M', 'L', 'XL']
const sec = (title, sizes, extra = {}) => ({
  title,
  kind: 'corps',
  steps: [{ t: 'Row 1' }],
  ...(sizes === undefined ? {} : { sizes }),
  ...extra,
})
const normalized = (sizes, labels = LABELS) =>
  normalizeReaderForSave({ sizeLabels: labels, sections: [sec('Corps', sizes)] }, labels).sections[0]

describe('normalizeReaderForSave — portée d’une section', () => {
  it('conserve une portée, rangée dans l’ordre des tailles du patron', () => {
    expect(normalized(['XL', 'M']).sizes).toEqual(['M', 'XL'])
  })

  it('retire les doublons', () => {
    expect(normalized(['M', 'M']).sizes).toEqual(['M'])
  })

  it.each([
    ['vide', []],
    ['pas un tableau', 'M'],
    ['toutes les tailles', ['S', 'M', 'L', 'XL']],
  ])('pas de portée : %s', (_, sizes) => {
    expect(normalized(sizes)).not.toHaveProperty('sizes')
  })

  it('un seul libellé inconnu fait tomber toute la portée (dans le doute, tout reste visible)', () => {
    expect(normalized(['M', 'XXS'])).not.toHaveProperty('sizes')
  })

  it('un libellé qui contient une virgule ne peut pas être réservé (il ne se relirait pas)', () => {
    expect(normalized(['1,5 an'], ['1,5 an', '2 ans'])).not.toHaveProperty('sizes')
  })

  it('les tailles renommées à l’enregistrement font tomber la portée', () => {
    const out = normalizeReaderForSave({ sizeLabels: LABELS, sections: [sec('Corps', ['M'])] }, ['S', 'Moyen', 'L', 'XL'])
    expect(out.sections[0]).not.toHaveProperty('sizes')
  })
})

describe('validateReader — portée', () => {
  it('signale un libellé de portée absent des tailles', () => {
    const reader = { sizeLabels: LABELS, sections: [{ id: 'corps', title: 'Corps', sizes: ['XXS'], steps: [] }] }
    expect(validateReader(reader)).toEqual(['corps: portée « XXS » absente des tailles'])
  })

  it('une portée connue ne signale rien', () => {
    const reader = { sizeLabels: LABELS, sections: [{ id: 'corps', title: 'Corps', sizes: ['M'], steps: [] }] }
    expect(validateReader(reader)).toEqual([])
  })
})

describe('sectionAppliesToSize / scopedSections', () => {
  const scoped = { id: 'a', sizes: ['M', 'XL'] }
  const free = { id: 'b' }

  it('sans portée : toujours vraie', () => {
    expect(sectionAppliesToSize(free, LABELS, 0)).toBe(true)
  })
  it('sans taille choisie : vraie', () => {
    expect(sectionAppliesToSize(scoped, LABELS, null)).toBe(true)
  })
  it('taille hors des bornes du patron : vraie', () => {
    expect(sectionAppliesToSize(scoped, LABELS, 9)).toBe(true)
  })
  it('taille dans la portée : vraie, hors portée : fausse', () => {
    expect(sectionAppliesToSize(scoped, LABELS, 1)).toBe(true)
    expect(sectionAppliesToSize(scoped, LABELS, 0)).toBe(false)
  })
  it('un libellé de portée inconnu : vraie, par prudence', () => {
    expect(sectionAppliesToSize({ sizes: ['M', 'XXS'] }, LABELS, 0)).toBe(true)
  })
  it('scopedSections garde l’ordre et écarte les seules sections hors portée', () => {
    expect(scopedSections([scoped, free], LABELS, 0)).toEqual([free])
    expect(scopedSections([scoped, free], LABELS, 3)).toEqual([scoped, free])
  })
})

describe('effectiveSizeIndex', () => {
  const reader = { sizeLabels: LABELS }
  it('l’index enregistré prime sur le libellé', () => {
    expect(effectiveSizeIndex(reader, { readerState: { size: 2 }, activeSize: 'S' })).toBe(2)
  })
  it('projet jamais ouvert dans le lecteur : retrouvé par le libellé', () => {
    expect(effectiveSizeIndex(reader, { activeSize: 'M' })).toBe(1)
  })
  it('index hors bornes (patron changé) : le libellé reprend la main', () => {
    expect(effectiveSizeIndex(reader, { readerState: { size: 7 }, activeSize: 'M' })).toBe(1)
  })
  it('rien d’exploitable : aucune taille', () => {
    expect(effectiveSizeIndex(reader, { activeSize: '42' })).toBeNull()
    expect(effectiveSizeIndex(reader, undefined)).toBeNull()
  })
})

// Format Rowtine-MD : ligne `> {tailles M, XL}`, première ligne non vide du corps de la section.
const doc = (body, tailles = 'S · M · L · XL') => `---\nrowtine: 1\ntitle: Pull\nsizes: ${tailles}\n---\n\n${body}\n`
const parsed = (body, tailles) => {
  const { pattern, warnings } = mdToPattern(doc(body, tailles))
  return { sections: pattern.reader.sections, warnings, pattern }
}

describe('Rowtine-MD — portée d’une section', () => {
  it('lit la ligne et ne la garde ni en note ni en étape', () => {
    const { sections, warnings } = parsed('## Corps {body}\n\n> {tailles M, XL}\n\n- Rang 1')
    expect(sections[0].sizes).toEqual(['M', 'XL'])
    expect(sections[0].steps).toEqual([{ t: 'Rang 1' }])
    expect(warnings).toEqual([])
  })

  it('aller-retour, avec des exemplaires dans la balise du titre', () => {
    const first = parsed('## Mains {hand x2}\n\n> {tailles M}\n\n- Rang 1\n\n> Une note')
    const out = patternToMd(first.pattern).md
    expect(out).toContain('## Mains {hand x2}\n\n> {tailles M}\n')
    const again = mdToPattern(out).pattern.reader.sections[0]
    expect(again.sizes).toEqual(['M'])
    expect(again.copies).toBe(2)
    expect(again.steps).toEqual(first.sections[0].steps)
  })

  // Une ancienne version de l'app lit une note ordinaire : titre inchangé à l'octet près.
  it('compatibilité ascendante : ligne de titre identique avec et sans portée, portée en citation', () => {
    const { pattern } = parsed('## Corps {body}\n\n> {tailles M}\n\n- Rang 1')
    const withScope = patternToMd(pattern).md.split('\n')
    delete pattern.reader.sections[0].sizes
    const without = patternToMd(pattern).md.split('\n')
    const title = (lines) => lines.find((l) => l.startsWith('## '))
    expect(title(withScope)).toBe(title(without))
    expect(withScope.filter((l) => l.includes('{tailles'))).toEqual(['> {tailles M}'])
  })

  it('ailleurs qu’en première ligne : note ordinaire', () => {
    const { sections, warnings } = parsed('## Corps {body}\n\n- Rang 1\n\n> {tailles M}')
    expect(sections[0]).not.toHaveProperty('sizes')
    expect(sections[0].steps[1]).toEqual({ t: '{tailles M}', note: true })
    expect(warnings).toEqual([])
  })

  it('toutes les tailles : pas de portée, sans avertissement', () => {
    const { sections, warnings } = parsed('## Corps {body}\n\n> {tailles S, M, L, XL}\n\n- Rang 1')
    expect(sections[0]).not.toHaveProperty('sizes')
    expect(sections[0].steps).toEqual([{ t: 'Rang 1' }])
    expect(warnings).toEqual([])
  })

  it('une taille inconnue : aucune portée, avertissement, et la ligne reste lisible en note', () => {
    const { sections, warnings } = parsed('## Corps {body}\n\n> {tailles M, XXS}\n\n- Rang 1')
    expect(sections[0]).not.toHaveProperty('sizes')
    expect(sections[0].steps[0]).toEqual({ t: '{tailles M, XXS}', note: true })
    expect(warnings).toEqual([W(WARNING_CODES.SECTION_UNKNOWN_SCOPE_SIZES, { section: 'Corps', sizes: 'XXS' })])
    expect(formatWarningFr(warnings[0])).toContain('XXS')
  })
})

// Chemins d'édition et d'import : la portée ne doit se perdre sur aucun.
describe('portée — chemins d’édition et d’import', () => {
  const source = doc('## Mains {hand x2}\n\n> {tailles M}\n\n- Rang 1\n\n## Corps {body}\n\n- Rang 2')
  const base = () => mdToPattern(source).pattern.reader

  it('éditeur de correction : survit à un aller-retour sans retouche', () => {
    const { md } = readerToEditable(base())
    const { reader, warnings } = editableToReader(md, base())
    expect(reader.sections.map((s) => s.sizes)).toEqual([['M'], undefined])
    expect(warnings).toEqual([])
  })

  it('éditeur de correction : la ligne modifiée ou effacée l’emporte sur l’ancienne portée', () => {
    const { md } = readerToEditable(base())
    expect(editableToReader(md.replace('{tailles M}', '{tailles L, XL}'), base()).reader.sections[0].sizes).toEqual(['L', 'XL'])
    expect(editableToReader(md.replace('> {tailles M}', ''), base()).reader.sections[0]).not.toHaveProperty('sizes')
  })

  it('éditeur de correction : une taille renommée fait tomber la portée et le dit', () => {
    const { md } = readerToEditable(base())
    const { reader, warnings } = editableToReader(md, base(), { sizeLabels: ['S', 'Moyen', 'L', 'XL'] })
    expect(reader.sections[0]).not.toHaveProperty('sizes')
    expect(warnings.map((w) => w.code)).toContain(WARNING_CODES.SECTION_UNKNOWN_SCOPE_SIZES)
  })

  it('changer le type de la partie (balise du titre) la garde', () => {
    const { md } = readerToEditable(base())
    const retagged = md.replace('## Mains {hand x2}', (line) => retagLine(line, 'section', { kind: 'manche' }))
    expect(retagged).toContain('{sleeve')
    expect(editableToReader(retagged, base()).reader.sections[0].sizes).toEqual(['M'])
  })

  it('synchro du dossier (patron.md modifié) : la portée du fichier arrive en base', () => {
    const md = mdToPattern(source.replace('{tailles M}', '{tailles L}')).pattern
    const merged = mergePatternFromMd({ id: 1, name: 'Pull', reader: base() }, md)
    expect(merged.reader.sections[0].sizes).toEqual(['L'])
  })

  it('import d’un fichier .rowtine : la portée arrive', async () => {
    const { pattern } = await unzipToPattern(zipSync({ 'patron.md': strToU8(source) }))
    expect(pattern.reader.sections[0].sizes).toEqual(['M'])
  })
})

// Avancement et navigation : une section hors portée n'existe pas pour la personne.
describe('portée — avancement et navigation', () => {
  const reader = {
    sizeLabels: ['S', 'M', 'L'],
    sections: [
      { id: 'a', title: 'Dos', steps: [{ t: 'Rang A' }] },
      { id: 'b', title: 'Taille M', sizes: ['M'], steps: [{ t: 'Rang B1' }, { t: 'Rang B2' }] },
      { id: 'c', title: 'Col', steps: [{ t: 'Rang C' }] },
    ],
  }
  const project = { id: '7', name: 'Pull' }

  it('readerProgress : hors portée, la section sort des totaux et se signale', () => {
    const p = readerProgress(reader, { size: 0, done: { 'a#0': true, 'c#0': true, 'b#0': true } })
    expect([p.done, p.total, p.pct]).toEqual([2, 2, 100])
    expect(p.sections.map((s) => !!s.outOfScope)).toEqual([false, true, false])
  })

  it('readerProgress : les coches restent et reviennent avec la bonne taille', () => {
    const p = readerProgress(reader, { size: 1, done: { 'b#0': true } })
    expect([p.done, p.total]).toEqual([1, 4])
  })

  it('readerProgress : projet jamais ouvert dans le lecteur, taille reprise du libellé', () => {
    expect(readerProgress(reader, {}, 'S').total).toBe(2)
    expect(withReaderProgress({}, [{ id: 1, patternId: 1, activeSize: 'S' }], () => ({ reader }))).toEqual({
      1: { done: 0, total: 2 },
    })
  })

  it('statistiques du projet : même total que le lecteur', () => {
    const stats = aggregateProjectStats({ id: 1, activeSize: 'S', readerState: {} }, [], [], { reader })
    expect(stats.rowsProgress).toEqual({ done: 0, total: 2 })
  })

  it('« section faite » refuse une section hors portée', () => {
    const state = { done: {} }
    expect(toggleSectionDone(reader, state, 'b', 0)).toBe(state)
    expect(toggleSectionDone(reader, state, 'b', 1).done).toEqual({ 'b#0': true, 'b#1': true })
  })

  const notify = (state) => buildRowNotification({ project, reader, state, t: (k, v) => `${k} ${JSON.stringify(v || {})}` })

  it('notification : saute la section hors portée', () => {
    expect(notify({ size: 0, done: { 'a#0': true } }).stepId).toBe('c#0')
    expect(notify({ size: 1, done: { 'a#0': true } }).stepId).toBe('b#0')
  })

  it('notification : un dernier geste devenu hors portée retombe sur le premier rang à faire', () => {
    expect(notify({ size: 0, done: {}, last: { kind: 'step', id: 'b#0' } }).stepId).toBe('a#0')
  })
})

// Import PDF : le titre pose la portée, ou dit pourquoi il ne la pose pas.
describe('portée — pose à l’import', () => {
  const L = (text, o = {}) => ({ text, size: 10, bold: false, y: 0, ...o })
  const T = (text) => L(text, { bold: true, size: 14 })
  const run = (...blocks) => buildReaderFromPages([[
    L('Pull Exemple', { size: 24 }),
    L('Tailles : S (M) L (XL)'),
    T('Corps'),
    L('Rang 1 : monter 104 (108) 112 (116) m.'),
    ...blocks.flatMap(([title, row]) => [T(title), L(row)]),
  ]], { fileName: 'pull.pdf' })
  const find = (r, title) => r.reader.sections.find((s) => s.title === title)
  const codes = (r) => r.warnings.map((w) => [w.code, w.params?.section])

  it('pose la portée', () => {
    const r = run(['Sizes M and XL', 'Rang 2 : tric.'])
    expect(find(r, 'Sizes M and XL').sizes).toEqual(['M', 'XL'])
    expect(r.warnings).toEqual([])
  })

  it('titre français : la partie reste du travail et reçoit sa portée', () => {
    const r = run(['Tailles S et M uniquement', 'Rang 2 : tric.'])
    expect(find(r, 'Tailles S et M uniquement').sizes).toEqual(['S', 'M'])
  })

  it('titre de taille illisible : rien de réservé, et c’est dit', () => {
    const r = run(['Size 6XL only', 'Rang 2 : tric.'])
    expect(find(r, 'Size 6XL only')).not.toHaveProperty('sizes')
    expect(codes(r)).toEqual([[WARNING_CODES.IMPORT_SCOPE_UNRESOLVED, 'Size 6XL only']])
  })

  it('les avertissements de portée ne dégradent pas la confiance', () => {
    expect(run(['Size 6XL only', 'Rang 2 : tric.']).confidence.global)
      .toBe(run(['Zzz yyy', 'Rang 2 : tric.']).confidence.global)
  })

  it('garde-fou : au plus la moitié des tailles et des chiffres pour toutes, rien de réservé', () => {
    const r = run(['Sizes S and M', 'Rang 2 : 10 (12) 14 (16) m.'])
    expect(find(r, 'Sizes S and M')).not.toHaveProperty('sizes')
    expect(codes(r)).toEqual([[WARNING_CODES.IMPORT_SCOPE_OVERFLOW, 'Sizes S and M']])
  })

  it('au-dessus de la moitié, la portée reste, mais les chiffres des autres tailles sont signalés', () => {
    const r = run(['Sizes S, M and L', 'Rang 2 : 10 (12) 14 (16) m.'])
    expect(find(r, 'Sizes S, M and L').sizes).toEqual(['S', 'M', 'L'])
    expect(codes(r)).toEqual([[WARNING_CODES.IMPORT_SCOPE_CHECK, 'Sizes S, M and L']])
  })

  // Mesure du corpus : « - » aux autres tailles confirme la portée, ce n'est pas un débordement.
  it('des tirets aux autres tailles confirment la portée', () => {
    const r = run(['Sizes S and M', 'Rang 2 : 10 (12) - (-) m.'])
    expect(find(r, 'Sizes S and M').sizes).toEqual(['S', 'M'])
    expect(r.warnings).toEqual([])
  })

  it('les messages existent en français', () => {
    for (const code of ['IMPORT_SCOPE_UNRESOLVED', 'IMPORT_SCOPE_OVERFLOW', 'IMPORT_SCOPE_CHECK'].map((k) => WARNING_CODES[k])) {
      expect(formatWarningFr({ code, params: { section: 'Corps', sizes: 'M' } })).toContain('« Corps »')
    }
  })
})

// Croissant Sweater : le dernier bloc d'une suite par taille n'est pas fermé par un titre et
// avale le bloc commun qui le suit ; les diagrammes annoncent leurs tailles au milieu du titre.
describe('portée — fin de bloc et titres de diagramme', () => {
  const L = (text, o = {}) => ({ text, size: 10, bold: false, y: 0, ...o })
  const T = (text) => L(text, { bold: true, size: 14 })
  const run = (...blocks) => buildReaderFromPages([[
    L('Pull Exemple', { size: 24 }),
    L('Tailles : S (M) L (XL)'),
    T('Corps'),
    L('Rang 1 : monter 104 (108) 112 (116) m.'),
    ...blocks.flatMap(([title, ...rows]) => [T(title), ...rows.map((r) => L(r))]),
  ]], { fileName: 'pull.pdf' })
  const find = (r, title) => r.reader.sections.find((s) => s.title === title)
  const texts = (s) => s.steps.map((st) => st.t)

  it('rend les rangs communs à la partie suivante et garde la portée du bloc', () => {
    const r = run(
      ['Size S', 'Rang 2 : tric.'],
      ['Size XL', 'Rang 2 : tric à fond.', 'Il y a 10 (12) 14 (16) m.'],
      ['Finitions', 'Rang 3 : rabattre.'],
    )
    expect(find(r, 'Size XL').sizes).toEqual(['XL'])
    expect(find(r, 'Size XL').steps).toHaveLength(1)
    expect(find(r, 'Finitions').steps).toHaveLength(2)
    expect(texts(find(r, 'Finitions'))[0]).toContain('Il y a')
    expect(r.warnings.map((w) => w.code)).not.toContain(WARNING_CODES.IMPORT_SCOPE_OVERFLOW)
  })

  it('sans bloc par taille avant lui, rien n’est déplacé', () => {
    const r = run(['Size XL', 'Rang 2 : tric à fond.', 'Il y a 10 (12) 14 (16) m.'], ['Finitions', 'Rang 3 : rabattre.'])
    expect(find(r, 'Size XL')).not.toHaveProperty('sizes')
    expect(find(r, 'Size XL').steps).toHaveLength(2)
    expect(codes(r)).toContain(WARNING_CODES.IMPORT_SCOPE_OVERFLOW)
  })
  const codes = (r) => r.warnings.map((w) => w.code)

  it('un « encore N fois » commun à toutes les tailles ne coupe rien', () => {
    const r = run(['Size S', 'Rang 2 : tric.'], ['Size XL', 'Rang 2 : tric à fond.', 'Répéter les rangs 1 et 2 encore 10 fois.'], ['Finitions', 'Rang 3 : rabattre.'])
    expect(find(r, 'Finitions').steps).toHaveLength(1)
  })

  it('un diagramme suit les tailles écrites au milieu de son titre', () => {
    const steps = []
    const labels = ['XS', 'S', 'M', 'L', 'XL', '2XL']
    expect(sectionScope('CHART A SIZES XL-2XL -PART 1', steps, labels, 'diagramme')).toEqual({ sizes: ['XL', '2XL'] })
    expect(sectionScope('CHART C SIZES XS-L - PART 2', steps, labels, 'diagramme')).toEqual({ sizes: ['XS', 'S', 'M', 'L'] })
    expect(sectionScope('CHART B', steps, labels, 'diagramme')).toEqual({})
    expect(sectionScope('CHART A SIZES zz', steps, labels, 'diagramme')).toEqual({})
    expect(sectionScope('CHART A SIZES XL-2XL', steps, labels, 'body')).toEqual({})
  })
})
