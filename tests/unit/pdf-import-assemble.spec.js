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

// Non-régression (gate 25 réfs, patron margalida-dress-fr) : un titre vide qui n'a
// PAS la forme « mot-clé de travail + parenthèse » (isRescuableTitle) reste écarté en
// silence, comme avant ce correctif — c'est du bruit de page (bandeau, code de
// taille, libellé générique), pas une instruction perdue. Sans ce garde, le premier
// jet du correctif fusionnait CES titres aussi et faisait régresser le gate corpus
// (moyenne 0.6052 → 0.5988, aucun des titres fusionnés en trop n'étant réel).
describe('buildReaderFromPages — sections vides NON rescapables : toujours écartées en silence', () => {
  it('« S (M) L » (parenthèse mais aucun mot-clé de section connu) et « CORPS » (mot-clé connu mais SANS parenthèse) restent écartées, aucune note parasite', () => {
    const pages = [[
      L('Patron Ejemplo', { size: 24 }),
      L('S (M) L', { bold: true, size: 14 }),
      L('CORPS', { bold: true, size: 14 }),
      L('DOS', { bold: true, size: 14 }),
      L('Vuelta 1: montar 100 m.'),
    ]]
    const { reader } = buildReaderFromPages(pages, { fileName: 'ejemplo.pdf' })
    expect(reader.sections.some((s) => s.title === 'S (M) L')).toBe(false)
    expect(reader.sections.some((s) => s.title === 'CORPS')).toBe(false)
    const dos = reader.sections.find((s) => s.title === 'DOS')
    expect(dos).toBeTruthy()
    expect(dos.steps).toHaveLength(1) // pas de note parasite en tête
    expect(dos.steps[0].t).not.toMatch(/\*\*/)
  })
})

// Un arbitrage (tranché le 03/09, option 1 « élargir le sauvetage ») :
// isRescuableTitle (parenthèse + kind reconnu) laisse perdre du contenu réel sur 3
// patrons mesurés du corpus réel — bird-nest-es (la page GUÍA quasi entière : « GUÍA »,
// « Foto 1 Foto 2 », « Foto 5 Foto 6 », « Foto 7 Foto 8 » jetés alors que le corps
// renvoie aux « mira la foto N »), frostwork-shawl-fr (items « 7. T10AV » / « 8. T10AR »
// de la légende du diagramme), hooked-on-you-scarf-es (« Lado anverso », légende jumelle
// de « Lado reverso »). Ces titres sont des LÉGENDES — items numérotés, légendes de
// photos, en-tête de page photo-tuto, jumeau d'une légende gardée — et le rescapture
// élargi reste conditionné à ces formes (isLegendTitleRescuable, assemble.js), mesurées
// contre l'inventaire complet des sections vides des 26 témoins du banc pour ne rouvrir
// AUCUNE porte au bruit que le mécanisme ferme (cf. contre-tests ci-dessous).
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

  it('contre-test suite : un premier mot différent au milieu arrête le parcours', () => {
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
    expect(JSON.stringify(reader.sections)).not.toContain('**Chart-E**')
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

  // Contre-tests : le bruit que le mécanisme ferme reste jeté (inventaire complet des
  // sections vides des 26 témoins du banc, re-vérifié jeté avec le rescapture élargi).
  it('contre-test bandeau : « HASHTAGS PARA LAS REDES » + « SOCIALES » vidés restent écartés (12 occurrences dans le banc)', () => {
    const pages = [
      [L('Pull Ejemplo', { size: 24 })],
      [
        L('HASHTAGS PARA LAS REDES', { bold: true, size: 14 }),
        L('SOCIALES', { bold: true, size: 14 }),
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

  it('contre-test jumeau : la comparaison est STRICTE sur la casse — « Pattern » vide n’est pas le jumeau de « PATTERN » gardé (mia-cardigan)', () => {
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
    expect(body.steps.some((s) => /^\*\*Pattern\*\*$/.test(s.t))).toBe(false)
    expect(JSON.stringify(reader.sections)).not.toContain('**Pattern**')
  })

  it('contre-test légende isolée : « Photo 1 Photo 2 Photo 3 » vide SANS voisine de légende reste écarté (soft-twist : la référence du banc ne l’a pas)', () => {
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
    expect(JSON.stringify(reader.sections)).not.toContain('**Photo 1 Photo 2 Photo 3**')
    const poignet = reader.sections.find((s) => s.title === 'POIGNET')
    expect(poignet.steps[0].t).not.toMatch(/\*\*/)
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
  // rejetées d'une section abbr sur-étendue, cf. formRejectedAbbrLine/reference.js) : elles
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
