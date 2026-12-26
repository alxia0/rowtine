import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
// Espion QUI APPELLE l'implémentation réelle par défaut (tous les tests existants du
// fichier restent inchangés) — sauf pour le test de preuve par mutation d'assemble.js:349
// ci-dessous, qui substitue PONCTUELLEMENT un retour (mockReturnValueOnce)
// pour injecter une variante de libellé qu'aucune page PDF réelle ne peut produire (cf.
// commentaire sur ce test : la grammaire de detectSizeLabels ne renvoie jamais un texte hors
// vocabulaire de taille comme seul élément).
vi.mock('@/utils/pdf-import/sizes', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, detectSizeLabels: vi.fn(actual.detectSizeLabels) }
})
import { buildReaderFromPages, parseAuthorLine } from '@/utils/pdf-import/assemble'
import { segmentSections } from '@/utils/pdf-import/segment'
import { computeConfidence } from '@/utils/pdf-import/confidence'
import { validateReader } from '@/utils/reader'
import { detectSizeLabels } from '@/utils/pdf-import/sizes'
import { patternToMd, mdToPattern } from '@/utils/pattern-md'

// Note : `fileURLToPath` + `path.join` (pas `new URL('./relative', import.meta.url)`,
// que Vite réécrit en référence d'asset), même contournement que pattern-md-roundtrip.spec.js.
const BRUME_FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'brume-v2')
const brumeFixture = (f) => readFileSync(join(BRUME_FIXTURES_DIR, f), 'utf8')

const L = (text, o = {}) => ({ text, size: 10, bold: false, y: 0, ...o })

const PAGES = [[
  L('Pull Exemple', { size: 24 }),
  L('Tailles : S (M) L'),
  L('ABRÉVIATIONS', { bold: true }),
  L('m. = maille(s)'),
  L('Corps', { bold: true, size: 14 }),
  L('Rang 1 : monter 104 (108) 112 m.'),
  L('Répéter ce rang 8 (9) 10 fois.'),
  L('Continuer en jersey jusqu’à 20 cm.'),
]]

describe('buildReaderFromPages', () => {
  it('produit un reader valide, sections travail seulement, référence remplie', () => {
    const { pattern, reader, warnings, confidence } = buildReaderFromPages(PAGES, { fileName: 'pull-exemple.pdf' })
    expect(validateReader(reader)).toEqual([])
    expect(warnings).toEqual([])
    expect(reader.sizeLabels).toEqual(['S', 'M', 'L'])
    // v2 : ABRÉVIATIONS est consommée par la référence ; la section titre « Pull
    // Exemple » ne portait que la ligne « Tailles : … », désormais consommée dans
    // le front-matter (sizeLabels) → section vide écartée. Titre conservé via
    // pattern.name, tailles via sizeLabels : aucune perte, sortie « travail seul ».
    expect(reader.sections.map((s) => s.title)).toEqual(['Corps'])
    expect(reader.reference.abbr['m.']).toBe('maille(s)')
    const corps = reader.sections[0]
    expect(corps.steps[0]).toMatchObject({ t: 'Rang 1 : monter {{0}} m.' })
    expect(corps.steps[1]).toMatchObject({ repeat: true, total: [8, 9, 10] })
    expect(pattern.name).toBe('Pull Exemple')
    expect(pattern.reader).toBe(reader)
    expect(confidence.level).toBe('high')
  })
  it('PDF quasi vide → repli mono-section fidèle, confiance basse', () => {
    const { reader, confidence } = buildReaderFromPages([[L('Trois mots seulement.')]], { fileName: 'x.pdf' })
    expect(validateReader(reader)).toEqual([])
    expect(reader.sizeLabels).toEqual(['Taille unique'])
    expect(confidence.level).toBe('low')
  })
  // Preuve par mutation qu'assemble.js:349 (`sizes:
  // isSingleSize(sizeLabels) ? [] : sizeLabels`) est bien branché sur le prédicat unifié,
  // pas resté sur l'ancien `sizeLabels[0] === 'Taille unique'` strict. Contrairement aux
  // trois autres sites unifiés (zip-import.js, LocalPdfImportView.vue, testables via une
  // entrée MD modifiée à la main), AUCUNE page PDF réelle ne peut faire remonter la variante
  // ici : `sizeLabels` (assemble.js:270) ne vaut jamais autre chose que le repli exact
  // `'Taille unique'` ou un vecteur détecté par `detectSizeLabels` (sizes.js), dont la
  // grammaire ne renvoie jamais un texte hors vocabulaire de taille comme unique libellé. On
  // substitue donc UNE fois le retour de `detectSizeLabels` (espion qui appelle
  // l'implémentation réelle partout ailleurs, cf. vi.mock en tête de fichier) pour injecter
  // la variante exactement là où assemble.js la reçoit, puis on vérifie l'effet sur la
  // sortie publique (`pattern.sizes`) — sans réécrire sizes.js pour produire un cas qu'il ne
  // peut structurellement pas produire lui-même.
  it('mutation : sizeLabels détecté en variante « taille unique » (minuscules) → pattern.sizes vide aussi (avec l’ancien === strict, resterait [\'taille unique\'])', () => {
    detectSizeLabels.mockReturnValueOnce({ labels: ['taille unique'], from: 'line' })
    const { pattern } = buildReaderFromPages(PAGES, { fileName: 'pull-exemple.pdf' })
    expect(pattern.sizes).toEqual([])
  })
  it('témoin : sans variante injectée, une vraie détection multi-tailles reste inchangée (l’espion rend la main à l’implémentation réelle)', () => {
    const { pattern } = buildReaderFromPages(PAGES, { fileName: 'pull-exemple.pdf' })
    expect(pattern.sizes).toEqual(['S', 'M', 'L'])
  })
  it('blocking : blocked=true + stats.multiColPages=1 quand une page porte une ligne multiCol (page ≥3 colonnes taguée par lines.js) ; blocked=false + multiColPages=0 sinon', () => {
    // même forme de page que le test « produit un reader valide » ci-dessus, avec une
    // ligne marquée multiCol: true (simule le tag posé par lines.js sur une page ≥3 colonnes)
    const pagesMultiCol = [[
      L('Pull Exemple', { size: 24, multiCol: true }),
      L('Tailles : S (M) L'),
      L('ABRÉVIATIONS', { bold: true }),
      L('m. = maille(s)'),
      L('Corps', { bold: true, size: 14 }),
      L('Rang 1 : monter 104 (108) 112 m.'),
      L('Répéter ce rang 8 (9) 10 fois.'),
      L('Continuer en jersey jusqu’à 20 cm.'),
    ]]
    const outBlocked = buildReaderFromPages(pagesMultiCol, { fileName: 'pull-exemple.pdf' })
    expect(outBlocked.blocking.blocked).toBe(true)
    expect(outBlocked.blocking.reasons).toContain('columns')
    expect(outBlocked.stats.multiColPages).toBe(1)

    // même page, sans multiCol : ne bloque pas → prouve que le test discrimine.
    const pagesNoMultiCol = [[
      L('Pull Exemple', { size: 24 }),
      L('Tailles : S (M) L'),
      L('ABRÉVIATIONS', { bold: true }),
      L('m. = maille(s)'),
      L('Corps', { bold: true, size: 14 }),
      L('Rang 1 : monter 104 (108) 112 m.'),
      L('Répéter ce rang 8 (9) 10 fois.'),
      L('Continuer en jersey jusqu’à 20 cm.'),
    ]]
    const outClean = buildReaderFromPages(pagesNoMultiCol, { fileName: 'pull-exemple.pdf' })
    expect(outClean.blocking.blocked).toBe(false)
    expect(outClean.stats.multiColPages).toBe(0)
  })
})

// Bug patron espagnol « Cotton Candy Dot » : un titre-instruction (« MANGA (HAZ
// DOS) » = « MANCHE, FAIRE 2 ») immédiatement suivi d'un autre titre capture 0
// ligne → l'ancien filtre final (`presteps?.length || lines.length`) le jetait
// SILENCIEUSEMENT, titre compris, alors que c'est une vraie perte d'info (le
// patron demande de faire 2 manches). Le contenu réel de la manche est ailleurs,
// correctement attribué à une autre section — seul CE titre disparaissait.
describe('buildReaderFromPages — titre-instruction sans contenu (bug MANGA (HAZ DOS))', () => {
  const PAGES_TITRE_VIDE = [[
    L('Patron Ejemplo', { size: 24 }),
    L('CUERPO', { bold: true, size: 14 }),
    L('Vuelta 1: montar 100 m.'),
    L('MANGA (HAZ DOS)', { bold: true, size: 14 }),
    L('ELÁSTICO', { bold: true, size: 14 }),
    L('Vuelta 1: montar 40 m.'),
  ]]

  it('segmentSections : « MANGA (HAZ DOS) » capture bien 0 ligne (titre immédiatement suivi d’un autre titre)', () => {
    const secs = segmentSections(PAGES_TITRE_VIDE)
    const manga = secs.find((s) => s.title === 'MANGA (HAZ DOS)')
    expect(manga).toBeTruthy()
    expect(manga.lines.length).toBe(0)
  })

  it('le titre-instruction survit dans le reader : pas de section « MANGA (HAZ DOS) » à part (elle capturait 0 ligne), mais son texte survit en remarque dans la section suivante', () => {
    const { reader } = buildReaderFromPages(PAGES_TITRE_VIDE, { fileName: 'ejemplo.pdf' })
    expect(reader.sections.some((s) => s.title === 'MANGA (HAZ DOS)')).toBe(false)
    const elastico = reader.sections.find((s) => s.title === 'ELÁSTICO')
    expect(elastico).toBeTruthy()
    expect(elastico.steps[0]).toMatchObject({ t: '**MANGA (HAZ DOS)**', note: true })
    // Le rang réel de la section suivante n'est pas perdu pour autant.
    expect(JSON.stringify(elastico.steps)).toMatch(/montar 40 m/)
  })

  it('dernière section vide sans suivante : fusionnée en fin de la section PRÉCÉDENTE', () => {
    const pages = [[
      L('Patron Ejemplo', { size: 24 }),
      L('CUERPO', { bold: true, size: 14 }),
      L('Vuelta 1: montar 100 m.'),
      L('MANGA (HAZ DOS)', { bold: true, size: 14 }),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'ejemplo.pdf' })
    expect(reader.sections.some((s) => s.title === 'MANGA (HAZ DOS)')).toBe(false)
    const cuerpo = reader.sections.find((s) => s.title === 'CUERPO')
    expect(cuerpo).toBeTruthy()
    expect(cuerpo.steps.at(-1)).toMatchObject({ t: '**MANGA (HAZ DOS)**', note: true })
  })
})

describe('buildReaderFromPages — un titre de section vide survit en remarque', () => {
  const steps = (reader, title) => reader.sections.find((s) => s.title === title).steps.map((st) => st.t)
  it('« S (M) L » et « CORPS » vides arrivent en tête de la section suivante', () => {
    const pages = [[
      L('Patron Ejemplo', { size: 24 }),
      L('S (M) L', { bold: true, size: 14 }),
      L('CORPS', { bold: true, size: 14 }),
      L('DOS', { bold: true, size: 14 }),
      L('Vuelta 1: montar 100 m.'),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'ejemplo.pdf' })
    expect(reader.sections.some((s) => s.title === 'CORPS')).toBe(false)
    expect(steps(reader, 'DOS').slice(0, 2)).toEqual(['**S (M) L**', '**CORPS**'])
  })
  it('un titre rescapé ne fait pas baisser la confiance', () => {
    const page = (extra) => [[
      L('Patron Ejemplo', { size: 24 }),
      ...extra,
      L('DOS', { bold: true, size: 14 }),
      L('Rang 1 : monter 100 m.'),
      L('Bien serrer les mailles de bord pour un joli fini.'),
    ]]
    const score = (extra) => buildReaderFromPages(page(extra), { fileName: 'x.pdf' }).confidence
    const title = (t) => L(t, { bold: true, size: 14 })
    expect(score([title('Diagramme C')])).toEqual(score([]))
  })
  it('« ¶ o o » (glyphes d’un diagramme) n’est pas du texte ; « POUCE » au-dessus d’un lien boutique en est', () => {
    const title = (t) => L(t, { bold: true, size: 14 })
    const { reader } = buildReaderFromPages([[L('Patron Ejemplo', { size: 24 })], [
      title('CORPS'), L('Rang 1 : monter 80 m.'), title('POUCE'), L('https://hobbii.fr/pouce'),
      title('¶ o o'), title('DOS'), L('Rang 1 : monter 100 m.'),
    ]], { fileName: 'x.pdf' })
    expect(steps(reader, 'DOS')).toEqual(['**POUCE**', expect.stringContaining('monter 100 m.')])
  })
  it('le nom du patron, celui de l’auteur et « Patron de tricot » en couverture ne sont pas répétés', () => {
    const pages = [
      [L('Lac Bleu', { size: 24 }), L('Patron de tricot', { bold: true, size: 14 }), L('Design: Ana Lind', { size: 10 })],
      [
        L('LAC BLEU', { bold: true, size: 14 }),
        L('ANA LIND', { bold: true, size: 14 }),
        L('Bon à savoir', { bold: true, size: 14 }),
        L('DOS', { bold: true, size: 14 }),
        L('Rang 1 : monter 100 m.'),
      ],
    ]
    const { pattern, reader } = buildReaderFromPages(pages, { fileName: 'lac.pdf' })
    expect(pattern.author).toBe('Ana Lind')
    expect(steps(reader, 'DOS')[0]).toBe('**Bon à savoir**')
    expect(JSON.stringify(reader.sections)).not.toMatch(/Patron de tricot|\*\*LAC|\*\*ANA/)
  })
})

// Légendes de photos, items numérotés d'une légende, jumeaux d'une légende gardée (bird-nest-es,
// frostwork-shawl-fr, hooked-on-you-scarf-es) : la section est vide parce que son contenu est fait d'images.
describe('buildReaderFromPages — titres de légende des sections vidées rescapés', () => {
  // bird-nest-es-cc24df92 : page photo-tuto en fin de document. « GUÍA » ouvre la page,
  // les légendes « Foto N Foto N+1 » s'enchaînent ; la seule section gardée de la page est
  // « Foto 4 » (sa ligne de contenu est « Foto 3 », désordre réel du PDF). Les titres vidés
  // rescapés deviennent des remarques : celles d'avant la section gardée en TÊTE de ses
  // steps, celles de la fin de document (plus de suivante) en QUEUE.
  const PAGES_BIRD = [
    [L('Bird Nest', { size: 24 })],
    [
      L('CUERPO DEL PAJARITO', { bold: true, size: 14 }),
      L('Vuelta 1: tejer 6 pb en el anillo mágico.'),
    ],
    [
      // Ordonnées réalistes (page photo : grands blancs entre rangées de légendes,
      // interligne modal 13 pour la ligne de corps) — des y tous à 0 rendent le gap
      // « ≥ 1,7×modalGap » trivialement vrai (0 ≥ 0) et promeuvent « Foto 3 » à tort
      // (piège documenté dans pdf-import-segment-titles.spec.js).
      L('GUÍA', { bold: true, size: 14, y: 740 }),
      L('Foto 1 Foto 2', { bold: true, size: 14, y: 700 }),
      L('Foto 4', { bold: true, size: 14, y: 660 }),
      L('Foto 3', { y: 647 }),
      L('Foto 5 Foto 6', { bold: true, size: 14, y: 607 }),
    ],
  ]

  it('bird-nest : « GUÍA », « Foto 1 Foto 2 » et « Foto 5 Foto 6 » survivent en remarques autour de la section gardée « Foto 4 »', () => {
    const { reader } = buildReaderFromPages(PAGES_BIRD, { fileName: 'bird-nest.pdf' })
    const foto4 = reader.sections.find((s) => s.title === 'Foto 4')
    expect(foto4).toBeTruthy()
    const ts = foto4.steps.map((s) => s.t)
    expect(ts).toContain('**GUÍA**')
    expect(ts).toContain('**Foto 1 Foto 2**')
    expect(ts).toContain('**Foto 5 Foto 6**')
    // Ordre : les pendantes de tête AVANT la ligne propre de la section, celles de
    // queue (dernière section vide sans suivante) APRÈS.
    expect(ts.indexOf('**GUÍA**')).toBeLessThan(ts.indexOf('Foto 3'))
    expect(ts.indexOf('**Foto 1 Foto 2**')).toBeLessThan(ts.indexOf('Foto 3'))
    expect(ts.indexOf('**Foto 5 Foto 6**')).toBeGreaterThan(ts.indexOf('Foto 3'))
    // Toujours des remarques, jamais des sections à part (même trajectoire que MANGA).
    for (const t of ['GUÍA', 'Foto 1 Foto 2', 'Foto 5 Foto 6']) {
      expect(reader.sections.some((s) => s.title === t)).toBe(false)
    }
  })

  it('bird-nest : le MD final porte les titres rescapés (critère de l’arbitrage)', async () => {
    const { patternToMd } = await import('@/utils/pattern-md/serialize')
    const { pattern, reader } = buildReaderFromPages(PAGES_BIRD, { fileName: 'bird-nest.pdf' })
    const { md } = patternToMd({ ...pattern, reader })
    expect(md).toContain('> **GUÍA**')
    expect(md).toContain('> **Foto 1 Foto 2**')
    expect(md).toContain('> **Foto 5 Foto 6**')
  })

  // frostwork-shawl-fr-c2955fea : légende du diagramme. Les items « 5. BT » (gardé, sa
  // ligne « 6. répéter »), « 7. T10AV » et « 8. T10AR » (vides : l'item suivant est
  // lui-même un titre, puis fin de document) — le corps tricote « T10AV »/« T10AR ».
  const PAGES_FROST = [
    [L('Frostwork', { size: 24 })],
    [
      L('CORPS', { bold: true, size: 14 }),
      L('Rang 1: monter 100 m.'),
    ],
    [
      L('LÉGENDE -', { bold: true, size: 14 }),
      L('1. gl1end'),
      L('5. BT', { bold: true, size: 14 }),
      L('6. répéter'),
      L('7. T10AV', { bold: true, size: 14 }),
      L('8. T10AR', { bold: true, size: 14 }),
    ],
  ]

  it('frostwork : les items « 7. T10AV » et « 8. T10AR » de la légende survivent en remarques de queue de la dernière section gardée', () => {
    const { reader } = buildReaderFromPages(PAGES_FROST, { fileName: 'frostwork.pdf' })
    const bt = reader.sections.find((s) => s.title === '5. BT')
    expect(bt).toBeTruthy()
    const ts = bt.steps.map((s) => s.t)
    // La ligne propre de « 5. BT » n'est pas perdue, et les deux items rescapés la suivent.
    expect(ts).toContain('6. répéter')
    expect(ts.indexOf('**7. T10AV**')).toBeGreaterThan(ts.indexOf('6. répéter'))
    expect(ts.indexOf('**8. T10AR**')).toBeGreaterThan(ts.indexOf('6. répéter'))
    expect(reader.sections.some((s) => s.title === '7. T10AV')).toBe(false)
    expect(reader.sections.some((s) => s.title === '8. T10AR')).toBe(false)
  })

  // hooked-on-you-scarf-es-2e13a0c8 : « Lado anverso » est la légende jumelle de
  // « Lado reverso » (gardée) ; les légendes « Foto N Foto N+1 » précèdent, vides.
  const PAGES_HOOKED = [
    [L('Hooked on You', { size: 24 })],
    [
      L('PATRÓN', { bold: true, size: 14 }),
      L('Vuelta 1: 30 pb.'),
    ],
    [
      L('Foto 1 Foto 2', { bold: true, size: 14 }),
      L('Foto 3 Foto 4', { bold: true, size: 14 }),
      L('Lado anverso', { bold: true, size: 14 }),
      L('Lado reverso', { bold: true, size: 14 }),
      L('La cara del lado reverso queda mirando hacia ti.'),
    ],
  ]

  it('hooked-on-you : « Lado anverso » (jumeau vide de « Lado reverso » gardé) survit en remarque, avec les légendes Foto', () => {
    const { reader } = buildReaderFromPages(PAGES_HOOKED, { fileName: 'hooked-on-you.pdf' })
    const reverso = reader.sections.find((s) => s.title === 'Lado reverso')
    expect(reverso).toBeTruthy()
    const ts = reverso.steps.map((s) => s.t)
    expect(ts).toContain('**Lado anverso**')
    expect(ts).toContain('**Foto 1 Foto 2**')
    expect(ts).toContain('**Foto 3 Foto 4**')
    // La ligne propre de « Lado reverso » est conservée, APRÈS les remarques de tête.
    expect(ts.indexOf('**Lado anverso**')).toBeLessThan(ts.indexOf('La cara del lado reverso queda mirando hacia ti.'))
    expect(reader.sections.some((s) => s.title === 'Lado anverso')).toBe(false)
  })

  // Creamohne p5 : les titres « Chart-E », « Chart-D », « Chart-D left » et « Chart-D right »
  // se suivent, chacun au-dessus de son diagramme rendu en image (aucune ligne de texte entre
  // eux). Seule « Chart-D right » garde une ligne (le pied de page). Les trois autres sont des
  // sections vides de même premier mot : la règle du jumeau parcourt toute la suite jusqu'à la
  // section gardée, pas seulement le voisin immédiat.
  const PAGES_CHARTS = [
    [L('Creamohne', { size: 24 })],
    [
      L('Instructions', { bold: true, size: 14, y: 700 }),
      L('Cast on 8 stitches and join in the round.', { y: 680 }),
      L('Work the charts as follows.', { y: 667 }),
    ],
    [
      L('Version 1.1 | January 2016 Creamohne | Herbert Niebling', { size: 10.5, y: 548.1 }),
      L('Chart-E', { y: 444.2 }),
      L('Chart-D', { y: 343.8 }),
      L('Chart-D left', { y: 213.6 }),
      L('Chart-D right', { y: 118.2 }),
      L('Copyright 2015. This work is licensed under Creative Commons.', { size: 6, y: 46.8 }),
    ],
  ]

  it('Creamohne : une suite de titres « Chart » vides se rattache à la section gardée de même premier mot, les quatre titres sont présents', () => {
    const { reader } = buildReaderFromPages(PAGES_CHARTS, { fileName: 'creamohne.pdf' })
    const all = reader.sections.flatMap((s) => [s.title, ...s.steps.map((st) => st.t)])
    for (const t of ['Chart-E', 'Chart-D', 'Chart-D left', 'Chart-D right']) {
      expect(all.some((x) => x === t || x === `**${t}**`)).toBe(true)
    }
    // Ordre relatif des trois titres rescapés (en remarques de tête de la section suivante).
    const iE = all.indexOf('**Chart-E**')
    const iD = all.indexOf('**Chart-D**')
    const iL = all.indexOf('**Chart-D left**')
    expect(iE).toBeGreaterThanOrEqual(0)
    expect(iE).toBeLessThan(iD)
    expect(iD).toBeLessThan(iL)
  })

  it('suite vers l\'arrière : « Chart-C » vide en fin de document, derrière « Chart-B » vide, se rattache à « Chart-A » gardée', () => {
    const pages = [
      PAGES_CHARTS[0],
      PAGES_CHARTS[1],
      [
        L('Chart-A', { y: 500 }),
        L('Work rows 1 to 24 of Chart-A.', { y: 487 }),
        L('Chart-B', { y: 300 }),
        L('Chart-C', { y: 150 }),
      ],
    ]
    const { reader } = buildReaderFromPages(pages, { fileName: 'creamohne.pdf' })
    const a = reader.sections.find((s) => s.title === 'Chart-A')
    expect(a).toBeTruthy()
    const ts = a.steps.map((s) => s.t)
    expect(ts).toContain('**Chart-B**')
    expect(ts).toContain('**Chart-C**')
  })

  it('suite coupée par un autre titre : « Chart-E » vide est gardé aussi', () => {
    const pages = [
      PAGES_CHARTS[0],
      PAGES_CHARTS[1],
      [
        L('Chart-E', { y: 444.2 }),
        L('Legend', { y: 343.8 }),
        L('Chart-D right', { y: 118.2 }),
        L('Copyright 2015. This work is licensed under Creative Commons.', { size: 6, y: 46.8 }),
      ],
    ]
    const { reader } = buildReaderFromPages(pages, { fileName: 'creamohne.pdf' })
    expect(JSON.stringify(reader.sections)).toContain('**Chart-E**')
  })

  // spring-spirits-kerchief-ru (corpus) : tableau de légende des symboles. « Symbols » puis une
  // ligne de tableau « K | Pattern rep » (deux cellules très écartées) se retrouvent titres vides
  // devant « YO Point of blocking » qui porte la suite. Leurs mots sont réels : ils survivent.
  it('légende en tableau : une ligne à deux cellules écartées et son titre « Symbols » vides ne sont pas perdus', () => {
    const pages = [
      [L('Spring Spirits Kerchief', { size: 24 })],
      [
        L('CORPS', { bold: true, size: 14, y: 700 }),
        L('Rang 1: monter 100 m.', { y: 680 }),
      ],
      [
        L('Symbols', { bold: true, size: 14, y: 500 }),
        {
          ...L('K Pattern rep', { bold: true, size: 14, y: 480 }),
          parts: [{ x: 514, text: 'K' }, { x: 661, text: 'Pattern rep' }],
        },
        L('YO Point of blocking', { bold: true, size: 14, y: 460 }),
        L('K2tog (knit 2 stitches together)', { y: 440 }),
      ],
    ]
    const { reader } = buildReaderFromPages(pages, { fileName: 'spring-spirits.pdf' })
    const all = JSON.stringify(reader.sections)
    expect(all).toContain('Symbols')
    expect(all).toContain('Pattern rep')
  })

  it('contre-test : une ligne à deux cellules écartées vide, sans intitulé « Symbols » avant elle, reste écartée', () => {
    const pages = [
      [L('Spring Spirits Kerchief', { size: 24 })],
      [
        L('CORPS', { bold: true, size: 14, y: 700 }),
        L('Rang 1: monter 100 m.', { y: 680 }),
      ],
      [
        {
          ...L('Taille Largeur', { bold: true, size: 14, y: 480 }),
          parts: [{ x: 514, text: 'Taille' }, { x: 661, text: 'Largeur' }],
        },
        L('Finitions', { bold: true, size: 14, y: 460 }),
        L('Rabattre toutes les mailles.', { y: 440 }),
      ],
    ]
    const { reader } = buildReaderFromPages(pages, { fileName: 'mesures.pdf' })
    expect(JSON.stringify(reader.sections)).not.toContain('Taille Largeur')
  })

  it('titre du patron répété en tête de page à des hauteurs différentes : ni section, ni coupure de la pièce', () => {
    const page = (y, a, b) => [L('Lac Bleu 27', { bold: true, size: 18, y }), L(a, { y: 640 }), L(b, { y: 60 })]
    const { pattern, reader } = buildReaderFromPages([
      [L('Lac Bleu 27', { bold: true, size: 24, y: 760 }), L('DOS', { bold: true, size: 14, y: 640 }), L('Rang 1 : monter 40 m.', { y: 620 }), L('Rang 2 : tricoter à l’envers.', { y: 60 })],
      page(780, 'Rang 3 : tricoter à l’endroit.', 'Rang 4 : tricoter à l’envers.'), page(700, 'Rang 5 : tricoter à l’endroit.', 'Rang 6 : rabattre.'),
    ], { fileName: 'lac.pdf' })
    expect(pattern.name).toBe('Lac Bleu 27')
    expect(reader.sections.map((s) => [s.title, s.steps.length])).toEqual([['DOS', 6]])
  })

  // Contre-tests : le bruit que le mécanisme ferme reste jeté (inventaire complet des
  // sections vides des 26 témoins du banc, re-vérifié jeté avec le rescapture élargi).
  it('titre vide qui n’est qu’une adresse de site ou un numéro de page : écarté, pas gardé en remarque', () => {
    const text = (t) => JSON.stringify(buildReaderFromPages([
      [L('Lac Bleu', { bold: true, size: 24, y: 760 }), L('DOS', { bold: true, size: 14, y: 700 }), L('Rang 1 : tricoter 40 m.', { y: 680 }), L(t, { bold: true, size: 14, y: 400 })],
      [L('DEVANT', { bold: true, size: 14, y: 700 }), L('Rang 1 : tricoter 20 m.', { y: 680 })],
    ], { fileName: 'lac.pdf' }).reader)
    for (const t of ['WWW.EXEMPLE.FR', 'EXEMPLE.COM', 'Page 2 sur 4', 'Seite 2 von 4', '© 2024 Atelier Lac']) expect(text(t)).not.toContain(t)
    expect(text('Diagramme C')).toContain('**Diagramme C**')
    expect(text('EXEMPLE.COM/VIDEO')).toContain('**EXEMPLE.COM/VIDEO**')
  })
  it('contre-test bandeau : « HASHTAGS PARA LAS REDES » + « SOCIALES » au-dessus d’un hashtag retiré restent écartés', () => {
    const pages = [
      [L('Pull Ejemplo', { size: 24 })],
      [
        L('HASHTAGS PARA LAS REDES', { bold: true, size: 14 }),
        L('SOCIALES', { bold: true, size: 14 }),
        L('#pullejemplo'),
      ],
      [
        L('CUERPO', { bold: true, size: 14 }),
        L('Vuelta 1: montar 100 m.'),
      ],
    ]
    const { reader } = buildReaderFromPages(pages, { fileName: 'ejemplo.pdf' })
    const allText = JSON.stringify(reader.sections)
    expect(allText).not.toMatch(/HASHTAGS/)
    expect(allText).not.toMatch(/SOCIALES/)
  })

  it('« Pattern » vide après une section « PATTERN » gardée survit en remarque', () => {
    const pages = [
      [L('Cardigan Ejemplo', { size: 24 })],
      [
        L('PATTERN', { bold: true, size: 14 }),
        L('Row 1: knit all sts.'),
        L('Pattern', { bold: true, size: 14 }),
        L('BODY', { bold: true, size: 14 }),
        L('Row 2: purl all sts.'),
      ],
    ]
    const { reader } = buildReaderFromPages(pages, { fileName: 'cardigan.pdf' })
    const body = reader.sections.find((s) => s.title === 'BODY')
    expect(body).toBeTruthy()
    expect(body.steps[0].t).toBe('**Pattern**')
  })

  it('« Photo 1 Photo 2 Photo 3 » vide, sans voisine de légende, survit en remarque', () => {
    const pages = [
      [L('Ensemble Exemple', { size: 24 })],
      [
        L('INFO ET CONSEILS', { bold: true, size: 14 }),
        L('Un ensemble rapide et amusant.'),
        L('Photo 1 Photo 2 Photo 3', { bold: true, size: 14 }),
        L('POIGNET', { bold: true, size: 14 }),
        L('Tour 1: 10 mc.'),
      ],
    ]
    const { reader } = buildReaderFromPages(pages, { fileName: 'ensemble.pdf' })
    const poignet = reader.sections.find((s) => s.title === 'POIGNET')
    expect(poignet.steps[0].t).toBe('**Photo 1 Photo 2 Photo 3**')
  })
})

// Bug section fantôme (vérifié sur deux PDF réels : Martha -
// Blouse with lace pattern (de) et Spring Flora - Neck Warmer (en)) : la ligne auteur
// (« X | Hobbii Design ») est déjà correctement capturée dans pattern.author, mais
// reflowLines COPIE chaque objet ligne (`{ ...l }`) — le flag `consumed` posé sur la
// ligne ORIGINALE de cleanPages par la détection d'auteur devient invisible au filtre
// final, qui s'applique aux COPIES issues du reflow. La ligne auteur survit donc,
// dupliquée, dans le corps (ici : en note de la section Présentation).
describe('buildReaderFromPages — ligne auteur retirée du corps (pas de doublon, bug section fantôme)', () => {
  const PAGES_AUTEUR = [[
    L('Cardigan Exemple', { size: 24 }),
    L('INFORMATIONS', { bold: true, size: 14 }),
    L('Sys Fredens | Hobbii Design'),
    L('Un joli cardigan pour l’automne.'),
    L('CORPS', { bold: true, size: 14 }),
    L('Rang 1 : monter 100 m.'),
  ]]

  it('capture l’auteur dans pattern.author ET le retire du corps (aucun doublon dans Présentation)', () => {
    const { pattern, reader } = buildReaderFromPages(PAGES_AUTEUR, { fileName: 'cardigan-exemple.pdf' })
    expect(pattern.author).toBe('Sys Fredens | Hobbii Design')
    const presentation = reader.sections.find((s) => s.title === 'Présentation')
    expect(presentation).toBeTruthy()
    const allText = JSON.stringify(presentation.steps)
    expect(allText).not.toMatch(/Sys Fredens/)
    expect(allText).toMatch(/joli cardigan/)
  })
})

// Divergence constatée (tidepool-tee-es et 3 autres témoins) : consolidateIntro
// construisait le bloc « Présentation » en copiant le texte brut des lignes, SANS jamais
// appeler applySizeVectors — contrairement à linesToSteps (steps.js), qui l'applique à
// TOUTES les autres sections. Une ligne du préambule portant un vecteur multi-tailles
// cohérent (nombre de valeurs === n) ressortait donc sans `{{i}}` ni `c` : le lecteur ne
// produit aucun jeton de comptage sur cette ligne (toutes les tailles mélangées), et
// parseIntro (pattern-md/parse.js) — qui APPLIQUE la grammaire des vecteurs au re-parse —
// resérialise le MD en notation alternée : le document n'est pas stable au premier
// aller-retour. Vérifié en instrumentant buildReaderFromPages sur le PDF témoin
// tidepool-tee-es-25fecf39 avant ce correctif : le step de Présentation
// portait `"136 (144, 160, ...) pts"` verbatim, sans champ `c`.
describe('buildReaderFromPages — vecteur multi-tailles dans le préambule (bloc Présentation)', () => {
  const PAGES_INTRO_VECTOR = [[
    L('Pull Exemple', { size: 24 }),
    L('Tailles : S (M) L'),
    L('INFORMATIONS', { bold: true, size: 14 }),
    L('Monte 104 (108) 112 m. avec la couleur A.'),
    L('CORPS', { bold: true, size: 14 }),
    L('Rang 1 : monter 104 (108) 112 m.'),
  ]]

  it('applique la grammaire des vecteurs à une ligne du préambule (même mécanisme que linesToSteps)', () => {
    const { reader } = buildReaderFromPages(PAGES_INTRO_VECTOR, { fileName: 'pull-exemple.pdf' })
    expect(reader.sizeLabels).toEqual(['S', 'M', 'L'])
    const presentation = reader.sections.find((s) => s.title === 'Présentation')
    expect(presentation).toBeTruthy()
    const step = presentation.steps.find((s) => /Monte/.test(s.t))
    expect(step).toMatchObject({ t: 'Monte {{0}} m. avec la couleur A.', note: true })
    expect(step.c).toEqual([[104, 108, 112]])
  })

  // Règle de non-invention (§4.2, appliquée par applySizeVectors lui-même) : un vecteur dont
  // le nombre de valeurs ne correspond PAS au nombre de tailles détectées (ici n=3) ne doit
  // jamais être transformé — la ligne reste verbatim, sans `c`.
  it('ne transforme PAS un vecteur dont le nombre de valeurs ne correspond pas à n (non-invention)', () => {
    const PAGES_MISMATCH = [[
      L('Pull Exemple', { size: 24 }),
      L('Tailles : S (M) L'),
      L('INFORMATIONS', { bold: true, size: 14 }),
      L('Monte 104 (108, 112, 120) m. avec la couleur A.'),
      L('CORPS', { bold: true, size: 14 }),
      L('Rang 1 : monter 104 (108) 112 m.'),
    ]]
    const { reader } = buildReaderFromPages(PAGES_MISMATCH, { fileName: 'pull-exemple.pdf' })
    const presentation = reader.sections.find((s) => s.title === 'Présentation')
    const step = presentation.steps.find((s) => /Monte/.test(s.t))
    expect(step).toMatchObject({ t: 'Monte 104 (108, 112, 120) m. avec la couleur A.', note: true })
    expect(step.c ?? []).toEqual([])
  })

  // Même lacune dans la boucle `extraNotes` de buildReaderFromPages (lignes non-glossaire
  // rejetées d'une section abbr sur-étendue, cf. extractReference) : elles
  // rejoignent aussi le bloc Présentation, par le même chemin `consolidateIntro`.
  it('applique aussi la grammaire des vecteurs aux notes récupérées (extraNotes, ligne rejetée d’une section abbr)', () => {
    const PAGES_EXTRA_NOTE = [[
      L('Pull Exemple', { size: 24 }),
      L('Tailles : S (M) L'),
      L('ABRÉVIATIONS', { bold: true }),
      L('m. = maille(s)'),
      L('Taille S/M: Répéter le rang 8 (9) 10 fois. Continuer ensuite avec la couleur B.'),
      L('CORPS', { bold: true, size: 14 }),
      L('Rang 1 : monter 104 (108) 112 m.'),
    ]]
    const { reader } = buildReaderFromPages(PAGES_EXTRA_NOTE, { fileName: 'pull-exemple.pdf' })
    const presentation = reader.sections.find((s) => s.title === 'Présentation')
    expect(presentation).toBeTruthy()
    const step = presentation.steps.find((s) => /Répéter/.test(s.t))
    expect(step).toBeTruthy()
    expect(step.t).toBe('Taille S/M: Répéter le rang {{0}} fois. Continuer ensuite avec la couleur B.')
    expect(step.c).toEqual([[8, 9, 10]])
  })
})

// Bug PDF réel « Metorit - Asymmetrical Shawl » (es, hobbii) : le pied de page
// « Metorit - Hobbii Design, Sys Fredens - Copyright © 2020   Página N » est répété
// sur chaque page (mention copyright → NOISE_RES le retire ; en plus répété en bande
// basse de page → le mécanisme de ligne structurelle répétée le retirerait aussi,
// indépendamment). stripBoilerplate() élimine donc cette ligne AVANT que la détection
// d'auteur (qui lisait jusqu'ici cleanPages) ne puisse jamais la voir : pattern.author
// restait vide, aucune ligne « author: » dans le front-matter produit. Le nom de la
// designer doit être capté malgré la suppression légitime de la ligne (pur pied de
// page, pas du contenu de patron — elle ne doit PAS survivre dans le corps).
describe('buildReaderFromPages — auteur capté depuis un pied de page copyright (bug Metorit, ligne éliminée par stripBoilerplate)', () => {
  const FOOTER = 'Metorit - Hobbii Design, Sys Fredens - Copyright © 2020   Página '
  const PAGES_METORIT = [
    [
      L('Metorit', { size: 24, y: 800 }),
      L('INFORMACIÓN', { bold: true, size: 14, y: 700 }),
      L('Un precioso chal asimétrico.', { y: 650 }),
      L('CUERPO', { bold: true, size: 14, y: 600 }),
      L('Vuelta 1: montar 100 m.', { y: 550 }),
      L(FOOTER + '1', { y: 10 }),
    ],
    [
      L('Vuelta 2: tejer del derecho.', { y: 550 }),
      L(FOOTER + '2', { y: 10 }),
    ],
  ]

  it('pattern.author capte « Sys Fredens | Hobbii Design » malgré le pied de page filtré comme bruit', () => {
    const { pattern, reader } = buildReaderFromPages(PAGES_METORIT, { fileName: 'metorit.pdf' })
    expect(pattern.author).toBe('Sys Fredens | Hobbii Design')
    // Le pied de page reste un pur artefact d'édition : il ne doit PAS survivre dans le corps.
    const allText = JSON.stringify(reader.sections)
    expect(allText).not.toMatch(/Copyright/)
    expect(allText).not.toMatch(/Sys Fredens/)
  })

  // Un auteur trouvé sur les pages brutes n'est pas écrasé par une consigne « Conception : … », qui reste au corps.
  it('une consigne « Conception : … » ne remplace pas l’auteur du pied de page et reste dans le corps', () => {
    const pages = PAGES_METORIT.map((p) => p.map((l) => ({ ...l })))
    pages[1].splice(1, 0, L('Conception : tricoter le dos et le devant séparément.', { y: 500 }))
    const { pattern, reader } = buildReaderFromPages(pages, { fileName: 'metorit.pdf' })
    expect(pattern.author).toBe('Sys Fredens | Hobbii Design')
    expect(JSON.stringify(reader.sections)).toContain('tricoter le dos et le devant séparément')
  })
})

// Bug PDF réel « Knitted Crown Headband » (es, hobbii, palier 8/8) : 3e variante
// du même bug (cf. HOBBII_COMMA_RE/GENERIC_COMMA_COPYRIGHT_RE dans assemble.js). Pied de
// page « Hobbii Friends - My Favourite Stitches, Katharina Müller - Copyright © 2021
// Página N » (texte VERBATIM du PDF, vérifié pdftotext) — le nom de collection avant la
// virgule N'EST PAS « Hobbii Design » (contrairement au cas Metorit ci-dessus), donc
// HOBBII_COMMA_RE seule ne le capte jamais, quel que soit son plafond/ancrage. Bout-en-bout
// (contrairement aux tests unitaires parseAuthorLine de mdlab-engine.spec.js) : prouve que
// (a) le pied de page répété est bien éliminé par stripBoilerplate AVANT que la détection
// d'auteur sur cleanPages ne puisse le voir, (b) la détection en lecture seule sur les pages
// BRUTES capte quand même le nom, (c) aucun suffixe « | Hobbii Design » n'est fabriqué
// (marque réelle différente) — conforme à l'oracle de référence -ideal.md du corpus.
describe('buildReaderFromPages — auteur capté depuis un pied de page copyright, collection arbitraire (3e variante du bug auteur, bug knitted-crown-headband-es-a5a5513c)', () => {
  const FOOTER = 'Hobbii Friends - My Favourite Stitches, Katharina Müller - Copyright © 2021   Página '
  const PAGES_KNITTED_CROWN = [
    [
      L('Knitted Crown - Diadema', { size: 24, y: 800 }),
      L('MATERIALES', { bold: true, size: 14, y: 700 }),
      L('1 ovillo de Mohair Delight, color 21.', { y: 650 }),
      L('DIADEMA', { bold: true, size: 14, y: 600 }),
      L('Vuelta 1: monta 78 puntos.', { y: 550 }),
      L(FOOTER + '1', { y: 10 }),
    ],
    [
      L('Vuelta 2: teje del derecho.', { y: 550 }),
      L(FOOTER + '2', { y: 10 }),
    ],
  ]

  it('pattern.author capte « Katharina Müller » (sans suffixe fabriqué) malgré le pied de page filtré comme bruit', () => {
    const { pattern, reader } = buildReaderFromPages(PAGES_KNITTED_CROWN, { fileName: 'knitted-crown.pdf' })
    expect(pattern.author).toBe('Katharina Müller')
    // Le pied de page reste un pur artefact d'édition : il ne doit PAS survivre dans le corps.
    const allText = JSON.stringify(reader.sections)
    expect(allText).not.toMatch(/Copyright/)
    expect(allText).not.toMatch(/Katharina Müller/)
  })
})

// reader.easeHint : câblé bout en bout (meta.js/parse.js/ReaderView.vue) mais jamais
// peuplé par le moteur PDF (codé en dur à '' dans assemble.js) — bug SYSTÉMIQUE découvert
// sur le corpus réel de 40 patrons (palier 8/8,
// « Picnic - Children's Top »). Texte du fixture ci-dessous VERBATIM du PDF réel
// (picnic-children-s-top-de-2e607227.pdf, page 1, section « MAẞE ») ; cf. ease.js pour
// les autres langues du vocabulaire fermé (unit tests dédiés, pdf-import-ease.spec.js).
describe('buildReaderFromPages — easeHint (aisance)', () => {
  const PAGES_PICNIC = [[
    L('Picnic - Kinder-Top', { size: 24 }),
    L('MATERIAL', { bold: true, size: 14 }),
    L('Häkelnadel 4 mm'),
    L('GRÖSSE', { bold: true, size: 14 }),
    L('2 Jahre (4 Jahre) (6 Jahre)'),
    L('MAẞE', { bold: true, size: 14 }),
    L('Weite: 55 (60) (64,5) cm'),
    L('Länge: 31,5 (34) (36) cm'),
    L('Das Stück ist mit einem Bewegungsspielraum von 2-7 cm konzipiert.'),
    L('INFORMATION ZUR ANLEITUNG', { bold: true, size: 14 }),
    L('Das Picnic-Kindertop besteht aus zwei in der Runde gehäkelten Quadraten.'),
    L('RUMPF', { bold: true, size: 14 }),
    L('Runde 1: 5 Lm, 4 Stb in den Ring.'),
  ]]

  it('capte la phrase d’aisance du bloc mesures (perte P0 vérifiée sur « Picnic - Kinder-Top »)', () => {
    const { reader } = buildReaderFromPages(PAGES_PICNIC, { fileName: 'picnic.pdf' })
    expect(reader.easeHint).toBe('Das Stück ist mit einem Bewegungsspielraum von 2-7 cm konzipiert.')
    // Warnings inchangés (n'introduit pas d'invalidité de reader) et pas de perte du reste.
    expect(validateReader(reader)).toEqual([])
  })

  it('non-régression : aucune mention d’aisance dans le PDF → easeHint reste vide (comportement historique)', () => {
    const { reader } = buildReaderFromPages(PAGES, { fileName: 'pull-exemple.pdf' })
    expect(reader.easeHint).toBe('')
  })
})

// Bug réel Mia Cardigan (English) v1.1 (premier correctif) : la phrase d'aisance atterrit dans la section « Gauge »
// (ref='echantillon'), pas dans « Sizes » (ref='mesures'). detectEaseHint balaie
// désormais aussi ce bloc — mais contrairement à 'mesures' (toujours écarté de `work`,
// sans autre destination), 'echantillon' EST rendu ailleurs : extractReference()
// (reference.js:1261) déverse verbatim toute ligne non consommée d'une section
// ref==='echantillon' dans reference.gauge → onglet « Matériel & échantillon »
// (reader-reference.js). Sans consommer explicitement la ligne promue, elle ressurgit
// donc DUPLIQUÉE (une fois dans easeHint, une fois dans reference.tabs) — vu sur
// un appareil de test (la même phrase lue 2 fois). Texte VERBATIM du PDF réel.
describe('buildReaderFromPages — la phrase promue en easeHint ne se duplique plus dans le bloc Echantillon', () => {
  const EASE_SENTENCE = 'Mia Cardigan is designed to have approximately 21-22.5 cm of positive ease, meaning it is designed to be approximately 21-22.5 cm larger in circumference than your bust measurement.'
  const PAGES_MIA_GAUGE = [[
    L('Mia Cardigan', { size: 24 }),
    L('GAUGE', { bold: true, size: 14 }),
    L('21 sts x 28 rows in stockinette stitch on 4mm needles = 10 x 10 cm after blocking'),
    L('Size guide'),
    L(EASE_SENTENCE),
    L('BODY', { bold: true, size: 14 }),
    L('Row 1: cast on 100 sts.'),
    L('Row 2: knit every row.'),
  ]]

  it('la phrase reste verbatim et complète dans easeHint, et disparaît du bloc Echantillon (pas de doublon)', () => {
    const { reader } = buildReaderFromPages(PAGES_MIA_GAUGE, { fileName: 'mia-gauge.pdf' })
    expect(reader.easeHint).toBe(EASE_SENTENCE)
    const allReference = JSON.stringify(reader.reference)
    expect(allReference).not.toMatch(/positive ease/)
    // Pas une perte de contenu : le reste du bloc Echantillon (jauge, « Size guide »)
    // survit — seule la phrase déjà promue en easeHint a été retirée.
    expect(allReference).toMatch(/stockinette stitch/)
    expect(allReference).toMatch(/Size guide/)
  })
})

// Une remarque étiquetée (REMARK_LABEL_RE) est une ligne classée avec succès : elle compte comme structurée pour la confiance.
describe('buildReaderFromPages, une remarque étiquetée ne pénalise plus le stepScore', () => {
  const PAGES_NOTE = [[
    L('Pull Exemple', { size: 24 }),
    L('Corps', { bold: true, size: 14 }),
    L('Rang 1 : tricoter 10 m.'),
    L('Rang 2 : tricoter 10 m.'),
    L('Note : vérifier la jauge avant de continuer.'),
  ]]
  it('une section à 2 rangs + 1 « Note : » compte la remarque en plus (3), stepScore à 1', () => {
    const { stats } = buildReaderFromPages(PAGES_NOTE, { fileName: 'x.pdf' })
    expect(stats.totalLines).toBe(3)
    expect(stats.structuredLines).toBe(3)
    expect(stats.bySection.corps).toBe(100)
  })
  it('une remarque étiquetée en gras (enrobée « **…** ») compte aussi comme ligne structurée', () => {
    const pagesBold = [[
      L('Pull Exemple', { size: 24 }),
      L('Corps', { bold: true, size: 14 }),
      L('Rang 1 : tricoter 10 m.'),
      L('Rang 2 : tricoter 10 m.'),
      L('Note : vérifier la jauge avant de continuer.', { bold: true }),
    ]]
    const { stats } = buildReaderFromPages(pagesBold, { fileName: 'x.pdf' })
    expect(stats.totalLines).toBe(3)
    expect(stats.structuredLines).toBe(3)
    expect(stats.bySection.corps).toBe(100)
  })
})

describe('computeConfidence', () => {
  it('pondère sections connues, lignes structurées, vecteurs et warnings', () => {
    const c = computeConfidence({
      stats: { sectionsTotal: 4, sectionsKnown: 4, totalLines: 20, structuredLines: 18, vectorsSeen: 6, vectorsOk: 6, bySection: {} },
      warnings: [],
    })
    expect(c.global).toBeGreaterThanOrEqual(85)
    expect(c.level).toBe('high')
  })
  it('warnings et sections inconnues font chuter le score', () => {
    const c = computeConfidence({
      stats: { sectionsTotal: 3, sectionsKnown: 0, totalLines: 20, structuredLines: 2, vectorsSeen: 4, vectorsOk: 1, bySection: {} },
      warnings: ['a', 'b', 'c', 'd', 'e'],
    })
    expect(c.level).toBe('low')
  })
})

describe('buildReaderFromPages — glossaire en colonnes', () => {
  it('remplit le bloc Abréviations depuis un glossaire à deux colonnes sans séparateur', () => {
    // Page 1 : titre de rubrique + 4 entrées alignées (positions du PDF crossbody réel).
    const page = [
      { text: 'Abréviations et définitions', size: 12, bold: false, y: 537, parts: [{ x: 48, text: 'Abréviations et définitions' }] },
      { text: 'm Maille(s)', size: 9, bold: false, y: 520, parts: [{ x: 48, text: 'm' }, { x: null, text: ' ' }, { x: 102, text: 'Maille(s)' }] },
      { text: 'bc Boucle centre', size: 9, bold: false, y: 509, parts: [{ x: 48, text: 'bc' }, { x: null, text: ' ' }, { x: 102, text: 'Boucle centre' }] },
      { text: 'mc Maille coulée', size: 9, bold: false, y: 498, parts: [{ x: 48, text: 'mc' }, { x: null, text: ' ' }, { x: 102, text: 'Maille coulée' }] },
      { text: 'ms Maille serrée', size: 9, bold: false, y: 487, parts: [{ x: 48, text: 'ms' }, { x: null, text: ' ' }, { x: 102, text: 'Maille serrée' }] },
    ]
    const { reader } = buildReaderFromPages([page], { fileName: 'x.pdf' })
    // Forme vérifiée du champ : `abbr` est un OBJET clé → définition, `abbrFull` la liste
    // ordonnée de paires. Ne pas changer cette structure.
    expect(reader.reference.abbr).toEqual({
      m: 'Maille(s)', bc: 'Boucle centre', mc: 'Maille coulée', ms: 'Maille serrée',
    })
    expect(reader.reference.abbrFull.map((p) => p[0])).toEqual(['m', 'bc', 'mc', 'ms'])
  })

  // Régression réelle trouvée en câblant ce travail (Mia_Cardigan__English__v1.1, patron
  // de référence) : ce glossaire a un vrai séparateur « = » sur CHAQUE ligne, mais les
  // abscisses du signe « = » s'alignent PAR HASARD à ±1pt sur 3 lignes de longueur de clé
  // voisine (st(s)/wyif/M1L, x≈57.99/57.06/58.93) — assez pour que readColumnGlossary
  // (conçu pour un glossaire SANS aucun séparateur) détecte à tort une fausse colonne et
  // ne rende que 4 entrées, les 11 autres fuyant en notes agglutinées et un pavé de prose
  // parasite dans l'intro. Fixture = géométrie VERBATIM extraite du vrai PDF (x/y réels,
  // dump via pdf-import/node.mjs). Le garde-fou d'assemble.js (comparaison sepLines vs
  // g.entries.length) doit laisser ce patron au mécanisme séparateur existant, intact.
  it('un vrai glossaire « clé = déf » (Mia_Cardigan, séparateur sur chaque ligne) n’est PAS confondu avec un glossaire en colonnes malgré un faux vote d’alignement', () => {
    const MIA_ABBR_LINES = [
      { text: 'Abbreviations', size: 14, bold: true, y: 645, parts: [{ x: 36.95, text: 'Abbreviations' }] },
      { text: 'BOR = beginning of round', size: 10.08, bold: false, y: 632.1392000000001, parts: [{ x: 36.950552, text: 'BOR' }, { x: 58.670936, text: ' ' }, { x: 61.1156, text: '= beginning of round' }] },
      { text: 'RS = right side', size: 10.08, bold: false, y: 619.1792, parts: [{ x: 36.950552, text: 'RS' }, { x: 49.06872800000001, text: ' ' }, { x: 51.530648, text: '= right side' }] },
      { text: 'WS = wrong side', size: 10.08, bold: false, y: 606.4592, parts: [{ x: 36.950552, text: 'WS' }, { x: 51.051464, text: ' ' }, { x: 53.513072, text: '= wrong side' }] },
      { text: 'k = knit', size: 10.08, bold: false, y: 593.4992000000001, parts: [{ x: 36.950552, text: 'k' }, { x: 42.303031999999995, text: ' ' }, { x: 44.763056, text: '= knit' }] },
      { text: 'p = purl', size: 10.08, bold: false, y: 580.5392, parts: [{ x: 36.950552, text: 'p' }, { x: 42.514711999999996, text: ' ' }, { x: 44.973031999999996, text: '= purl' }] },
      { text: 'sl = slip stitch purlwise', size: 10.08, bold: false, y: 567.5792, parts: [{ x: 36.950552, text: 'sl' }, { x: 43.736408, text: ' ' }, { x: 46.218128, text: '= slip stitch purlwise' }] },
      { text: 'st(s) = stitch(es)', size: 10.08, bold: false, y: 554.6192000000001, parts: [{ x: 36.950552, text: 'st(s)' }, { x: 55.51589599999999, text: ' ' }, { x: 57.985712, text: '= stitch(es)' }] },
      { text: 'sk = slip 1 stitch knitwise, return stitch back to the left needle', size: 10.08, bold: false, y: 541.6592, parts: [{ x: 36.950552, text: 'sk' }, { x: 46.468087999999995, text: ' ' }, { x: 48.928088, text: '= slip 1 stitch knitwise, return stitch back to the left needle' }] },
      { text: 'wyif = with yarn in front', size: 10.08, bold: false, y: 528.6992, parts: [{ x: 36.950552, text: 'wyif' }, { x: 54.579679999999996, text: ' ' }, { x: 57.057992, text: '= with yarn in front' }] },
      { text: 'k2tog = knit two stitches together', size: 10.08, bold: false, y: 515.7392, parts: [{ x: 36.950552, text: 'k2tog' }, { x: 60.749432, text: ' ' }, { x: 63.200551999999995, text: '= knit two stitches together' }] },
      { text: 'tbl = through the back loop', size: 10.08, bold: false, y: 502.77920000000006, parts: [{ x: 36.950552, text: 'tbl' }, { x: 48.219992, text: ' ' }, { x: 50.70056, text: '= through the back loop' }] },
      { text: 'M1L = Make 1 Left; work an increase by inserting the left', size: 10.08, bold: false, y: 489.8192, parts: [{ x: 36.950552, text: 'M1L' }, { x: 56.479544000000004, text: ' ' }, { x: 58.928096, text: '= Make 1 Left; work an increase by inserting the left' }] },
      { text: 'needle under the strand between the stitches from front to', size: 10.08, bold: false, y: 476.85920000000004, parts: [{ x: 36.950552, text: 'needle under the strand between the stitches from front to' }] },
      { text: 'back and knitting it through the back loop.', size: 10.08, bold: false, y: 464.1392000000001, parts: [{ x: 36.950552, text: 'back and knitting it through the back loop.' }] },
      { text: 'M1Lp = Make 1 Left purl; work an increase by inserting the', size: 10.08, bold: false, y: 451.17920000000004, parts: [{ x: 36.950552, text: 'M1Lp' }, { x: 61.99532, text: ' ' }, { x: 64.450568, text: '= Make 1 Left purl; work an increase by inserting the' }] },
      { text: 'left needle under the strand between the stitches from front to', size: 10.08, bold: false, y: 438.21920000000006, parts: [{ x: 36.950552, text: 'left needle under the strand between the stitches from front to' }] },
      { text: 'back and purling it through the back loop.', size: 10.08, bold: false, y: 425.2592000000001, parts: [{ x: 36.950552, text: 'back and purling it through the back loop.' }] },
      { text: 'M1R = Make 1 Right; work an increase by inserting the left', size: 10.08, bold: false, y: 412.29920000000004, parts: [{ x: 36.950552, text: 'M1R' }, { x: 57.114584, text: ' ' }, { x: 59.553104, text: '= Make 1 Right; work an increase by inserting the left' }] },
      { text: 'needle under the strand between the stitches from back to', size: 10.08, bold: false, y: 399.33920000000006, parts: [{ x: 36.950552, text: 'needle under the strand between the stitches from back to' }] },
      { text: 'front and knitting it through the front loop.', size: 10.08, bold: false, y: 386.3792000000001, parts: [{ x: 36.950552, text: 'front and knitting it through the front loop.' }] },
      { text: 'M1Rp = Make 1 Right purl; work an increase by inserting the', size: 10.08, bold: false, y: 373.41920000000005, parts: [{ x: 36.950552, text: 'M1Rp' }, { x: 62.62028, text: ' ' }, { x: 65.07555199999999, text: '= Make 1 Right purl; work an increase by inserting the' }] },
      { text: 'left needle under the strand between the stitches from back to', size: 10.08, bold: false, y: 360.45920000000007, parts: [{ x: 36.950552, text: 'left needle under the strand between the stitches from back to' }] },
      { text: 'front and purling it through the front loop.', size: 10.08, bold: false, y: 347.49920000000003, parts: [{ x: 36.950552, text: 'front and purling it through the front loop.' }] },
    ]
    const { reader } = buildReaderFromPages([MIA_ABBR_LINES], { fileName: 'mia.pdf' })
    expect(reader.reference.abbr).toEqual({
      BOR: 'beginning of round',
      RS: 'right side',
      WS: 'wrong side',
      k: 'knit',
      p: 'purl',
      sl: 'slip stitch purlwise',
      'st(s)': 'stitch(es)',
      sk: 'slip 1 stitch knitwise, return stitch back to the left needle',
      wyif: 'with yarn in front',
      k2tog: 'knit two stitches together',
      tbl: 'through the back loop',
      M1L: 'Make 1 Left; work an increase by inserting the left needle under the strand between the stitches from front to back and knitting it through the back loop.',
      M1Lp: 'Make 1 Left purl; work an increase by inserting the left needle under the strand between the stitches from front to back and purling it through the back loop.',
      M1R: 'Make 1 Right; work an increase by inserting the left needle under the strand between the stitches from back to front and knitting it through the front loop.',
      M1Rp: 'Make 1 Right purl; work an increase by inserting the left needle under the strand between the stitches from back to front and purling it through the front loop.',
    })
  })

  // Revue de code (post-livraison) : la 1ʳᵉ version de la garde utilisait une regex locale
  // (`[=:]` seulement) qui ratait le dialecte tiret ASCII espacé (« clé - déf »), pourtant
  // déjà supporté et documenté ailleurs dans reference.js (ABBR_DASH_ASCII_RE, cycle 10,
  // unicorn-pillow/dino-pram-chain/decorative-pumpkins). Même géométrie que le test « = »
  // ci-dessus (mêmes abscisses réelles de Mia, PAR CONSTRUCTION — seul le séparateur
  // textuel change), pour isoler strictement la variable testée : un glossaire à vrai
  // tiret ASCII ne doit pas plus être confondu avec un glossaire en colonnes qu'un
  // glossaire à « = ». Meurt avec l'ancienne regex locale (`sepLines` sous-compte à 0,
  // le garde-fou ne se déclenche pas) ; passe avec `execAbbrLine` (reference.js), qui
  // reconnaît nativement ce dialecte via `ABBR_DASH_ASCII_RE`.
  it('un vrai glossaire « clé - déf » à tiret ASCII (même géométrie que Mia) n’est pas non plus confondu avec un glossaire en colonnes', () => {
    const MIA_ABBR_LINES_DASH = [
      { text: 'Abbreviations', size: 14, bold: true, y: 645, parts: [{ x: 36.95, text: 'Abbreviations' }] },
      { text: 'BOR - beginning of round', size: 10.08, bold: false, y: 632.1392000000001, parts: [{ x: 36.950552, text: 'BOR' }, { x: 58.670936, text: ' ' }, { x: 61.1156, text: '- beginning of round' }] },
      { text: 'RS - right side', size: 10.08, bold: false, y: 619.1792, parts: [{ x: 36.950552, text: 'RS' }, { x: 49.06872800000001, text: ' ' }, { x: 51.530648, text: '- right side' }] },
      { text: 'WS - wrong side', size: 10.08, bold: false, y: 606.4592, parts: [{ x: 36.950552, text: 'WS' }, { x: 51.051464, text: ' ' }, { x: 53.513072, text: '- wrong side' }] },
      { text: 'k - knit', size: 10.08, bold: false, y: 593.4992000000001, parts: [{ x: 36.950552, text: 'k' }, { x: 42.303031999999995, text: ' ' }, { x: 44.763056, text: '- knit' }] },
      { text: 'p - purl', size: 10.08, bold: false, y: 580.5392, parts: [{ x: 36.950552, text: 'p' }, { x: 42.514711999999996, text: ' ' }, { x: 44.973031999999996, text: '- purl' }] },
      { text: 'sl - slip stitch purlwise', size: 10.08, bold: false, y: 567.5792, parts: [{ x: 36.950552, text: 'sl' }, { x: 43.736408, text: ' ' }, { x: 46.218128, text: '- slip stitch purlwise' }] },
      { text: 'st(s) - stitch(es)', size: 10.08, bold: false, y: 554.6192000000001, parts: [{ x: 36.950552, text: 'st(s)' }, { x: 55.51589599999999, text: ' ' }, { x: 57.985712, text: '- stitch(es)' }] },
      { text: 'sk - slip 1 stitch knitwise, return stitch back to the left needle', size: 10.08, bold: false, y: 541.6592, parts: [{ x: 36.950552, text: 'sk' }, { x: 46.468087999999995, text: ' ' }, { x: 48.928088, text: '- slip 1 stitch knitwise, return stitch back to the left needle' }] },
      { text: 'wyif - with yarn in front', size: 10.08, bold: false, y: 528.6992, parts: [{ x: 36.950552, text: 'wyif' }, { x: 54.579679999999996, text: ' ' }, { x: 57.057992, text: '- with yarn in front' }] },
      { text: 'k2tog - knit two stitches together', size: 10.08, bold: false, y: 515.7392, parts: [{ x: 36.950552, text: 'k2tog' }, { x: 60.749432, text: ' ' }, { x: 63.200551999999995, text: '- knit two stitches together' }] },
      { text: 'tbl - through the back loop', size: 10.08, bold: false, y: 502.77920000000006, parts: [{ x: 36.950552, text: 'tbl' }, { x: 48.219992, text: ' ' }, { x: 50.70056, text: '- through the back loop' }] },
      { text: 'M1L - Make 1 Left; work an increase by inserting the left', size: 10.08, bold: false, y: 489.8192, parts: [{ x: 36.950552, text: 'M1L' }, { x: 56.479544000000004, text: ' ' }, { x: 58.928096, text: '- Make 1 Left; work an increase by inserting the left' }] },
      { text: 'needle under the strand between the stitches from front to', size: 10.08, bold: false, y: 476.85920000000004, parts: [{ x: 36.950552, text: 'needle under the strand between the stitches from front to' }] },
      { text: 'back and knitting it through the back loop.', size: 10.08, bold: false, y: 464.1392000000001, parts: [{ x: 36.950552, text: 'back and knitting it through the back loop.' }] },
      { text: 'M1Lp - Make 1 Left purl; work an increase by inserting the', size: 10.08, bold: false, y: 451.17920000000004, parts: [{ x: 36.950552, text: 'M1Lp' }, { x: 61.99532, text: ' ' }, { x: 64.450568, text: '- Make 1 Left purl; work an increase by inserting the' }] },
      { text: 'left needle under the strand between the stitches from front to', size: 10.08, bold: false, y: 438.21920000000006, parts: [{ x: 36.950552, text: 'left needle under the strand between the stitches from front to' }] },
      { text: 'back and purling it through the back loop.', size: 10.08, bold: false, y: 425.2592000000001, parts: [{ x: 36.950552, text: 'back and purling it through the back loop.' }] },
      { text: 'M1R - Make 1 Right; work an increase by inserting the left', size: 10.08, bold: false, y: 412.29920000000004, parts: [{ x: 36.950552, text: 'M1R' }, { x: 57.114584, text: ' ' }, { x: 59.553104, text: '- Make 1 Right; work an increase by inserting the left' }] },
      { text: 'needle under the strand between the stitches from back to', size: 10.08, bold: false, y: 399.33920000000006, parts: [{ x: 36.950552, text: 'needle under the strand between the stitches from back to' }] },
      { text: 'front and knitting it through the front loop.', size: 10.08, bold: false, y: 386.3792000000001, parts: [{ x: 36.950552, text: 'front and knitting it through the front loop.' }] },
      { text: 'M1Rp - Make 1 Right purl; work an increase by inserting the', size: 10.08, bold: false, y: 373.41920000000005, parts: [{ x: 36.950552, text: 'M1Rp' }, { x: 62.62028, text: ' ' }, { x: 65.07555199999999, text: '- Make 1 Right purl; work an increase by inserting the' }] },
      { text: 'left needle under the strand between the stitches from back to', size: 10.08, bold: false, y: 360.45920000000007, parts: [{ x: 36.950552, text: 'left needle under the strand between the stitches from back to' }] },
      { text: 'front and purling it through the front loop.', size: 10.08, bold: false, y: 347.49920000000003, parts: [{ x: 36.950552, text: 'front and purling it through the front loop.' }] },
    ]
    const { reader } = buildReaderFromPages([MIA_ABBR_LINES_DASH], { fileName: 'mia-dash.pdf' })
    expect(reader.reference.abbr).toEqual({
      BOR: 'beginning of round',
      RS: 'right side',
      WS: 'wrong side',
      k: 'knit',
      p: 'purl',
      sl: 'slip stitch purlwise',
      'st(s)': 'stitch(es)',
      sk: 'slip 1 stitch knitwise, return stitch back to the left needle',
      wyif: 'with yarn in front',
      k2tog: 'knit two stitches together',
      tbl: 'through the back loop',
      M1L: 'Make 1 Left; work an increase by inserting the left needle under the strand between the stitches from front to back and knitting it through the back loop.',
      M1Lp: 'Make 1 Left purl; work an increase by inserting the left needle under the strand between the stitches from front to back and purling it through the back loop.',
      M1R: 'Make 1 Right; work an increase by inserting the left needle under the strand between the stitches from back to front and knitting it through the front loop.',
      M1Rp: 'Make 1 Right purl; work an increase by inserting the left needle under the strand between the stitches from back to front and purling it through the front loop.',
    })
  })

  // Preuve par mutation (étape 5) : élargir la portée de la lecture en colonnes
  // à TOUTES les sections (pas seulement ref==='abbr') ne fait échouer AUCUN test existant
  // (readColumnGlossary a ses propres garde-fous internes — MIN_ENTRIES/MIN_COLUMN_VOTES —
  // et aucune autre section des fixtures existantes n'a une géométrie à 2 colonnes assez
  // nette pour les satisfaire). Ce test comble le trou : une section de TRAVAIL banale
  // (« Corps », ref indéfini) dont les rangs sont fortuitement alignés en 2 colonnes
  // (numéro de rang à x=48, valeur à x=102 — même géométrie que le glossaire crossbody)
  // ne doit PAS être avalée comme un glossaire si la portée redevient globale : sans la
  // garde `sec.ref !== 'abbr'`, les 4 rangs disparaissent du corps (section entière vidée)
  // et réapparaissent à tort comme abréviations R1..R4 — vérifié empiriquement en mutant
  // temporairement assemble.js.
  it('une section de travail à 2 colonnes fortuites (rangs alignés, pas un glossaire) n’est PAS transformée en glossaire', () => {
    const page = [
      { text: 'Pull Exemple', size: 24, bold: false, y: 800 },
      { text: 'Corps', size: 14, bold: true, y: 500 },
      { text: 'R1 12 m', size: 10, bold: false, y: 480, parts: [{ x: 48, text: 'R1' }, { x: null, text: ' ' }, { x: 102, text: '12 m' }] },
      { text: 'R2 14 m', size: 10, bold: false, y: 470, parts: [{ x: 48, text: 'R2' }, { x: null, text: ' ' }, { x: 102, text: '14 m' }] },
      { text: 'R3 16 m', size: 10, bold: false, y: 460, parts: [{ x: 48, text: 'R3' }, { x: null, text: ' ' }, { x: 102, text: '16 m' }] },
      { text: 'R4 18 m', size: 10, bold: false, y: 450, parts: [{ x: 48, text: 'R4' }, { x: null, text: ' ' }, { x: 102, text: '18 m' }] },
    ]
    const { reader } = buildReaderFromPages([page], { fileName: 'x.pdf' })
    expect(reader.reference.abbr).toEqual({})
    const corps = reader.sections.find((s) => s.title === 'Corps')
    expect(corps).toBeTruthy()
    expect(corps.steps.map((s) => s.t)).toEqual(['R1 12 m', 'R2 14 m', 'R3 16 m', 'R4 18 m'])
  })
})

describe('buildReaderFromPages — branche allemande de bout en bout', () => {
  it('recolle une phrase allemande coupée par la colonne (nom commun capitalisé en continuation)', () => {
    const pagesDe = [[
      L('Pullover Beispiel', { size: 24 }),
      L('Rückenteil', { bold: true, size: 14 }),
      L('Schlage 80 Maschen an und stricke im Bündchenmuster.'),
      L('Wiederhole diese Reihe für die gesamte'),
      L('Länge des Rückenteils.'),
    ]]
    const { reader } = buildReaderFromPages(pagesDe, { fileName: 'pullover-beispiel.pdf' })
    const corps = reader.sections.find((s) => s.title === 'Rückenteil')
    expect(corps).toBeTruthy()
    expect(corps.steps.map((s) => s.t)).toContain(
      'Wiederhole diese Reihe für die gesamte Länge des Rückenteils.'
    )
  })
})

// Un arbitrage tranché le 03/09
// : deux sections ou plus portant le MÊME titre PDF (« Halsausschnitt » ×2, « Bordure » ×3,
// « BODY » ×2…) sont indiscernables dans le lecteur et le sommaire — le PDF porte lui-même
// ces répétitions, le défaut est l'absence de disambiguïsation côté moteur. DÉCISION :
// numérotation d'occurrence — si un titre apparaît N ≥ 2 fois, TOUTES ses occurrences
// reçoivent « (1) » … « (N) », dans l'ordre d'apparition. Le suffixe ne touche QUE le titre
// affiché : kind et id (slug du titre BRUT, posé avant par normalizeReaderForSave) restent
// intacts — « un libellé affiché ne sert jamais de clé de données ».
describe('buildReaderFromPages — titres de sections homonymes numérotés', () => {
  const PAGES_DOUBLES = [[
    L('Gilet Exemple', { size: 24 }),
    L('Tailles : S (M) L'),
    L('Halsausschnitt', { bold: true, size: 14, y: 700 }),
    L('Rang 1 : monter 104 m.', { y: 680 }),
    L('Halsausschnitt', { bold: true, size: 14, y: 660 }),
    L('Rang 2 : tricoter jusqu’à 20 cm.', { y: 640 }),
  ]]
  const PAGES_TRIPLES = [[
    L('Écharpe Exemple', { size: 24 }),
    L('Bordure', { bold: true, size: 14, y: 700 }),
    L('Rang 1 : monter 200 m.', { y: 680 }),
    L('Bordure', { bold: true, size: 14, y: 660 }),
    L('Rang 2 : tricoter 4 rangs.', { y: 640 }),
    L('Bordure', { bold: true, size: 14, y: 620 }),
    L('Rang 3 : rabattre.', { y: 600 }),
  ]]

  it('deux sections « Halsausschnitt » → « Halsausschnitt (1) » / « Halsausschnitt (2) » (ordre d’apparition, TOUTES numérotées)', () => {
    const { reader } = buildReaderFromPages(PAGES_DOUBLES, { fileName: 'gilet.pdf' })
    expect(reader.sections.map((s) => s.title)).toEqual(['Halsausschnitt (1)', 'Halsausschnitt (2)'])
  })

  it('trois « Bordure » → (1)/(2)/(3)', () => {
    const { reader } = buildReaderFromPages(PAGES_TRIPLES, { fileName: 'echarpe.pdf' })
    expect(reader.sections.map((s) => s.title)).toEqual(['Bordure (1)', 'Bordure (2)', 'Bordure (3)'])
  })

  it('libellé ≠ clé : id reste le slug du titre BRUT et kind est inchangé (encolure des deux côtés, posés AVANT la numérotation)', () => {
    const { reader } = buildReaderFromPages(PAGES_DOUBLES, { fileName: 'gilet.pdf' })
    // ids tels que normalizeReaderForSave les pose sur les titres BRUTS (collision → « -1 »),
    // PAS les slugs des titres suffixés (qui seraient halsausschnitt-1 / halsausschnitt-2).
    expect(reader.sections.map((s) => s.id)).toEqual(['halsausschnitt', 'halsausschnitt-1'])
    // kind identique à celui d'une occurrence unique du même titre : le suffixe ne
    // détourne aucun kindForTitle.
    expect(reader.sections.map((s) => s.kind)).toEqual(['encolure', 'encolure'])
    // Le contenu non plus ne bouge pas (seul le titre affiché change).
    expect(reader.sections[0].steps.map((s) => s.t)).toEqual(['Rang 1 : monter 104 m.'])
    expect(reader.sections[1].steps.map((s) => s.t)).toEqual(['Rang 2 : tricoter jusqu’à 20 cm.'])
  })

  it('le MD sérialisé porte les titres numérotés ; le marqueur {kind} reste celui du kind (jamais dérivé du titre)', async () => {
    const { patternToMd } = await import('@/utils/pattern-md/serialize')
    const { pattern, reader } = buildReaderFromPages(PAGES_DOUBLES, { fileName: 'gilet.pdf' })
    const { md } = patternToMd({ ...pattern, reader })
    expect(md).toContain('## Halsausschnitt (1) {neckline}')
    expect(md).toContain('## Halsausschnitt (2) {neckline}')
    expect(md).not.toContain('## Halsausschnitt\n')
    expect(md).not.toContain('## Halsausschnitt {')
  })

  it('contre-tests : deux titres DIFFÉRENTS et un titre unique ne sont PAS numérotés', () => {
    const pages = [[
      L('Gilet Exemple', { size: 24 }),
      L('Vordererteil', { bold: true, size: 14, y: 700 }),
      L('Rang 1 : monter 104 m.', { y: 680 }),
      L('Rückenteil', { bold: true, size: 14, y: 660 }),
      L('Rang 2 : tricoter jusqu’à 20 cm.', { y: 640 }),
      L('Ärmel', { bold: true, size: 14, y: 620 }),
      L('Rang 3 : rabattre.', { y: 600 }),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'gilet2.pdf' })
    expect(reader.sections.map((s) => s.title)).toEqual(['Vordererteil', 'Rückenteil', 'Ärmel'])
  })

  it('contre-test casse : « Corps » vs « CORPS » restent DISTINCTS (comparaison stricte, pas de case-fold)', () => {
    const pages = [[
      L('Pull Exemple', { size: 24 }),
      L('Corps', { bold: true, size: 14, y: 700 }),
      L('Rang 1 : monter 104 m.', { y: 680 }),
      L('CORPS', { bold: true, size: 14, y: 660 }),
      L('Rang 2 : tricoter jusqu’à 20 cm.', { y: 640 }),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'pull.pdf' })
    expect(reader.sections.map((s) => s.title)).toEqual(['Corps', 'CORPS'])
  })

  it('la section « Présentation » (intro) n’est jamais numérotée, même si une section de travail porte le même titre (le sérialiseur la reconnaît au titre exact)', () => {
    const pages = [[
      L('Pull Exemple', { size: 24 }),
      L('Un joli pull pour l’hiver.', { y: 690 }),
      L('Présentation', { bold: true, size: 14, y: 660 }),
      L('Rang 1 : monter 104 m.', { y: 640 }),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'pull.pdf' })
    const titles = reader.sections.map((s) => s.title)
    expect(titles[0]).toBe('Présentation') // intro : intouchable (isIntro/serialize)
    expect(titles).not.toContain('Présentation (1)')
  })
})

describe('parseAuthorLine — forme « © Marque annee »', () => {
  // Ligne REELLE : Mia Cardigan (English) v1.1, page 1.
  it('capte la marque d’une ligne de copyright', () => {
    expect(parseAuthorLine('© Coco Amour Knitwear 2025 – all rights reserved.'))
      .toBe('Coco Amour Knitwear')
  })

  it('ne capte rien sans nom entre le symbole et l’annee', () => {
    expect(parseAuthorLine('© 2025')).toBeNull()
    expect(parseAuthorLine('© 2025 – all rights reserved.')).toBeNull()
  })

  it('ne capte rien sans annee', () => {
    expect(parseAuthorLine('© Coco Amour Knitwear')).toBeNull()
  })

  it('n’avale pas la suite de la ligne', () => {
    expect(parseAuthorLine('© Coco Amour Knitwear 2025 – all rights reserved. Version 1.1'))
      .toBe('Coco Amour Knitwear')
  })

  // Anti-faux-positif trouve en balayant le corpus reel (3234 PDF, pas seulement
  // l'echantillon de 120) : PDF « Ivy Sweater Schematics », ligne reelle « Mette Wendelboe
  // Okkels ©COPYRIGHT 2025 » — le mot « COPYRIGHT » lui-meme suit les trois ancrages de
  // COPYRIGHT_BRAND_RE (majuscule, colle au ©, annee derriere) et se faisait passer pour
  // la marque. Le vrai nom est avant le ©, hors de portee de cette forme : on reste null
  // plutot que de fabriquer un faux auteur.
  it('ne capte pas le mot « copyright » lui-meme comme marque (bug Ivy Sweater Schematics)', () => {
    expect(parseAuthorLine('Mette Wendelboe Okkels ©COPYRIGHT 2025')).toBeNull()
    expect(parseAuthorLine('© Copyright 2020')).toBeNull()
    expect(parseAuthorLine('© COPYRIGHT 2025 – all rights reserved.')).toBeNull()
  })

  // ELARGISSEMENT (première passe de revue) : le meme mecanisme que « COPYRIGHT » guette
  // avec des formules legales voisines de plusieurs mots — chacune suit les trois ancrages
  // de COPYRIGHT_BRAND_RE sans etre un nom. Liste fermee, 4 langues (fr/en/es/de).
  it('ne capte pas une formule legale generique de plusieurs mots (fr/en/es/de)', () => {
    expect(parseAuthorLine('© All Rights Reserved 2020')).toBeNull()
    expect(parseAuthorLine('© No Commercial Use 2023')).toBeNull()
    expect(parseAuthorLine('© Tous droits réservés 2024')).toBeNull()
    expect(parseAuthorLine('© Todos los derechos reservados 2022')).toBeNull()
    expect(parseAuthorLine('© Alle Rechte vorbehalten 2021')).toBeNull()
  })

  // Anti-faux-negatif : un seul mot generique dans la capture ne doit PAS ecarter une
  // marque reelle qui le contient — seule la totalite des mots comptant.
  it('capte une marque reelle meme si un de ses mots figure aussi dans la liste generique', () => {
    expect(parseAuthorLine('© Design Studio 2021')).toBe('Design Studio')
    expect(parseAuthorLine('© Rights & Stitches 2022')).toBe('Rights & Stitches')
  })
})

// Verrou BRUME V2 : ce patron « prêt pour Rowtine » doit ressortir du moteur identique à son oracle Rowtine-MD.
describe('BRUME V2 : identité avec l’oracle', () => {
  it('le PDF relu par le moteur égale l’oracle relu, sans avertissement', () => {
    const { pages, metaTitle } = JSON.parse(brumeFixture('pages.json'))
    const { pattern, reader, warnings, blocking } = buildReaderFromPages(pages, {
      fileName: 'BRUME V2 FR.pdf',
      docMetaTitle: metaTitle,
    })
    expect(warnings).toEqual([])
    expect(blocking.blocked).toBe(false)
    expect(reader.sizeLabels).toEqual(['S', 'M', 'L'])
    expect(pattern.author).toBe('Alexia O., Velaine Studio')

    const { md } = patternToMd({ ...pattern, reader })
    const idealMd = brumeFixture('brume-v2-fr-ideal.md')
    const engineParsed = mdToPattern(md)
    const idealParsed = mdToPattern(idealMd)
    const norm = (p) => JSON.stringify(p.pattern, (k, v) => (k === 'id' ? undefined : v))
    expect(norm(engineParsed)).toBe(norm(idealParsed))
  })
})

describe('buildReaderFromPages — exemplaires par défaut des types appariés', () => {
  const pagesWith = (...titles) => [[
    L('Pull Exemple', { size: 24 }),
    L('Corps', { bold: true, size: 14 }),
    L('Rang 1 : monter 104 m.'),
    ...titles.flatMap((t) => [L(t, { bold: true, size: 14 }), L('Rang 1 : monter 40 m.'), L('Tricoter 10 cm.')]),
  ]]
  it('une manche seule reçoit copies 2, jamais copyMode ; deux manches gauche/droite restent simples', () => {
    const one = buildReaderFromPages(pagesWith('MANCHE'), { fileName: 'x.pdf' }).reader
    const manche = one.sections.find((s) => s.kind === 'manche')
    expect(manche.copies).toBe(2)
    expect(one.sections.some((s) => s.copyMode)).toBe(false)
    const two = buildReaderFromPages(pagesWith('MANCHE GAUCHE', 'MANCHE DROITE'), { fileName: 'x.pdf' }).reader
    expect(two.sections.filter((s) => s.kind === 'manche')).toHaveLength(2)
    expect(two.sections.every((s) => s.copies === undefined)).toBe(true)
  })
})

// Lot 1.5.2, tâche 9 : une ligne réduite à un « & » seul (liaison entre deux pictogrammes d'un
// tableau de légende, déjà rendu en image) ne veut rien dire dans un patron : elle est retirée.
// Un « & » au milieu d'une phrase reste intact.
describe('buildReaderFromPages : ligne « & » seule', () => {
  const allTexts = (reader) => reader.sections.flatMap((s) => (s.steps || []).map((st) => st.t))
  const pagesWith = (...extra) => [[
    L('Corps', { bold: true, size: 14 }),
    L('Rang 1 : tricoter 20 m.'),
    ...extra,
    L('Rang 2 : tricoter 20 m.'),
  ]]

  it('retire les lignes « & » seules, entourées d\'espaces ou non', () => {
    const { reader } = buildReaderFromPages(pagesWith(L('&'), L('  &  ')), { fileName: 'x.pdf' })
    const texts = allTexts(reader)
    expect(texts.some((t) => /^\s*&\s*$/.test(t))).toBe(false)
    expect(JSON.stringify(reader.sections)).not.toMatch(/"t":"\s*&\s*"/)
    expect(texts.join('\n')).toMatch(/Rang 1/)
    expect(texts.join('\n')).toMatch(/Rang 2/)
  })

  it('conserve un « & » au milieu d\'une phrase', () => {
    const { reader } = buildReaderFromPages(pagesWith(L('Rang 1b : k2tog & p1')), { fileName: 'x.pdf' })
    expect(allTexts(reader).join('\n')).toMatch(/k2tog & p1/)
  })
})

// Croissant Sweater (07/12/2026), pages 2 et 8 : les blocs par taille (« Sizes M and 2XL: »)
// ouvrent une section ; leur titre ne doit pas être recopié en première note de cette section.
describe('buildReaderFromPages : titre de bloc par taille non répété en note', () => {
  const T = (text, y) => L(text, { size: 9, bold: false, y })
  const pages = () => [
    [L('Croissant Sweater', { size: 20.8, y: 796.7 }), T('Sizes:', 756.6), T('XS (S, M) (L, XL, 2XL) (3XL, 4XL, 5XL)', 742.3),
      T('Finished garment measurements:', 713.8), T('Bust circumference: 91.5 (101, 110.5) (123, 135.5, 146) (154.5, 163, 173) cm', 699.5)],
    [
      L('Croissant Sweater', { size: 20.8, y: 796.7 }),
      L('YOKE IN THE ROUND', { size: 13, y: 753 }),
      T('Rnd 1: K1 (=raglan), SM, k to m.', 720.6), T('Rnd 2: K1 (=raglan), SM, k to m.', 702.6),
      T('Rnd 3: K1 (=raglan), SM, k to m.', 684.6), T('Rnd 4: K1 (=raglan), SM, k to m.', 666.6),
      T('Sizes S and XL:', 522.6),
      T('Rnds 7-8: Continue in the same manner: complete Chart B and D rows 7-8 once. Yoke is complete.', 504.6),
      T('Sizes M and 2XL:', 468.5),
      T('Rnds 7-12: Continue in the same manner: complete Chart B and D rows 7-8 once, and then rows 1-4 once.', 450.5),
      T('Sizes L and 3XL:', 396.5),
      T('Rnds 7-16: Continue in the same manner: complete Chart B and D rows 7-8 once, and then rows 1-8 once.', 378.5),
    ],
  ]
  const stepTexts = (s) => (s.steps || []).map((st) => st.t)
  it('le premier élément de la section n\'est pas son propre titre', () => {
    const { reader } = buildReaderFromPages(pages(), { fileName: 'x.pdf' })
    const sec = reader.sections.find((s) => /Sizes M and 2XL/.test(s.title))
    expect(sec).toBeTruthy() // anti-test-vide
    expect(stepTexts(sec).some((t) => /^Rnds 7-12/.test(t))).toBe(true)
    expect(stepTexts(sec).some((t) => /^Sizes M and 2XL:?$/.test(t.trim()))).toBe(false)
    expect(JSON.stringify(sec)).not.toMatch(/"t":"Sizes M and 2XL:?"/)
  })
})

// Croissant Sweater (07/12/2026), pages 4 et 7 : « Work as follows: » et « Distribution of sts: »
// restent des notes de la section YOKE, et les « Rnd 5: » qui suivent restent des rangs cochables.
describe('buildReaderFromPages : formules d\'explication en « : » avant des rangs', () => {
  const T = (text, y) => L(text, { size: 9, bold: false, y })
  const pages = () => [
    [L('Croissant Sweater', { size: 20.8, y: 796.7 }), T('Sizes:', 756.6), T('XS (S, M) (L, XL, 2XL) (3XL, 4XL, 5XL)', 742.3)],
    [
      L('Croissant Sweater', { size: 20.8, y: 796.7 }),
      L('YOKE IN THE ROUND', { size: 13, y: 753 }),
      T('Rnd 1: K1 (=raglan), SM, k to m.', 712), T('Rnd 2: K1 (=raglan), SM, k to m.', 694),
      T('Rnd 3: K1 (=raglan), SM, k to m.', 676), T('Rnd 4: K1 (=raglan), SM, k to m.', 658),
      T('Distribution of sts:', 622), T('Front & Back: 31 sts for each front and back.', 604),
      T('Continue shaping the yoke by increasing on every rnd.', 568),
      T('Work as follows:', 532),
      T('Rnd 5: K1 (=raglan), SM, k to m.', 514), T('Rnd 6: K1 (=raglan), SM, k to m.', 496),
    ],
  ]
  it('les rangs restent des items cochables, les formules des notes, dans la même section', () => {
    const { reader } = buildReaderFromPages(pages(), { fileName: 'x.pdf' })
    expect(reader.sections.some((s) => /work as follows|distribution/i.test(s.title))).toBe(false)
    const yoke = reader.sections.find((s) => /^YOKE IN THE ROUND/.test(s.title))
    expect(yoke).toBeTruthy() // anti-test-vide
    const steps = yoke.steps || []
    const rows = steps.filter((st) => !st.note && /^Rnd \d/.test(st.t)).map((st) => st.t.slice(0, 5))
    expect(rows).toEqual(['Rnd 1', 'Rnd 2', 'Rnd 3', 'Rnd 4', 'Rnd 5', 'Rnd 6'])
    for (const f of ['Work as follows:', 'Distribution of sts:']) {
      expect(steps.some((st) => st.note && st.t.trim() === f)).toBe(true)
    }
  })
})

// Croissant Sweater (07/12/2026) : couverture « KUTOVAKIKA | KNIT PATTERN » (12 pt, tout en haut,
// avant le titre), pieds de page « ©Veronika Lindberg Kutovakika ». L'en-tête ne doit pas ouvrir
// une section, l'auteur se lit dans la mention © (la suppression des pieds est une autre tâche).
describe('buildReaderFromPages : couverture « MARQUE | KNIT PATTERN » et auteur en « © »', () => {
  const C = (text, size, y) => L(text, { size, bold: false, y })
  const pages = () => [
    [
      C('KUTOVAKIKA | KNIT PATTERN', 12, 779.4),
      C('Croissant Sweater', 33.3, 728.3),
      C('#CROISSANTSWEATER', 12, 314.7),
      C('The Croissant Sweater is a cozy cable knit with a folded turtleneck that gives it a chic yet relaxed', 10, 279),
      C('fit. This raglan-style sweater is worked top down seamlessly.', 10, 264),
      C('The idea for the Croissant Sweater came to me while watching a video about the best croissants.', 10, 204),
      C('©Veronika Lindberg @Kutovakika', 10, 17.2),
    ],
    [C('Croissant Sweater', 20.8, 772), C('©Veronika Lindberg Kutovakika', 10, 18.7)],
    [
      C('Croissant Sweater', 20.8, 796.7), C('Sizes:', 9, 756.6),
      C('XS (S, M) (L, XL, 2XL) (3XL, 4XL, 5XL)', 9, 742.3),
      C('©Veronika Lindberg Kutovakika', 10, 18.7),
    ],
  ]
  it('aucune section ne s\'intitule « KUTOVAKIKA | KNIT PATTERN »', () => {
    const { reader } = buildReaderFromPages(pages(), { fileName: 'croissant.pdf' })
    expect(reader.sections.length).toBeGreaterThan(0) // anti-test-vide
    expect(reader.sections.some((s) => /KUTOVAKIKA|KNIT PATTERN/.test(s.title))).toBe(false)
  })
  it('l\'auteur du patron est Veronika Lindberg', () => {
    const { pattern } = buildReaderFromPages(pages(), { fileName: 'croissant.pdf' })
    expect(pattern.author).toBe('Veronika Lindberg')
  })
  it('un « MOT | KNIT PATTERN » hors couverture (pas avant le titre) n\'est pas retiré', () => {
    const p = [[
      C('Croissant Sweater', 33.3, 728),
      C('MARQUE | KNIT PATTERN', 12, 500),
      C('Cast on 98 sts.', 10, 480),
    ]]
    const { reader } = buildReaderFromPages(p, { fileName: 'x.pdf' })
    expect(JSON.stringify(reader.sections)).toContain('KNIT PATTERN')
  })
})

describe('parseAuthorLine : mention « ©Prénom Nom Marque »', () => {
  it('lit Prénom Nom, avec ou sans @ devant la marque', () => {
    expect(parseAuthorLine('©Veronika Lindberg Kutovakika')).toBe('Veronika Lindberg')
    expect(parseAuthorLine('©Veronika Lindberg @Kutovakika')).toBe('Veronika Lindberg')
    expect(parseAuthorLine('©Veronika Lindberg Kutovakika 01')).toBe('Veronika Lindberg')
  })
  it('n\'invente rien avec une année ou une formule légale', () => {
    expect(parseAuthorLine('© 2024 Kutovakika')).toBeNull()
    expect(parseAuthorLine('©2024 Brand')).toBeNull()
    expect(parseAuthorLine('© Hobbii All rights reserved')).toBeNull()
    expect(parseAuthorLine('© Hobbii')).toBeNull()
    expect(parseAuthorLine('© Veronika Lindberg 2024')).toBe('Veronika Lindberg')
    expect(parseAuthorLine('© Coco Amour Knitwear')).toBeNull()
    // forme existante, inchangée : « Copyright © année Nom » n'a jamais été lue comme auteur
    expect(parseAuthorLine('Copyright © 2020 Sys Fredens')).toBeNull()
  })
})

// Croissant Sweater (09/12/2026) : un bloc de référence (Aiguilles, Échantillon, Fil, Tailles…)
// qui avale de VRAIS rangs ressort dans la fiche « Matériel » sans être cochable, et l'import
// annonce « confiance haute ». Le moteur doit le dire : avertissement structuré + confiance
// plafonnée à « medium ». Ne doit PAS attraper un bloc qui ne contient que des mesures.
describe('buildReaderFromPages : un bloc de référence qui contient des instructions est signalé', () => {
  const C = (text, y, size = 9) => L(text, { size, bold: false, y })
  const pages = (blockLines) => {
    let y = 740
    return [[
      C('Croissant Sweater', 780, 24),
      ...blockLines.map((t) => C(t, (y -= 14))),
      C('Collar', (y -= 30), 13),
      C('Cast on 98 sts.', (y -= 14)),
      C('Rnd 1: knit.', (y -= 14)),
      C('Rnd 2: purl.', (y -= 14)),
    ]]
  }
  it('des rangs dans un bloc Aiguilles : un avertissement import.workInReference, confiance plafonnée', () => {
    const { warnings, confidence, reader, stats } = buildReaderFromPages(
      pages(['Needles:', '4.5 mm circular needles', 'Rnd 1: k2tog to end.', 'Work the other sleeve the same.']),
      { fileName: 'x.pdf' },
    )
    expect(reader.sections.length).toBeGreaterThan(0) // anti-test-vide
    // Base de comparaison : la même confiance SANS l'avertissement ni le plafond.
    const baseline = computeConfidence({ stats, warnings: warnings.filter((x) => x.code !== 'import.workInReference') })
    expect(baseline.level).toBe('high') // sinon le plafond ne se voit pas
    expect(confidence.global).toBeLessThan(baseline.global) // le score baisse (validScore), pas seulement le niveau
    expect(confidence.level).toBe('medium')
    const w = warnings.filter((x) => x && x.code === 'import.workInReference')
    expect(w).toHaveLength(1)
    expect(w[0].params.blockKey).toBe('needles')
    expect(w[0].params.count).toBeGreaterThanOrEqual(1)
    expect(confidence.level).not.toBe('high')
  })
  it('un bloc Aiguilles qui ne contient que des mesures : aucun avertissement, confiance inchangée', () => {
    const { warnings, confidence, reader } = buildReaderFromPages(
      pages(['Needles:', '4.5 mm circular needles', '3 mm circular needles for the cuffs']),
      { fileName: 'x.pdf' },
    )
    expect(reader.reference.tabs.length).toBeGreaterThan(0) // anti-test-vide : le bloc est bien lu
    expect(warnings.filter((x) => x && x.code === 'import.workInReference')).toHaveLength(0)
    expect(confidence.level).toBe('high')
  })
})

describe('computeConfidence : workInReference', () => {
  const stats = { sectionsTotal: 4, sectionsKnown: 4, totalLines: 10, structuredLines: 10, vectorsSeen: 0, vectorsOk: 0, bySection: {} }
  it('plafonne à medium un niveau high (le score ne baisse que par les avertissements fournis)', () => {
    const a = computeConfidence({ stats, warnings: [] })
    const b = computeConfidence({ stats, warnings: [], workInReference: true })
    expect(a.level).toBe('high')
    expect(b.level).toBe('medium')
    expect(b.global).toBe(a.global)
  })
  it('ne remonte jamais un niveau bas', () => {
    const low = { ...stats, structuredLines: 0 }
    expect(computeConfidence({ stats: low, warnings: [], workInReference: true }).level).toBe('low')
  })
})

describe('buildReaderFromPages : numéros d\'axe collés sous un diagramme (Croissant Sweater, bug 9)', () => {
  const AXE_DESC = '5352515049484746454443424140393837363534333231302928272625242322212019181716151413121110987654321'
  const AXE_ASC_ESPACE = '27262524232221201918171615141312111098765432 1'
  const AXE_INSECABLE = '2726252423222120191817161514131211109876543\u00A02\t1'
  const texts = (r, title) => r.sections.find((s) => s.title === title).steps.map((s) => s.t || '')
  const build = (title, ...lines) => buildReaderFromPages(
    [[L('Pull Exemple', { size: 24 }), L(title, { bold: true, size: 14 }), ...lines.map((x) => L(x))]],
    { fileName: 'x.pdf' },
  ).reader

  it('sous un titre de diagramme, les deux lignes d\'axe disparaissent et la légende reste', () => {
    const r = build('CHART B', AXE_DESC, AXE_ASC_ESPACE, 'Knit')
    expect(r.sections.find((s) => s.title === 'CHART B').kind).toBe('diagramme') // anti-test-vide
    const t = texts(r, 'CHART B').join('\n')
    expect(t).toContain('Knit')
    expect(t).not.toContain('2726')
    expect(t).not.toContain('5352')
  })
  it('une ligne d\'axe à espace insécable ou tabulation disparaît aussi', () => {
    const r = build('CHART B', AXE_INSECABLE, 'Knit')
    expect(r.sections.find((s) => s.title === 'CHART B').kind).toBe('diagramme') // anti-test-vide
    expect(texts(r, 'CHART B').join('\n')).not.toContain('2726')
  })
  // Cas réel (Knits-to-Wear « CHART A3 PART 1 ») : un titre de diagramme qui ne porte qu'une ligne
  // d'axe ne doit pas disparaître avec elle.
  it('un diagramme réduit à une ligne d\'axe garde son titre', () => {
    const r = build('CHART B', AXE_DESC)
    const sec = r.sections.find((s) => s.title === 'CHART B')
    expect(sec).toBeTruthy()
    expect(sec.kind).toBe('diagramme')
    expect(sec.steps).toEqual([])
  })
  it('la même ligne d\'axe dans une section de travail reste (hors diagramme, rien ne change)', () => {
    const r = build('Corps', AXE_DESC, 'Knit')
    expect(texts(r, 'Corps').join('\n')).toContain('5352')
  })
  it('une suite de 8 termes ou une année ne sont pas des numéros d\'axe, même sous un diagramme', () => {
    const r = build('CHART B', '1 2 3 4 5 6 7 8', '2024', 'Knit')
    const t = texts(r, 'CHART B').join('\n')
    expect(t).toContain('1 2 3 4 5 6 7 8')
    expect(t).toContain('2024')
  })
})

describe('buildReaderFromPages : légende collée sous un diagramme (Croissant Sweater, bug 9)', () => {
  const ABBR = ['K1 = knit 1', 'M1L = make 1 left', 'M1Lp = make 1 left purl', 'M1R = make 1 right', 'M1Rp = make 1 right purl', 'ret = retourner', 'lm = lancer maille', 'RS = right side', 'P = purl', 'S = slip', 'K = knit']
  const COLLE = 'RS: Knit. WS: Purl.RS: Purl. WS: Knit.Transfer 3 sts onto a DPN, k3, then k3 from DPNTransfer 3 sts onto a DPN, k3DPNM1LM1LpM1RpM1RK1, then place marker'
  const build = (title, ...lines) => buildReaderFromPages(
    [[
      L('Pull Exemple', { size: 24 }),
      L('Abbreviations', { bold: true, size: 14 }), ...ABBR.map((x) => L(x)),
      L(title, { bold: true, size: 14 }), ...lines.map((x) => L(x)),
    ]],
    { fileName: 'x.pdf' },
  ).reader
  const texts = (r, title) => r.sections.find((s) => s.title === title).steps.map((s) => s.t || '')

  it('la table d\'abréviations est bien lue (anti-test-vide)', () => {
    expect(Object.keys(build('CHART A', 'Knit').reference.abbr)).toEqual(expect.arrayContaining(['M1L', 'M1Lp', 'M1R', 'M1Rp', 'K1']))
  })
  it('sous un diagramme, la légende collée est coupée entre les entrées, sans perdre un caractère', () => {
    const r = build('CHART A', COLLE)
    expect(r.sections.find((s) => s.title === 'CHART A').kind).toBe('diagramme')
    const t = texts(r, 'CHART A')
    expect(t).toEqual([
      'RS: Knit. WS: Purl.',
      'RS: Purl. WS: Knit.',
      'Transfer 3 sts onto a DPN, k3, then k3 from DPN',
      'Transfer 3 sts onto a DPN, k3DPN',
      'M1L', 'M1Lp', 'M1Rp', 'M1R',
      'K1, then place marker',
    ])
    expect(t.join('')).toBe(COLLE)
  })
  it('« WS: PurlRS: » collé sans point est coupé aussi', () => {
    expect(texts(build('CHART A', 'RS: Knit. WS: PurlRS: Purl. WS: Knit.'), 'CHART A'))
      .toEqual(['RS: Knit. WS: Purl', 'RS: Purl. WS: Knit.'])
  })
  it('« Transferred sts » et « RSS » ne sont pas coupés', () => {
    const t = texts(build('CHART A', 'Transferred sts stay.RSS and M1L stay'), 'CHART A')
    expect(t).toEqual(['Transferred sts stay.RSS and M1L stay'])
  })
  // Cas réel du balayage : « SSK2tog » devenait « SS|K2tog » et « SK2P » « S|K2P » : une clé d'une
  // lettre n'est jamais coupée derrière une majuscule.
  it('« SSK2tog » et « SK2P » ne sont pas coupés devant leur K', () => {
    const ligne = 'Work SSK2tog then SK2P here'
    expect(texts(build('CHART A', ligne), 'CHART A')).toEqual([ligne])
    expect(texts(build('CHART A', 'SSK2tog and K2tog'), 'CHART A')).toEqual(['SSK2tog and K2tog'])
  })
  it('un numéro d\'axe collé devant « RS: » est retiré, un nombre ailleurs reste', () => {
    expect(texts(build('CHART A', '51 RS: Knit. WS: Purl.RS: Purl. WS: Knit.'), 'CHART A'))
      .toEqual(['RS: Knit. WS: Purl.', 'RS: Purl. WS: Knit.'])
    expect(texts(build('CHART A', '51 sts remain'), 'CHART A')).toEqual(['51 sts remain'])
  })
  // Un « CHART A LEFT » vide devant un « CHART A RIGHT » qui porte axe et légende collée : le
  // nettoyage doit précéder la fusion des titres vides (les presteps lisaient les lignes brutes).
  it('titre vide jumeau devant un diagramme avec axe et légende collée : nettoyé quand même', () => {
    const r = buildReaderFromPages(
      [[
        L('Pull Exemple', { size: 24 }),
        L('Abbreviations', { bold: true, size: 14 }), ...ABBR.map((x) => L(x)),
        L('CHART A LEFT', { bold: true, size: 14 }),
        L('CHART A RIGHT', { bold: true, size: 14 }),
        L('5352515049484746454443424140393837363534333231302928272625242322212019181716151413121110987654321'),
        L('RS: Knit. WS: Purl.RS: Purl. WS: Knit.'),
      ]],
      { fileName: 'x.pdf' },
    ).reader
    const t = r.sections.flatMap((s) => s.steps.map((st) => st.t || '')).join('\n')
    expect(r.sections.some((s) => s.kind === 'diagramme')).toBe(true) // anti-test-vide
    expect(t).toContain('CHART A LEFT') // titre vide rescapé
    expect(t).not.toContain('5352')
    expect(texts(r, 'CHART A RIGHT')).toEqual(expect.arrayContaining(['RS: Knit. WS: Purl.', 'RS: Purl. WS: Knit.']))
  })
  it('une abréviation en minuscules (« ret », « lm ») n\'est jamais coupée au milieu d\'un mot ou d\'un nombre', () => {
    // Cas réels du balayage (Antanilla, Lullaby) : « Dret », « 1lm » ne doivent pas être coupés.
    const ligne = 'R1, D4, R1, Dret, 1lm, Retour M1L et lmret'
    expect(texts(build('CHART A', ligne), 'CHART A')).toEqual([ligne])
  })
  it('la même ligne hors diagramme ne change pas', () => {
    const t = texts(build('Corps', COLLE), 'Corps')
    expect(t.join('')).toContain('DPNM1LM1LpM1RpM1RK1')
  })
})

// Creamohne p5 à p7 (diagrammes écrits en police de symboles) : une zone de police de symboles
// (provenance `symbolFont`, une boîte par page) devient UNE section de diagramme, titrée par les
// titres de diagramme lus dans sa boîte ou juste sous elle, joints par « · ». Les annotations de
// la page qui ne sont pas des titres en sont des notes. Plus aucune note `**Chart-…**`.
describe('buildReaderFromPages : une section par zone de police de symboles', () => {
  const COVER = [L('Creamohne', { size: 24 })]
  const BODY = [
    L('Instructions', { bold: true, size: 14, y: 700 }),
    L('Cast on 8 stitches and join in the round.', { y: 680 }),
    L('Work the charts as follows.', { y: 667 }),
  ]
  // Page 3 : titres SOUS chaque diagramme ; « Chart-D right » 8 pt sous le bas de la boîte.
  const ZONE_PAGE = [
    L('Version 1.1 | January 2016 Creamohne', { size: 10.5, y: 548 }),
    L('Chart-E', { y: 444 }),
    L('junction to Chart D', { size: 8, y: 400 }),
    L('Chart-D', { y: 344 }),
    L('Chart-D left', { y: 214 }),
    L('Chart-D right', { y: 118 }),
    L('Copyright 2015. This work is licensed under Creative Commons.', { size: 6, y: 47 }),
  ]
  const ZONE = { page: 3, x0: 40, y0: 126, x1: 760, y1: 527 }
  const all = (reader) => reader.sections.flatMap((s) => s.steps.map((st) => st.t || ''))

  it('Creamohne p5 : une seule section diagramme titrée par les quatre titres, la note « junction to Chart D », aucune note **Chart-…**', () => {
    const { reader } = buildReaderFromPages([COVER, BODY, ZONE_PAGE], { fileName: 'c.pdf', symbolZones: [ZONE] })
    const charts = reader.sections.filter((s) => /Chart-/.test(s.title))
    expect(charts.map((s) => s.title)).toEqual(['Chart-E · Chart-D · Chart-D left · Chart-D right'])
    expect(charts[0].kind).toBe('diagramme')
    expect(charts[0].steps.map((st) => st.t)).toContain('junction to Chart D')
    expect(all(reader).filter((t) => /^\*\*Chart-/.test(t))).toEqual([])
  })

  it('rend la section de chaque zone (page 1..n, id) pour ranger son image', () => {
    const { reader, symbolZoneSections } = buildReaderFromPages([COVER, BODY, ZONE_PAGE], { fileName: 'c.pdf', symbolZones: [ZONE] })
    const sec = reader.sections.find((s) => s.title.startsWith('Chart-E'))
    expect(symbolZoneSections).toEqual([{ page: 3, id: sec.id, titles: ['Chart-E', 'Chart-D', 'Chart-D left', 'Chart-D right'] }])
  })

  it('un compte de mailles rattaché au titre d’une zone y laisse son texte, sans séparateur invisible', () => {
    const at = (y, ...parts) => ({ text: parts.map(([, t]) => t).join(' '), y, size: 9, bold: false, parts: parts.map(([x, text]) => ({ x, text })) })
    const page = [
      at(444, [51, 'Chart-E']), at(444, [205, '(4)']), at(344, [51, 'Chart-D']), at(344, [205, '(8)']), at(214, [51, 'Chart-F']), at(214, [205, '(12)']),
    ]
    const { symbolZoneSections } = buildReaderFromPages([COVER, BODY, page], { fileName: 'c.pdf', symbolZones: [ZONE] })
    expect(symbolZoneSections.map((z) => z.titles)).toEqual([['Chart-E (4)', 'Chart-D (8)', 'Chart-F (12)']])
  })
  it('même chose dans l’avertissement d’un diagramme dont les tailles ne se lisent pas', () => {
    const at = (y, x, text, o = {}) => ({ text, y, size: 9, bold: false, parts: [{ x, text }], ...o })
    const page = [700, 500, 300].flatMap((y) => [at(y, 51, 'CHART FOR SIZE S', { size: 14, bold: true }), at(y, 205, '(6)')])
    const out = buildReaderFromPages(
      [[L('Harbour', { size: 24, y: 760 }), L('Sizes: S (M) L', { y: 700 }), L('Cast on 20 (24) 28 stitches.', { y: 680 })], page], { fileName: 'c.pdf' })
    expect(JSON.stringify(out.warnings)).toContain('CHART FOR SIZE S (6)')
    expect(JSON.stringify(out)).not.toContain('\u2060')
  })

  it('Creamohne p7 : une page de zone sans titre de diagramme sous la boîte garde ses titres, chacun à sa page', () => {
    // Page 4 : zone ; page 5 : même suite de titres, sans zone (comportement actuel : notes `**…**`).
    const NO_ZONE_PAGE = [
      L('Chart-C', { y: 362 }),
      L('Chart-B', { y: 216 }),
      L('Chart-A', { y: 104 }),
      L('Work rows 1 to 24 of Chart-A.', { y: 90 }),
    ]
    const { reader } = buildReaderFromPages([COVER, BODY, ZONE_PAGE, NO_ZONE_PAGE], { fileName: 'c.pdf', symbolZones: [ZONE] })
    const titles = reader.sections.map((s) => s.title)
    expect(titles).toContain('Chart-E · Chart-D · Chart-D left · Chart-D right')
    expect(titles).toContain('Chart-A')
    const ts = all(reader)
    expect(ts).toContain('**Chart-C**')
    expect(ts).toContain('**Chart-B**')
  })

  it('un titre de diagramme lu sur la page de zone, hors de la boîte et du dessous, reste où il était', () => {
    const page = [L('Chart-F', { y: 600 }), L('Knit all rows of Chart-F twice.', { y: 587 }), ...ZONE_PAGE.slice(1)]
    const { reader } = buildReaderFromPages([COVER, BODY, page], { fileName: 'c.pdf', symbolZones: [ZONE] })
    const f = reader.sections.find((s) => s.title === 'Chart-F')
    expect(f).toBeTruthy()
    expect(f.steps.map((st) => st.t)).toContain('Knit all rows of Chart-F twice.')
    expect(reader.sections.map((s) => s.title)).toContain('Chart-E · Chart-D · Chart-D left · Chart-D right')
  })

  it('une zone sans aucun titre de diagramme ne crée pas de section : comportement actuel', () => {
    const page = [L('Version 1.1 | January 2016 Creamohne', { size: 10.5, y: 548 }), L('junction to Chart D', { size: 8, y: 493 })]
    const withZone = buildReaderFromPages([COVER, BODY, page], { fileName: 'c.pdf', symbolZones: [ZONE] })
    const without = buildReaderFromPages([COVER, BODY, page], { fileName: 'c.pdf' })
    expect(withZone.symbolZoneSections).toEqual([])
    expect(withZone.reader.sections.map((s) => s.title)).not.toContain('Diagramme')
    expect(withZone.reader.sections).toEqual(without.reader.sections)
  })

  it('Knits-to-Wear : sans titre dans ou sous la boîte, les titres de diagramme juste AU-DESSUS sont pris', () => {
    // Titre 8 pt au-dessus du haut de la boîte (y1 = 527), puis les lignes du diagramme.
    const page = [
      L('CHART A3 PART 1', { y: 535 }),
      L('knit through back loop', { size: 8, y: 300 }),
      L('Copyright 2015. This work is licensed under Creative Commons.', { size: 6, y: 47 }),
    ]
    const { reader, symbolZoneSections } = buildReaderFromPages([COVER, BODY, page], { fileName: 'k.pdf', symbolZones: [ZONE] })
    expect(symbolZoneSections.map((z) => z.titles)).toEqual([['CHART A3 PART 1']])
    const charts = reader.sections.filter((s) => /CHART A3|Diagramme/.test(s.title))
    expect(charts.map((s) => s.title)).toEqual(['CHART A3 PART 1'])
    expect(charts[0].steps.map((st) => st.t)).toContain('knit through back loop')
  })

  it('un titre au-dessus de la boîte n\'est pas pris quand un titre est dans la boîte ou dessous', () => {
    const page = [L('Chart-F', { y: 535 }), L('Knit all rows of Chart-F twice.', { y: 532 }), ...ZONE_PAGE.slice(1)]
    const { symbolZoneSections } = buildReaderFromPages([COVER, BODY, page], { fileName: 'c.pdf', symbolZones: [ZONE] })
    expect(symbolZoneSections[0].titles).toEqual(['Chart-E', 'Chart-D', 'Chart-D left', 'Chart-D right'])
  })

  it('texture-twist-shawl-da p5 : le texte d’une section ordinaire couvert par la boîte reste dans sa section', () => {
    // Boîte de zone sur toute la page (légende en police de symboles à droite) : les rangs de
    // « Final Border » restent des rangs de cette section, dans l'ordre.
    const page = [
      L('Final Border', { bold: true, size: 14, y: 300 }),
      L('Row 1: K5, knit to marker, M1L, K5.', { y: 280 }),
      L('Row 2: Knit to end of row.', { y: 268 }),
      L('Repeat R1-R2 once more.', { y: 256 }),
    ]
    const { reader } = buildReaderFromPages([COVER, BODY, page], { fileName: 't.pdf', symbolZones: [{ page: 3, x0: 0, y0: 40, x1: 600, y1: 700 }] })
    const fb = reader.sections.find((s) => s.title === 'Final Border')
    expect(fb.steps.map((st) => st.t)).toEqual(['Row 1: K5, knit to marker, M1L, K5.', 'Row 2: Knit to end of row.', 'Repeat R1-R2 once more.'])
  })

  it('sans zone : comportement actuel, les titres vides sont sauvés en notes **…**', () => {
    const { reader, symbolZoneSections } = buildReaderFromPages([COVER, BODY, ZONE_PAGE], { fileName: 'c.pdf' })
    expect(all(reader)).toContain('**Chart-D**')
    expect(symbolZoneSections).toEqual([])
  })
})

// Lot gants et moufles (19/12) : « mitts » ou « pouce » font désormais d'un sous-titre un vrai
// titre de partie. Vide, il n'était plus rétrogradé dans l'introduction et disparaissait
// (Maze mitts, « Lace mitts »). Un titre vide de partie de main est gardé en remarque.
describe('buildReaderFromPages — titres vides de gants et moufles : jamais perdus', () => {
  const textOf = (reader) => reader.sections.flatMap((s) => [s.title, ...s.steps.map((st) => st.t)]).join('\n')

  it.each(['Lace mitts', 'Thumb gusset', 'Fingers'])('garde « %s » suivi immédiatement d’un autre titre', (title) => {
    const pages = [[
      L('Maze', { size: 24 }),
      L(title, { bold: true, size: 14 }),
      L('LEFT SIDE', { bold: true, size: 14 }),
      L('Row 1: knit 10 sts.'),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'maze.pdf' })
    expect(textOf(reader)).toContain(title)
  })
})

describe('buildReaderFromPages — fragments du titre de couverture (R0398)', () => {
  const coverPages = () => [
    [
      L('PREMIUM', { size: 12, y: 725 }),
      L('R0398', { size: 10, y: 209 }),
      L('Chaussettes à', { size: 35, y: 159 }),
      L('motifs de losanges', { size: 35, y: 114 }),
    ],
    [
      L('R0398', { size: 10, y: 806 }),
      L('Chaussettes', { size: 35, y: 767 }),
      L('à motifs de losanges', { size: 35, y: 737 }),
      L('Design : Arne & Carlos', { y: 719 }),
      L('Les explications pour les tailles sont séparées par un tiret,', { y: 638 }),
      L('depuis la plus petite jusqu’à la plus grande.', { y: 626 }),
      L('ÉCHANTILLON', { bold: true, y: 302 }),
      L('30 m. et 42 rgs = 10 x 10 cm.', { y: 290 }),
      L('RÉALISATION :', { bold: true, y: 194 }),
      L('Monter 56 m. et fermer en rond.', { y: 182 }),
      L('Rang 1 : tricoter à l’endroit.', { y: 170 }),
      L('Rang 2 : tricoter à l’endroit.', { y: 158 }),
    ],
  ]
  it('ne laisse ni « R0398 » ni les fragments du titre en sections, et préserve la phrase d’intro', () => {
    const { reader, pattern } = buildReaderFromPages(coverPages(), { fileName: 'r0398.pdf' })
    const titles = reader.sections.map((s) => s.title)
    expect(titles).not.toContain('R0398')
    expect(titles).not.toContain('Chaussettes')
    expect(titles).not.toContain('Chaussettes à')
    expect(titles).not.toContain('motifs de losanges')
    expect(titles).not.toContain('à motifs de losanges')
    expect(pattern.name).toBe('Chaussettes à motifs de losanges')
    // la phrase d'intro réelle est préservée (Présentation), pas perdue avec la section
    const tout = JSON.stringify(reader.sections)
    expect(tout).toContain('Les explications pour les tailles')
    // et le vrai travail reste
    expect(titles).toContain('RÉALISATION')
  })
  it('garde-fou : une vraie rubrique d’un seul mot qui est un fragment du titre reste une section', () => {
    const pages = [[
      L('Chaussettes à motifs de losanges', { size: 35, y: 800 }),
      L('Motifs', { bold: true, y: 700 }),
      L('Tricoter le motif en jersey endroit.', { y: 688 }),
      L('Rang 1 : tricoter.', { y: 676 }),
      L('Rang 2 : tricoter.', { y: 664 }),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'x.pdf' })
    expect(reader.sections.map((s) => s.title)).toContain('Motifs')
  })
})

// Titre et auteur d'un patron à couverture sans texte propre (cas réel, 24/12) :
// la page « Table of contents » (20 pt) battait la couverture et donnait son titre au patron ;
// l'auteur tenait sur deux lignes (« Designer: » puis le nom) en page 3.
describe('titre du patron : une page de sommaire ne le fournit jamais', () => {
  const COVER = [L('HARBOUR JUMPER', { size: 18, y: 700 }), L('SIZE 1-7', { size: 12, y: 680 })]
  const tocPage = (heading) => [
    L(heading, { size: 20, y: 800 }), L('Techniques', { size: 9, y: 780 }), L('Back panel', { size: 9, y: 770 }),
  ]
  it.each(['Table of contents', 'Contents', 'Sommaire', 'Table des matières', 'Inhalt', 'Inhaltsverzeichnis',
    'Índice', 'Contenido', 'Tabla de contenidos', 'Indice', 'Inhoud', 'Indhold', 'Innehåll', 'Innhold', 'Sumário'])(
    'la page « %s » ne donne pas le titre, la couverture le garde', (heading) => {
      const { pattern } = buildReaderFromPages([COVER, tocPage(heading)], { fileName: 'x.pdf' })
      expect(pattern.name).toBe('HARBOUR JUMPER')
    })
  it('sans couverture exploitable, le nom de fichier nettoyé remplace le titre de sommaire', () => {
    const { pattern } = buildReaderFromPages([[L('Sommaire', { size: 20, y: 800 }), L('Corps', { size: 9, y: 780 })]],
      { fileName: 'pull_raglan-torsades.pdf' })
    expect(pattern.name).toBe('pull raglan torsades')
  })
  it('garde-fou : une page légitime qui commence par « Contents of the kit » garde son vrai titre', () => {
    const pages = [[
      L('Contents of the kit', { size: 24, y: 800 }), L('Needles 4 mm', { size: 9, y: 780 }),
    ]]
    const { pattern } = buildReaderFromPages(pages, { fileName: 'x.pdf' })
    expect(pattern.name).toBe('Contents of the kit')
  })
  it('une ligne de tailles « SIZE 1-7 » de même taille que le titre n’est pas agrafée en sous-titre', () => {
    const cover = [L('HARBOUR JUMPER', { size: 18, y: 700 }), L('SIZE 1-7', { size: 18, y: 680 })]
    const { pattern } = buildReaderFromPages([cover], { fileName: 'x.pdf' })
    expect(pattern.name).toBe('HARBOUR JUMPER')
  })
  it.each(['No. 5 Shawl', 'N° 7 Châle', 'Nr. 3 Mütze'])('un vrai titre « %s » n’est pas pris pour un numéro de patron', (title) => {
    const { pattern } = buildReaderFromPages([[L(title, { size: 24, y: 700 }), L('Needles 4 mm', { size: 9, y: 680 })]], { fileName: 'x.pdf' })
    expect(pattern.name).toBe(title)
  })
  it.each(['Size 4 Cardigan', 'Taille 2 Pull'])('un vrai sous-titre « %s » reste agrafé au titre', (sub) => {
    const cover = [L('SEASIDE', { size: 24, y: 700 }), L(sub, { size: 20, y: 680 })]
    expect(buildReaderFromPages([cover], { fileName: 'x.pdf' }).pattern.name).toBe(`SEASIDE ${sub}`)
  })
  it('« SIZE 1-7 (XS-XL) » avec parenthèse finale est refusé comme sous-titre', () => {
    const cover = [L('SEASIDE', { size: 24, y: 700 }), L('SIZE 1-7 (XS-XL)', { size: 20, y: 680 })]
    expect(buildReaderFromPages([cover], { fileName: 'x.pdf' }).pattern.name).toBe('SEASIDE')
  })
  it('« TAILLES 1 à 7 » est refusé comme sous-titre', () => {
    const cover = [L('SEASIDE', { size: 24, y: 700 }), L('TAILLES 1 à 7', { size: 20, y: 680 })]
    expect(buildReaderFromPages([cover], { fileName: 'x.pdf' }).pattern.name).toBe('SEASIDE')
  })
  it('un numéro de patron « NO. 026 07 » de même taille que le titre n’est pas le titre', () => {
    const cover = [L('NO. 026 07', { size: 18, y: 710 }), L('HARBOUR JUMPER', { size: 18, y: 700 })]
    const { pattern } = buildReaderFromPages([cover], { fileName: 'x.pdf' })
    expect(pattern.name).toBe('HARBOUR JUMPER')
  })
})

describe('nom de fichier de repli : nettoyé', () => {
  const nameOf = (fileName) => buildReaderFromPages([[L('1', { size: 9 })]], { fileName }).pattern.name
  it('sépare sur _ . - et retire un suffixe de révision ou de date', () => {
    expect(nameOf('LINDOK_leafsweater._Revised_May_3rd.pdf')).toBe('Lindok leafsweater')
    expect(nameOf('mon-pull_v2.pdf')).toBe('mon pull')
    expect(nameOf('Bonnet.Torsades_final.pdf')).toBe('Bonnet Torsades')
    expect(nameOf('Cardigan_Updated_2024-03-12.pdf')).toBe('Cardigan')
  })
  it.each([
    ['drops-231-12.pdf', 'drops 231 12'], ['Bonnet_3.pdf', 'Bonnet 3'], ['1234-5678.pdf', '1234 5678'], ['Poncho-1950.pdf', 'Poncho 1950'],
    ['Bonnet_3_v2.pdf', 'Bonnet 3'],
    ['Cardigan_October_6th.pdf', 'Cardigan'], ['Cardigan_12_May_2024.pdf', 'Cardigan'], ['Cardigan_2024-03-12.pdf', 'Cardigan'], ['Cardigan_2024.pdf', 'Cardigan'],
  ])('« %s » : un numéro de patron reste, une date part', (file, expected) => { expect(nameOf(file)).toBe(expected) })
  it('garde un nom qui n’a pas de suffixe, et ne vide jamais le nom', () => {
    expect(nameOf('pull_raglan.pdf')).toBe('pull raglan')
    expect(nameOf('Revised_Edition.pdf')).toBe('Revised Edition')
  })
})

describe('parseAuthorLine : libellés « conception » supplémentaires', () => {
  it.each([
    ['Author and designer: Ana Lind', 'Ana Lind'],
    ['Designed by Ana Lind', 'Ana Lind'],
    ['Design by Ana Lind', 'Ana Lind'],
    ['Designer: Ana Lind', 'Ana Lind'],
    ['Design: Ana Lind', 'Ana Lind'],
    ['Conçu par Ana Lind', 'Ana Lind'],
    ['Diseñado por Ana Lind', 'Ana Lind'],
    ['Entworfen von Ana Lind', 'Ana Lind'],
    ['Entwurf: Ana Lind', 'Ana Lind'],
  ])('%s', (line, expected) => {
    expect(parseAuthorLine(line)).toBe(expected)
  })
  it('« Designed by » en pied de page : la queue (for, tiret, copyright) n’est pas le nom', () => {
    expect(parseAuthorLine('Designed by Karla Bergdal for Hobbii - Copyright © 2018 - All rights reserved.')).toBe('Karla Bergdal')
    expect(parseAuthorLine('Design by Bianca Elmore - Owl & Oak Studio LLC- 2026- Pg 1')).toBe('Bianca Elmore')
  })
  it('« Designed by hand, … » en prose ne donne pas d’auteur', () => {
    expect(parseAuthorLine('Designed by hand, this sweater is knit from the top down')).toBeNull()
  })
  it.each([
    ['Designed by Anna Maria de la Cruz', 'Anna Maria de la Cruz'],
    ['Designed by Jean-Pierre Smith, Knitwear Studio', 'Jean-Pierre Smith'],
    ['Design by Jane Doe & John Roe', 'Jane Doe & John Roe'],
    ['Designed by Anna Maria Cruz', 'Anna Maria Cruz'],
  ])('crédit réel « %s » conservé', (line, expected) => {
    expect(parseAuthorLine(line)).toBe(expected)
  })
  it.each(['Designed by the author in 2021', 'Design by hand with love.', 'Designed by hand, this sweater is knit from the top down'])(
    'prose « %s » : pas d’auteur', (line) => { expect(parseAuthorLine(line)).toBeNull() })
  it('« Designed by Hobbii - Copyright » : la marque seule n’est pas un auteur', () => {
    expect(parseAuthorLine('Designed by Hobbii.com - Copyright © 2019 - All rights reserved. Page 1')).toBeNull()
  })
  it('une phrase qui contient seulement le mot ne donne pas d’auteur', () => {
    expect(parseAuthorLine('The designed by hand look is lovely')).toBeNull()
    expect(parseAuthorLine('Designer:')).toBeNull()
  })
})

describe('auteur : libellé seul sur sa ligne, nom sur la suivante', () => {
  const pages = (extraBefore = []) => [
    [L('HARBOUR JUMPER', { size: 18, y: 700 })],
    [L('Table of contents', { size: 20, y: 800 }), L('Techniques', { size: 9, y: 780 })],
    [
      ...extraBefore,
      L('Credits', { size: 20, y: 800 }),
      L('Designer:', { size: 9, y: 780 }),
      L('Ana Lind', { size: 9, y: 770 }),
      L('Graphic design:', { size: 9, y: 760 }),
      L('Ana Lind', { size: 9, y: 750 }),
    ],
  ]
  it('lit l’auteur en page 3, les deux lignes deviennent une note', () => {
    const { pattern, reader } = buildReaderFromPages(pages(), { fileName: 'x.pdf' })
    expect(pattern.author).toBe('Ana Lind')
    expect(reader.sections.map((s) => s.title)).not.toContain('Designer')
    expect(JSON.stringify(reader.sections)).toContain('Designer: Ana Lind')
  })
  it.each(['Stockinette Stitch', 'Garter Stitch', 'Point Mousse', 'Punto Bobo', 'Glatt Rechts', 'Jersey Endroit', 'Back Panel', 'Yarn Needles'])(
    '« Design: » suivi de « %s » : ni auteur, ni ligne retirée', (next) => {
      const p = pages()
      p[2] = [L('Design:', { size: 9, y: 780 }), L(next, { size: 9, y: 770 }), L('Knit every row until the piece is long enough.', { size: 9, y: 760 })]
      const { pattern, reader } = buildReaderFromPages(p, { fileName: 'x.pdf' })
      expect(pattern.author).toBe('')
      expect(JSON.stringify(reader)).toContain(next)
    })
  it('un libellé suivi d’une phrase ou d’un chiffre ne donne pas d’auteur', () => {
    const p = pages()
    p[2] = [L('Designer:', { size: 9, y: 780 }), L('See page 12 for details.', { size: 9, y: 770 })]
    expect(buildReaderFromPages(p, { fileName: 'x.pdf' }).pattern.author).toBe('')
  })
})

describe('import.rowsInTechnique : des rangs restés dans une technique sont signalés', () => {
  const page = (rows) => { let y = 700; return rows.map(([text, gap = 12, size = 9]) => ({ text, size, bold: false, y: (y -= gap) })) }
  const head = [['Techniques', 0, 20], ['Double knitting', 24], ['Only the knit stitches are worked on each of the two rows given below, slowly.']]
  const codes = (rows) => buildReaderFromPages([[], page(rows)], { fileName: 'x.pdf' }).warnings.filter((w) => w?.code === 'import.rowsInTechnique')
  it('un avertissement avec le nom de la technique et le nombre de rangs', () => {
    const w = codes([...head, ['Row 1 (RS): work the knit columns, leave the purl columns.'], ['Row 2 (WS): leave the purl columns, work the knit columns.']])
    expect(w.map((x) => x.params)).toEqual([{ section: 'Double knitting', count: 2 }])
  })
  it('aucun avertissement sans rang', () => { expect(codes(head)).toEqual([]) })
  it('une partie prise pour une technique : son montage chiffré est signalé', () => {
    const part = [...head, ['Front neck decreases', 24], ['Cast on 120 stitches with the thick needles and join in the round.'], ['Work until the piece is long enough.'], ['Then rest your hands.']]
    expect(codes(part).map((x) => x.params)).toEqual([{ section: 'Front neck decreases', count: 1 }])
    expect(codes([...part, ['Row 1: knit all the stitches.']])).toEqual([]) // des rangs suivent : section à part, rien à signaler
  })
  it('un petit montage d’exemple dans une technique ne dit rien', () => {
    expect(codes([...head, ['Corded edge', 24], ['Cast on 4 stitches and slide them to the other end of the needle.'], ['Go on like that.'], ['Pull the yarn tight each time.']])).toEqual([])
  })
})

describe('buildReaderFromPages — rien ne part avec le titre d’un bloc ou la ligne de l’auteur', () => {
  const title = (text, y) => L(text, { bold: true, size: 14, y })
  const text = (text, y) => L(text, { y })
  const build = (...page) => buildReaderFromPages([
    [L('Lac Bleu', { size: 24, y: 760 }), ...page],
    [title('DOS', 760), text('Rang 1 : monter 40 (44, 48) m.', 740), text('Rang 2 : tricoter à l’endroit.', 728)],
  ], { fileName: 'lac.pdf' })
  const all = (r) => JSON.stringify(r.reader)

  it('« Design: Ana Lind | Autumn 2024 » : l’auteur est lu, la saison reste en note', () => {
    const r = build(text('Design: Ana Lind | Autumn 2024', 730), text('Un châle léger.', 700))
    expect(r.pattern.author).toBe('Ana Lind')
    expect(all(r)).toContain('Design: Ana Lind | Autumn 2024')
  })
  it('« Design: Ana Lind » : tout est dans l’auteur, la ligne n’est pas répétée', () => {
    const r = build(text('Design: Ana Lind', 730), text('Un châle léger.', 700))
    expect(r.pattern.author).toBe('Ana Lind')
    expect(all(r)).not.toContain('Ana Lind')
  })
  it.each(['ÉCHANTILLON, AVEC UN LÉGER ÉTIREMENT', 'ÉCHANTILLON (APRÈS BLOCAGE)', 'ÉCHANTILLON TAILLE XL', 'ÉCHANTILLON DU POINT DE LA MANCHE'])(
    '« %s » reste en tête de son bloc', (t) => {
      const r = build(title(t, 730), text('22 m x 30 rangs = 10 x 10 cm', 710))
      expect(all(r)).toContain(t)
      expect(all(r)).toContain('22 m x 30 rangs')
    })
  it('« QUALITÉ DU FIL » : ce titre de bloc est remplacé par celui de l’app', () => {
    expect(all(build(title('QUALITÉ DU FIL', 730), text('100 % laine, 50 g = 100 m', 710)))).not.toContain('QUALITÉ DU FIL')
  })
  // Titre qui change de fil entre deux rangs : une consigne de la section en cours, pas le bloc Fil.
  const work = (...rest) => build(...[title('DOS', 700), text('Rang 1 : monter 40 (44, 48) m.', 680), text('Rang 2 : tricoter à l’endroit.', 668), ...rest])
  const dos = (r) => r.reader.sections.filter((s) => s.title === 'DOS' || s.title === 'DOS (1)')[0].steps.map((st) => st.t.replace(/\*\*/g, ''))
  const yarnBlock = (r) => r.reader.reference.tabs.flatMap((t) => t.blocks).filter((b) => b.h3 === 'Fil')
  it.each(['PASSER AU FIL B', 'Avec le fil noir, faire un cm', 'With red yarn', 'Passare al filato B'])(
    '« %s » entre deux rangs : la consigne et les rangs qui suivent restent dans la section en cours', (t) => {
      const r = work(title(t, 640), text('Rang 3 : tricoter à l’envers.', 620), text('Rang 4 : tricoter à l’endroit.', 608))
      expect(dos(r).map((x) => x.replace(/^Rang (\d).*/, 'r$1'))).toEqual(['r1', 'r2', t, 'r3', 'r4'])
      expect(yarnBlock(r)).toEqual([])
      expect(r.reader.sections.map((s) => s.title)).not.toContain('Instructions')
    })
  it('consigne « Avec le fil rose et le crochet 3,5 mm » : écrite une seule fois', () => {
    const r = work(title('Avec le fil rose et le crochet 3,5 mm', 640), text('Rang 3 : tricoter à l’envers.', 620))
    expect(all(r).split('Avec le fil rose').length).toBe(2)
  })
  it('partie au nom inconnu (« PETITS YEUX »), consigne de fil, puis ses rangs : une seule section, à cocher', () => {
    const r = work(title('PETITS YEUX', 650), title('Avec le fil noir, faire un cm', 640), text('Rang 1 : 6 ms dans le cm.', 620), text('Rang 2 : 12 ms.', 608))
    const eyes = r.reader.sections.find((s) => s.title === 'PETITS YEUX')
    expect(eyes.kind).toBe('autre')
    expect(eyes.steps).toHaveLength(3)
  })
  it('consigne de fil juste après une rubrique de référence : ses rangs font une section de travail', () => {
    const r = work(title('ABRÉVIATIONS', 655), text('m = maille', 648), title('PASSER AU FIL B', 640), text('Rang 3 : tricoter à l’envers.', 620))
    expect(r.reader.sections.find((s) => s.title === 'PASSER AU FIL B').steps.map((st) => st.t)).toEqual(['Rang 3 : tricoter à l’envers.'])
    expect(yarnBlock(r)).toEqual([])
  })
  it('légende « Fil A », « Fil B » sous une section de travail : elle y reste, rien dans le bloc Fil', () => {
    const r = work(title('Fil A', 640), text('Fil B', 620), text('Fil C', 608))
    expect(dos(r).join(' | ')).toMatch(/Fil A \| Fil B.*Fil C/)
    expect(yarnBlock(r)).toEqual([])
  })
  it('rubrique « FIL » imprimée après le travail : elle reste le bloc Fil', () => {
    expect(JSON.stringify(yarnBlock(work(title('FIL', 640), text('Mérinos bleu ciel', 620))))).toContain('Mérinos bleu ciel')
  })
  it('« Fil A » suivi d’une quantité, ou avant tout rang : c’est le bloc Fil', () => {
    expect(JSON.stringify(yarnBlock(work(title('Fil A', 640), text('Mérinos bleu, 100 g', 620))))).toContain('100 g')
    expect(JSON.stringify(yarnBlock(build(title('Fil A', 700), text('Mérinos bleu', 680))))).toContain('Mérinos bleu')
  })
  const times = (r, t) => all(r).split(t).length - 1
  it('un titre déjà écrit dans son bloc n’y est qu’une fois', () => {
    const t = 'ÉCHANTILLON, AVEC UN LÉGER ÉTIREMENT'
    expect(times(build(title(t, 730), text(`${t} : 22 m x 30 rangs = 10 x 10 cm`, 710)), t)).toBe(1)
  })
  it('une technique garde son titre long, sans le répéter en première ligne', () => {
    const t = 'DIMINUTIONS POUR LE BOUT DU PIED'
    expect(times(build(text(t, 730), text('Lire chaque rang avant de commencer.', 710), text('Serrer doucement le fil.', 696)), t)).toBe(1)
  })
  it('un titre de vente au-dessus d’un lien de boutique ne revient pas en première ligne du bloc', () => {
    const t = 'FIL, À COMMANDER ICI'
    const r = build(title(t, 730), text('https://shop.hobbii.fr/lac', 715), text('Coton doux, 3 pelotes de 50 g', 640))
    expect(all(r)).toContain('Coton doux, 3 pelotes de 50 g')
    expect(all(r)).not.toContain(t)
  })
  it('stats.noiseLinesDropped : lignes de vente, bloc de contact et titres écartés sont comptés', () => {
    const none = { commercial: 0, legal: 0, contact: 0, pageNumber: 0, caption: 0, repeated: 0 }
    expect(build(text('Un châle léger.', 700)).stats.noiseLinesDropped).toEqual(none)
    expect(build(text('www.hobbii.fr', 700), text('© 2024 Ana Lind', 690)).stats.noiseLinesDropped).toEqual({ ...none, commercial: 1, legal: 1 })
    expect(build(title('CONTACT', 700), text('Écrivez à notre équipe.', 680), text('Nous répondons vite.', 668)).stats.noiseLinesDropped)
      .toEqual({ ...none, contact: 3 }) // le titre et ses deux lignes
    expect(build(title('À TRÈS VITE EN LIGNE', 700), text('www.hobbii.fr', 688)).stats.noiseLinesDropped).toEqual({ ...none, commercial: 2 })
  })
  it('« ÉCHANTILLON » seul est remplacé par le titre du bloc', () => {
    expect(all(build(title('ÉCHANTILLON', 730), text('22 m x 30 rangs = 10 x 10 cm', 710)))).not.toContain('ÉCHANTILLON')
  })
})

// Tâche 5 (Salty Days, 25/12) : « BACK YOKE » (titre de partie, grande police) est suivi sans rien entre les deux de
// « SECTION 1 » (plus petit). La partie est restée vide, son titre est devenu une remarque grasse de la section
// suivante : la première partie s'appelait « SECTION 1 (1) ». Le titre de la partie doit survivre.
describe('buildReaderFromPages : titre de partie suivi directement d\'un sous-titre plus petit', () => {
  const T = (text, y, size, extra = {}) => ({ text, size, bold: false, y, parts: [{ x: 58.6, text }], ...extra })
  const ROWS = (y0) => [
    T('Row 1 (RS): K2, p2, *k1, p2* to last 2 sts, k2.', y0, 9.49),
    T('Row 2 (WS): P2, k2, *p1, k2* to last 2 sts, p2.', y0 - 15, 9.49),
    T('Row 3 (RS): K2, p2, *k1, p2* to last 2 sts, k2.', y0 - 30, 9.49),
    T('Row 4 (WS): P2, k2, *p1, k2* to last 2 sts, p2.', y0 - 45, 9.49),
  ]
  const page = (...lines) => [T('Sample Pullover', 802, 20.8), ...lines]
  const cover = [T('Sample Pullover', 734, 33), T('A relaxed pullover worked top down in the round.', 300, 10)]
  const build = (...pages) => buildReaderFromPages([cover, ...pages], { fileName: 'Sample_Pullover.pdf' })
  const titles = (r) => r.reader.sections.map((s) => s.title)

  it('la première partie porte le titre de la partie, « SECTION 1 » devient sa première remarque', () => {
    const r = build(page(
      T('BACK PANEL', 764, 13.48), T('SECTION 1', 728, 10.49),
      T('Cast on 20 (23, 26, 29, 29) sts with a 5 mm circular needle.', 697, 9.49), ...ROWS(667),
      T('SECTION 2:', 580, 10.49), ...ROWS(550),
    ))
    expect(titles(r)).toEqual(['Présentation', 'BACK PANEL', 'SECTION 2'])
    const back = r.reader.sections.find((s) => s.title === 'BACK PANEL')
    expect(back).toBeTruthy()
    expect(back.kind).toBe('corps')
    const first = back.steps[0]
    expect(first.t).toBe('**SECTION 1**')
    expect(first.note).toBe(true)
    expect(back.steps.map((s) => s.t).join('|')).toContain('Cast on 20 (23, 26, 29, 29) sts')
    expect(titles(r)).not.toContain('SECTION 1')
  })

  it('garde-fou : un titre vide qui n\'est pas une partie reste une remarque de la section suivante', () => {
    const r = build(page(T('Bon à savoir', 764, 13.48), T('SECTION 1', 728, 10.49), ...ROWS(697)))
    const sec = r.reader.sections.find((s) => s.title === 'SECTION 1')
    expect(sec).toBeTruthy()
    expect(sec.steps[0].t).toBe('**Bon à savoir**')
  })

  it('garde-fou : une partie vide suivie d\'un titre de même taille ou plus grand ne le remplace pas', () => {
    const r = build(page(T('BACK PANEL', 764, 13.48), T('Setup rows', 728, 13.48), ...ROWS(697)))
    expect(titles(r)).toContain('Setup rows')
    expect(titles(r)).not.toContain('BACK PANEL')
  })

  it('garde-fou : le sous-titre qui porte une portée de taille garde son titre', () => {
    const sized = [T('Sample Pullover', 734, 33), T('Sizes: XS (S, M, L, XL)', 300, 10)]
    const r = buildReaderFromPages([sized, page(T('BACK PANEL', 764, 13.48), T('Only sizes S and L:', 728, 10.49), ...ROWS(697))], { fileName: 'Sample_Pullover.pdf' })
    expect(r.reader.sizeLabels).toEqual(['XS', 'S', 'M', 'L', 'XL']) // anti-test-vide : les tailles sont connues
    expect(titles(r)).toContain('Only sizes S and L')
    expect(titles(r)).not.toContain('BACK PANEL')
  })
})

// Tâche 5 (Salty Days, 25/12) : la légende du dessin des côtes devenait une section {pelote} qui avalait les
// conseils de taille ; `ease` restait vide. Structure de la page 2 du patron, textes inventés.
describe('buildReaderFromPages : conseils de taille sous la légende d’un dessin', () => {
  const T = (text, y, o = {}) => {
    const { x = 49.1, ...rest } = o
    return { text, size: 9.49, bold: false, y, parts: [{ x, text }], ...rest }
  }
  const cover = [T('Sample Pullover', 734, { size: 33, x: 137 }), T('A relaxed pullover worked top down in the round.', 300)]
  const page = [
    T('Sample Pullover', 802, { size: 20.8, x: 201 }),
    T('SIZES:', 770), T('XS (S, M, L, XL)', 755),
    T('FINISHED GARMENT MEASUREMENTS:', 725),
    T('a. Finished bust circumference: 100 (112, 123, 135, 147) cm.', 710),
    T('b. Length from underarm to hem: 37 (37, 37, 39, 39) cm.', 695),
    T('2 X 2 RIB STITCH', 552, { x: 407 }),
    T('Choose a size that is 10-15 cm / 4-6” bigger than your bust circumference for a roomy look,', 350),
    T('this will also let the fabric drape well.', 335),
    T('Tip! If you are between two sizes, I recommend choosing the bigger size.', 320),
    T('Sample in size S, the model has a bust of approx. 87 cm / 34.25”.', 290),
    T('GAUGE:', 260),
    T('17 sts x 24 rows = 10 cm in rib on 5 mm needles.', 245),
  ]
  const r = buildReaderFromPages([cover, page], { fileName: 'Sample_Pullover.pdf' })

  it('la légende n’ouvre pas de section', () => {
    expect(r.reader.sections.map((s) => s.title)).not.toContain('2 X 2 RIB STITCH')
  })
  it('la phrase de taille nourrit ease', () => {
    expect(r.reader.easeHint).toBe('Choose a size that is 10-15 cm / 4-6” bigger than your bust circumference for a roomy look, this will also let the fabric drape well.')
  })
  it('les trois phrases sont dans les conseils, dans l’ordre', () => {
    const tipsTab = r.reader.reference.tabs.find((t) => t.id === 'tips')
    expect(tipsTab.blocks[0].p).toEqual([
      'Choose a size that is 10-15 cm / 4-6” bigger than your bust circumference for a roomy look, this will also let the fabric drape well.',
      'Tip! If you are between two sizes, I recommend choosing the bigger size.',
      'Sample in size S, the model has a bust of approx. 87 cm / 34.25”.',
    ])
  })
  it('ces phrases ne restent pas en doublon dans le corps ni dans la présentation', () => {
    const body = JSON.stringify(r.reader.sections)
    expect(body).not.toContain('Choose a size')
    expect(body).not.toContain('between two sizes')
  })
})
