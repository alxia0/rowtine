// Tâche 6 (Salty Days, 25/12/2026) : les étiquettes « Only sizes … », « All sizes », « All other sizes » et les
// titres « SECTION n » ne sont plus des sections : elles se rattachent à la partie qui les précède, la portée
// restant une note `{tailles …}` au milieu de la partie (le format .rowtine ne change pas). Textes inventés, même
// structure que le patron ; la fixture a été rejouée sur le vrai moteur avant d'écrire les assertions.
import { describe, it, expect } from 'vitest'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'
import { attachScopeSections } from '@/utils/pdf-import/scope-attach'

const T = (text, y, size = 9.49, extra = {}) => ({ text, size, bold: false, y, parts: [{ x: 58.6, text }], ...extra })
const R = (n, y, k = 'K2, p2, *k1, p2* to last 2 sts, k2.') => T(`Row ${n} (${n % 2 ? 'RS' : 'WS'}): ${k}`, y)
const COVER = [T('Sample Pullover', 734, 33), T('Sizes: XS (S, M, L, XL)', 300, 10), T('A relaxed pullover worked top down in the round.', 280, 10)]
const COVER_ONE_SIZE = COVER.filter((l) => !l.text.startsWith('Sizes'))
const build = (lines, cover = COVER) =>
  buildReaderFromPages([cover, [T('Sample Pullover', 802, 20.8), ...lines]], { fileName: 'Sample_Pullover.pdf' })
const titles = (r) => r.reader.sections.map((s) => s.title)
const notes = (sec) => sec.steps.filter((st) => st.note).map((st) => st.t)
const section = (r, title) => r.reader.sections.find((s) => s.title === title)

// Un corps à trois étiquettes « Only sizes », puis « All sizes », puis un « SECTION 3 », puis une vraie partie.
const BODY = [
  T('BACK PANEL', 764, 13.48),
  T('Cast on 20 (23, 26, 29, 29) sts with a 5 mm circular needle.', 734),
  R(1, 719), R(2, 704), R(3, 689),
  T('Only sizes S and L:', 659), R(4, 644),
  T('Only sizes XS and M:', 614), R(5, 599),
  T('All other sizes:', 569), R(6, 554),
  T('All sizes:', 524), R(7, 509), R(8, 494),
  T('SECTION 3:', 464), T('Work according to Chart A in your size.', 449),
  T('LEFT FRONT', 410, 13.48),
  T('Pick up and knit 30 (33, 36, 39, 42) sts from the left side.', 380),
  R(1, 365), R(2, 350),
]

describe('buildReaderFromPages : étiquettes de portée rattachées à leur partie', () => {
  it('un corps à trois étiquettes « Only sizes » reste UNE section, les portées en notes `{tailles …}`', () => {
    const r = build(BODY)
    expect(r.reader.sizeLabels).toEqual(['XS', 'S', 'M', 'L', 'XL']) // anti-test-vide : les tailles sont connues
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL', 'LEFT FRONT'])
    const back = section(r, 'BACK PANEL')
    expect(notes(back)).toContain('{tailles S, L}')
    expect(notes(back)).toContain('{tailles XS, M}')
    // Les rangs de chaque étiquette sont dans la partie, dans l'ordre du patron, après leur note.
    const texts = back.steps.map((st) => st.t)
    expect(texts.indexOf('{tailles S, L}')).toBeLessThan(texts.findIndex((t) => t.startsWith('Row 4')))
    expect(texts.findIndex((t) => t.startsWith('Row 4'))).toBeLessThan(texts.indexOf('{tailles XS, M}'))
    expect(texts.filter((t) => /^Row \d/.test(t))).toHaveLength(8)
  })

  it('« All other sizes » prend la portée complémentaire des étiquettes précédentes de la partie', () => {
    const back = section(build(BODY), 'BACK PANEL')
    expect(notes(back)).toContain('{tailles XL}') // tout sauf S, L, XS, M
  })

  it('« All other sizes » remet le compte à zéro : une seconde suite d\'étiquettes ne retient pas la première', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('Only sizes S and L:', 659), R(4, 644),
      T('All sizes:', 614), R(5, 599), R(6, 584), R(7, 569),
      T('Only sizes XS and M:', 539), R(8, 524),
      T('All other sizes:', 494), R(9, 479),
    ])
    expect(notes(section(r, 'BACK PANEL'))).toContain('{tailles S, L, XL}') // XS et M seulement exclus
  })

  it('« All sizes » et « SECTION 3 » restent lisibles, sans perdre une ligne du patron', () => {
    const back = section(build(BODY), 'BACK PANEL')
    expect(notes(back)).toContain('All sizes')
    expect(notes(back)).toContain('**SECTION 3**')
    expect(back.steps.map((st) => st.t)).toContain('Work according to Chart A in your size.')
  })

  it('« SECTION 3 » n\'ouvre pas de section autonome et ne laisse ni portée ni débordement', () => {
    const r = build(BODY)
    expect(titles(r).some((t) => /^SECTION/i.test(t) || /^(?:Only|All) /.test(t))).toBe(false)
    expect(r.warnings.map((w) => w.code)).not.toContain('import.scopeOverflow')
    expect(section(r, 'BACK PANEL').sizes).toBeUndefined()
  })

  it('un vrai titre de partie (« LEFT FRONT ») ouvre toujours sa section', () => {
    const left = section(build(BODY), 'LEFT FRONT')
    expect(left.kind).toBe('corps')
    expect(left.steps[0].t).toMatch(/^Pick up and knit/)
  })

  it('une étiquette écrite en gras ou en plus grand est un vrai titre de bloc : elle garde sa section et sa portée', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('Only sizes S and L:', 659, 13.48), R(4, 644),
      T('Only sizes XS and M:', 614, 9.49, { bold: true }), R(5, 599),
    ])
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL', 'Only sizes S and L', 'Only sizes XS and M'])
    expect(section(r, 'Only sizes S and L').sizes).toEqual(['S', 'L'])
  })

  it('sans partie devant elle, l\'étiquette reste une section avec sa portée (comportement d\'avant)', () => {
    const r = build([T('Only sizes S and L:', 764), R(1, 749), R(2, 734)])
    expect(titles(r)).toContain('Only sizes S and L')
    expect(section(r, 'Only sizes S and L').sizes).toEqual(['S', 'L'])
  })

  it('« All other sizes » sans étiquette avant elle : titre gardé en remarque et avertissement', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('All other sizes:', 659), R(4, 644),
    ])
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL'])
    expect(notes(section(r, 'BACK PANEL'))).toContain('**All other sizes**')
    expect(r.warnings.map((w) => w.code)).toContain('import.scopeUnresolved')
  })

  it('une portée illisible garde son titre en remarque et avertit', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('Only sizes S and 9XL:', 659), R(4, 644),
    ])
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL'])
    expect(notes(section(r, 'BACK PANEL'))).toContain('**Only sizes S and 9XL**')
    expect(r.warnings.map((w) => w.code)).toContain('import.scopeUnresolved')
  })

  it('une phrase d\'annonce (« … as follows: ») entre deux étiquettes ne coupe pas la partie', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('Work 2 setup rows as follows:', 659), R(4, 644), R(5, 629),
      T('Only sizes S and L:', 599), R(6, 584),
      T('After completing Chart B, work as follows:', 554), R(7, 539),
      T('Only sizes XS and M:', 509), R(8, 494),
    ])
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL'])
    const back = section(r, 'BACK PANEL')
    expect(notes(back)).toEqual(['**Work 2 setup rows as follows**', '{tailles S, L}', '**After completing Chart B, work as follows**', '{tailles XS, M}'])
    expect(back.steps.filter((st) => /^Row \d/.test(st.t))).toHaveLength(8)
  })

  it('une phrase d\'annonce en gras est un vrai titre : elle garde sa section', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('Work 2 setup rows as follows:', 659, 9.49, { bold: true }), R(4, 644), R(5, 629),
    ])
    expect(titles(r)).toContain('Work 2 setup rows as follows')
  })

  it('patron à une seule taille : les phrases d\'annonce restent des sections', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('Work 2 setup rows as follows:', 659), R(4, 644), R(5, 629),
    ], COVER_ONE_SIZE)
    expect(r.reader.sizeLabels).toEqual(['Taille unique'])
    expect(titles(r)).toContain('Work 2 setup rows as follows')
  })

  it('les vecteurs de tailles des étiquettes rattachées restent comptés (confiance)', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704), R(3, 689),
      T('Only sizes S and L:', 659), T('Work 4 (4, 5, 5, 6) more times.', 644), R(4, 629),
    ])
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL'])
    expect(r.stats.vectorsSeen).toBe(2)
  })

  it('patron à une seule taille : découpage inchangé (les étiquettes restent des sections)', () => {
    const r = build(BODY.slice(0, 16), COVER_ONE_SIZE)
    expect(r.reader.sizeLabels).toEqual(['Taille unique'])
    expect(titles(r)).toContain('SECTION 3')
  })

  it('un patron sans étiquette « Only » : découpage inchangé', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719), R(2, 704),
      T('LEFT FRONT', 660, 13.48), T('Pick up and knit 30 (33, 36, 39, 42) sts.', 630), R(1, 615),
    ])
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL', 'LEFT FRONT'])
    expect(notes(section(r, 'BACK PANEL'))).toEqual([])
  })

  it('un patron à variantes entre parenthèses (« 20 (23, 26) ») : découpage inchangé', () => {
    const r = build([
      T('BACK PANEL', 764, 13.48), T('Cast on 20 (23, 26, 29, 29) sts.', 734), R(1, 719),
      T('Work 4 (4, 5, 5, 6) more times.', 704),
      T('LEFT FRONT', 660, 13.48), T('Pick up and knit 30 (33, 36, 39, 42) sts.', 630),
    ])
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL', 'LEFT FRONT'])
  })
})

// Niveau section : ce que fait attachScopeSections sur des sections déjà segmentées.
describe('attachScopeSections', () => {
  const LABELS = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL']
  const inline = { bold: false, size: 9.49 }
  const sec = (title, kind, steps) => ({ title, kind, lines: [], presteps: steps, titleLine: { ...inline } })
  const row = (t, ...vectors) => ({ t, c: vectors })
  const run = (work) => attachScopeSections(work, { sizeLabels: LABELS, stepsOf: (s) => s.presteps, bodySize: 9 })

  it('le dernier bloc d\'une suite par taille, qui avale le bloc commun, rend ce bloc à la partie suivante', () => {
    const work = [
      sec('SLEEVES', 'manche', [row('Cast on')]),
      sec('Only sizes XS and S', 'pelote', [row('Row 1', ['1', '2', '-', '-', '-', '-', '-', '-', '-'])]),
      sec('Only sizes M and L', 'pelote', [
        row('Row 1', ['-', '-', '3', '4', '-', '-', '-', '-', '-']),
        row('Row 2', ['10', '11', '12', '13', '14', '15', '16', '17', '18']), // le bloc commun, chiffré pour toutes les tailles
      ]),
      sec('FINISHING', 'finitions', [row('Weave in ends')]),
    ]
    const { sections } = run(work)
    expect(sections.map((x) => x.title)).toEqual(['SLEEVES', 'FINISHING'])
    expect(sections[0].presteps.map((st) => st.t)).toEqual(['Cast on', '{tailles XS, S}', 'Row 1', '{tailles M, L}', 'Row 1'])
    expect(sections[1].presteps.map((st) => st.t)).toEqual(['Row 2', 'Weave in ends'])
  })

  it('une étiquette seule (aucune étiquette de taille juste avant) ne rend rien à la partie suivante', () => {
    const work = [
      sec('SLEEVES', 'manche', [row('Cast on')]),
      sec('Only sizes M and L', 'pelote', [
        row('Row 1', ['-', '-', '3', '4', '-', '-', '-', '-', '-']),
        row('Row 2', ['10', '11', '12', '13', '14', '15', '16', '17', '18']),
      ]),
      sec('FINISHING', 'finitions', [row('Weave in ends')]),
    ]
    const { sections } = run(work)
    expect(sections[1].presteps.map((st) => st.t)).toEqual(['Weave in ends'])
    expect(sections[0].presteps.map((st) => st.t)).toEqual(['Cast on', '{tailles M, L}', 'Row 1', 'Row 2'])
  })

  it('une partie elle-même réservée à certaines tailles ne reçoit pas une étiquette qui vise toutes les tailles', () => {
    const { sections } = run([sec('Size L – 5XL', 'corps', [row('Row 1')]), sec('All sizes', 'pelote', [row('Row 2')])])
    expect(sections.map((x) => x.title)).toEqual(['Size L – 5XL', 'All sizes'])
    const { sections: ok } = run([sec('Body', 'corps', [row('Row 1')]), sec('All sizes', 'pelote', [row('Row 2')])])
    expect(ok.map((x) => x.title)).toEqual(['Body'])
  })

  it('une étiquette d\'un autre type de partie (« CORPS » derrière « ENCOLURE ») n\'est pas rattachée', () => {
    const { sections } = run([sec('ENCOLURE', 'encolure', [row('Row 1')]), sec('All sizes', 'corps', [row('Row 2')])])
    expect(sections.map((x) => x.title)).toEqual(['ENCOLURE', 'All sizes'])
  })

  it('le même type de partie, ou un type générique, est rattaché', () => {
    const { sections } = run([sec('ENCOLURE', 'encolure', [row('Row 1')]), sec('All sizes', 'encolure', [row('Row 2')]), sec('SECTION 4', 'pelote', [row('Row 3')])])
    expect(sections.map((x) => x.title)).toEqual(['ENCOLURE'])
  })
})
