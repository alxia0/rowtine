import { describe, it, expect, vi } from 'vitest'
import {
  MIN_GLYPHS,
  MIN_SHARE,
  BOX_PAD,
  isSymbolFontName,
  isKnittingSymbolFontName,
  splitSymbolFont,
  stripSymbolFontItems,
  readPageText,
  FONT_WAIT_MS,
} from '@/utils/pdf-import/symbol-font'

const NAMES = { f1: 'FAAAAA+kunststricken', f2: 'Calibri-Bold', f3: 'SymbolMT' }
const nameOf = (f) => NAMES[f] || ''

function mk(str, fontName, x, y) {
  return { str, fontName, transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10 }
}

// n items d'un glyphe chacun, alignés sur une grille
function many(n, fontName, x0 = 100, y0 = 100) {
  return Array.from({ length: n }, (_, i) => mk('a', fontName, x0 + (i % 50) * 5, y0 + Math.floor(i / 50) * 12))
}

describe('constantes', () => {
  it('valeurs figées', () => {
    expect(MIN_GLYPHS).toBe(150)
    expect(MIN_SHARE).toBe(0.4)
    expect(BOX_PAD).toBe(3)
  })
})

describe('isSymbolFontName', () => {
  it('ignore le préfixe de sous-ensemble et la casse', () => {
    expect(isSymbolFontName('FAAAAA+kunststricken')).toBe(true)
    expect(isSymbolFontName('Calibri')).toBe(false)
    expect(isSymbolFontName('ABCDEF+StitchFiddle-Regular')).toBe(true)
  })
  it('reconnaît chaque motif de la liste', () => {
    for (const n of ['kunst', 'stricken', 'knit', 'stitch', 'lainesym', 'jknit', 'lindasym', 'symbol', 'wingding', 'dingbat', 'chart']) {
      expect(isSymbolFontName('XYZABC+Foo' + n + 'Bar')).toBe(true)
    }
  })
  it('refuse une valeur non texte', () => {
    expect(isSymbolFontName(undefined)).toBe(false)
    expect(isSymbolFontName('')).toBe(false)
  })
})

describe('splitSymbolFont', () => {
  it('retire la police de symboles et calcule la boîte', () => {
    const sym = many(3962, 'f1', 100, 200)
    const txt = many(471, 'f2', 20, 20)
    const items = [...txt, ...sym]
    const res = splitSymbolFont(items, nameOf)
    expect(res).not.toBeNull()
    expect(res.rest.some((i) => i.fontName === 'f1')).toBe(false)
    expect(res.rest.filter((i) => i.fontName === 'f2')).toHaveLength(471)
    const xs = sym.map((i) => i.transform[4])
    const ys = sym.map((i) => i.transform[5])
    expect(res.box.x0).toBe(Math.min(...xs) - 3)
    expect(res.box.y1).toBe(Math.max(...ys) + 10 + 3)
    expect(res.box.y0).toBe(Math.min(...ys) - 3)
    expect(res.box.x1).toBe(Math.max(...sym.map((i) => i.transform[4] + i.width)) + 3)
  })

  it('44 puces seules : null', () => {
    expect(splitSymbolFont(many(44, 'f3'), nameOf)).toBeNull()
  })

  it('149 glyphes sur 200 : null (sous MIN_GLYPHS)', () => {
    expect(splitSymbolFont([...many(149, 'f1'), ...many(51, 'f2')], nameOf)).toBeNull()
  })

  it('150 glyphes sur 300 : non nul (pile aux seuils)', () => {
    expect(splitSymbolFont([...many(150, 'f1'), ...many(150, 'f2')], nameOf)).not.toBeNull()
  })

  it('150 glyphes sur 500 (30 %) : null', () => {
    expect(splitSymbolFont([...many(150, 'f1'), ...many(350, 'f2')], nameOf)).toBeNull()
  })

  it('police non reconnue à 90 % : null', () => {
    expect(splitSymbolFont([...many(900, 'f2'), ...many(100, 'f1')], nameOf)).toBeNull()
  })

  it('plusieurs polices de symboles : toutes retirées, boîte englobante', () => {
    const a = many(100, 'f1', 100, 100)
    const b = many(100, 'f3', 400, 500)
    const t = many(100, 'f2', 20, 20)
    const res = splitSymbolFont([...a, ...b, ...t], nameOf)
    expect(res).not.toBeNull()
    expect(res.rest).toEqual(t)
    expect(res.box.x0).toBe(97)
    expect(res.box.y1).toBe(Math.max(...b.map((i) => i.transform[5])) + 10 + 3)
  })

  it('items vides ou blancs ignorés (compte et boîte)', () => {
    const sym = many(150, 'f1', 100, 100)
    const junk = [mk('', 'f1', 0, 0), mk('   ', 'f1', 9999, 9999)]
    const res = splitSymbolFont([...sym, ...junk, ...many(150, 'f2')], nameOf)
    expect(res).not.toBeNull()
    expect(res.box.x0).toBe(97)
    expect(res.box.y1).toBeLessThan(1000)
    // 149 vrais glyphes + blancs : sous le seuil, donc null
    expect(splitSymbolFont([...many(149, 'f1'), ...junk, ...many(100, 'f2')], nameOf)).toBeNull()
  })

  it('aucun item : null', () => {
    expect(splitSymbolFont([], nameOf)).toBeNull()
  })
})

describe('isKnittingSymbolFontName', () => {
  it('police de tricot oui, police générique de puces non', () => {
    for (const n of ['FAAAAA+kunststricken', 'StitchFiddle-Regular', 'Lainesymbols-Regular', 'Lindaknitting1', 'JKnit']) {
      expect(isKnittingSymbolFontName(n)).toBe(true)
    }
    for (const n of ['Charter-Roman', 'XCharter', 'BitstreamCharter', 'KunstlerScript', 'ABCDEF+Stitches', 'Knitwear-Regular']) {
      expect(isKnittingSymbolFontName(n)).toBe(false)
    }
    for (const n of ['SymbolMT', 'Wingdings-Regular', 'ZapfDingbatsITC', 'SegoeUISymbol', 'OpenSymbol', 'Calibri', '']) {
      expect(isKnittingSymbolFontName(n)).toBe(false)
    }
  })
})

describe('stripSymbolFontItems', () => {
  it('ne retire jamais le texte d\'une police ordinaire au nom trompeur (Charter, Kunstler)', () => {
    const names = { f1: 'XCharter-Roman', f2: 'KunstlerScript', f3: 'FAAAAA+kunststricken' }
    const items = [mk('a', 'f1', 5, 5), mk('b', 'f2', 5, 20), mk('c', 'f3', 5, 35)]
    expect(stripSymbolFontItems(items, (f) => names[f] || '')).toEqual([items[0], items[1]])
  })
  it('retire une suite de glyphes séparés par des blancs (Knits-to-Wear : « C I C Q F »)', () => {
    const run = mk('C I C Q F', 'f1', 5, 5)
    const word = mk('knit through back loop', 'f1', 5, 20)
    expect(stripSymbolFontItems([run, word], nameOf)).toEqual([word])
  })
  it('ne retire que des items qui ressemblent à des glyphes (3 caractères au plus, pas de mot)', () => {
    const word = mk('knit (k)', 'f1', 20, 5)
    const glyph = mk('.r', 'f1', 5, 5)
    const letters = mk('abc', 'f1', 5, 20)
    expect(stripSymbolFontItems([glyph, word, letters], nameOf)).toEqual([word, letters])
  })
  it('garde les puces d\'une police générique (Wingdings, Hobbii)', () => {
    const bullet = mk('\u2212', 'f3', 5, 5)
    const items = [bullet, mk('Crochet hook', 'f2', 20, 5)]
    expect(stripSymbolFontItems(items, (f) => ({ f3: 'Wingdings-Regular', f2: 'Calibri' })[f] || '')).toBe(items)
  })
  it('retire les items des polices de nom connu, garde le reste dans l\'ordre', () => {
    const g = mk('a', 'f1', 5, 5)
    const t1 = mk('knit (k)', 'f2', 20, 5)
    const t2 = mk('purl (k)', 'f2', 20, 20)
    expect(stripSymbolFontItems([g, t1, g, t2], nameOf)).toEqual([t1, t2])
  })
  it('sans police connue : renvoie le même tableau', () => {
    const items = [mk('a', 'f2', 5, 5)]
    expect(stripSymbolFontItems(items, nameOf)).toBe(items)
  })
})

describe('splitSymbolFont : étiquettes numériques du diagramme', () => {
  // Glyphes : x 100 à 350, y 200 à 246, donc boîte avec marge x 97 à 353, y 197 à 249.
  // Fenêtre des étiquettes : x de 91 (97 - 2 * BOX_PAD) à 356 (353 + BOX_PAD), y de 197 à 249.
  const glyphs = () => many(200, 'f1', 100, 200)

  it('un numéro collé à gauche de la boîte est retiré, et la boîte s\'étend jusqu\'à lui', () => {
    const num = mk('12', 'f2', 92, 210)
    const res = splitSymbolFont([...glyphs(), num], nameOf)
    expect(res.rest).not.toContain(num)
    expect(res.box.x0).toBe(92)
  })

  it('« 11 10 » dans la boîte est retiré', () => {
    const num = mk('11 10', 'f2', 200, 220)
    const res = splitSymbolFont([...glyphs(), num], nameOf)
    expect(res.rest).not.toContain(num)
  })

  it('un numéro de page sous la boîte, dans la fenêtre en x, est gardé', () => {
    const pageNo = mk('5', 'f2', 200, 150)
    const res = splitSymbolFont([...glyphs(), pageNo], nameOf)
    expect(res.rest).toContain(pageNo)
    expect(res.box.y0).toBe(197)
  })

  it('un nombre loin à gauche, à la hauteur de la boîte, est gardé', () => {
    const far = mk('42', 'f2', 40, 210)
    const res = splitSymbolFont([...glyphs(), far], nameOf)
    expect(res.rest).toContain(far)
    expect(res.box.x0).toBe(97)
  })

  it('un mot, « Chart-E » et du texte mêlé de chiffres dans la boîte sont gardés', () => {
    const word = mk('Row', 'f2', 200, 220)
    const title = mk('Chart-E', 'f2', 150, 230)
    const mixed = mk('Rang 12', 'f2', 120, 205)
    const abbr = mk('k2tog', 'f2', 300, 240)
    const res = splitSymbolFont([...glyphs(), word, title, mixed, abbr], nameOf)
    expect(res.rest).toEqual([word, title, mixed, abbr])
  })

  it('une colonne de numéros tournée d\'un quart de tour s\'étend vers le haut, pas vers la droite', () => {
    // Texte tourné de 90 degrés (Knits-to-Wear p60) : `width` court le long de l'axe y.
    const col = { str: '55 54 53', fontName: 'f2', transform: [0, 10, -10, 0, 200, 210], width: 300, height: 10 }
    const res = splitSymbolFont([...glyphs(), col], nameOf)
    expect(res.rest).not.toContain(col)
    expect(res.box.x1).toBe(353)
    expect(res.box.x0).toBe(97)
    expect(res.box.y1).toBe(510)
  })

  it('un blanc dans la boîte reste tel quel (pas une étiquette)', () => {
    const blank = mk('  ', 'f2', 200, 220)
    const res = splitSymbolFont([...glyphs(), blank], nameOf)
    expect(res.rest).toContain(blank)
  })

  it('une page qui ne déclenche pas garde ses chiffres (aucun retrait)', () => {
    expect(splitSymbolFont([...many(149, 'f1', 100, 200), mk('12', 'f2', 92, 210)], nameOf)).toBeNull()
  })
})

// Composition du texte : une grille écrite en ponctuation (« ! ! " " & ») dans une police au nom
// neutre (nom perdu à l'export, ou police jamais résolue). Un cas réel, p48 à p61, a ces mêmes glyphes,
// dans une police StitchFiddle. Texte inventé.
describe('splitSymbolFont : grille reconnue à la composition du texte', () => {
  const neutral = (f) => ({ g: 'ABCDEF+CustomFont1', t: 'Calibri' })[f] || ''
  const row = '! ! ! ! ! " " " " " " " " " & & & &' // 18 glyphes
  const grid = (n = 12) => Array.from({ length: n }, (_, i) => mk(row, 'g', 100, 200 + i * 12))
  const prose = [
    mk('Work the chart from right to left!', 't', 20, 60),
    mk('Remember: mark every repeat (12 sts)!', 't', 20, 45),
  ]

  it('une page de lignes de glyphes donne une zone, la prose reste', () => {
    const res = splitSymbolFont([...prose, ...grid()], neutral)
    expect(res).not.toBeNull()
    expect(res.rest).toEqual(prose)
    expect(res.box).toEqual({ x0: 97, y0: 197, x1: 100 + row.length * 5 + 3, y1: 200 + 11 * 12 + 10 + 3 })
  })

  it('même grille, un item par case, et nom de police inconnu (police jamais résolue)', () => {
    const cells = Array.from({ length: 200 }, (_, i) => mk(i % 5 < 2 ? '!' : '&', 'g', 100 + (i % 20) * 8, 200 + Math.floor(i / 20) * 8))
    const res = splitSymbolFont([...prose, ...cells], () => '')
    expect(res?.rest).toEqual(prose)
  })

  it('un titre écrit dans la police de la grille reste, le glyphe posé devant part', () => {
    const own = mk('CABLE & LACE CHART FOR SIZE 1', 'g', 100, 400)
    const title = mk('1/1 RC LEAF CHART FOR SIZE 1', 't', 40, 380)
    const res = splitSymbolFont([mk('$', 'g', 30, 380), title, own, ...grid()], neutral)
    expect(res?.rest).toEqual([title, own])
  })

  it('un signe isolé de la police de texte reste (« = » d\'une légende)', () => {
    const eq = mk('=', 't', 40, 380)
    const res = splitSymbolFont([eq, mk('no stitch', 't', 50, 380), ...grid()], neutral)
    expect(res?.rest).toContain(eq)
  })

  it('une vraie page de texte avec quelques « ! » reste entière', () => {
    const page = Array.from({ length: 20 }, (_, i) => mk('Knit to the end of the row, turn! Well done!', 't', 20, 700 - i * 14))
    expect(splitSymbolFont([...page, mk('!', 't', 20, 40), mk('! ! !', 't', 20, 30)], neutral)).toBeNull()
  })

  it('points de conduite, filets et séparateurs ne sont pas une grille', () => {
    const lines = ['. . . . . . . . . . . . . . . .', '- - - - - - - - - - - - - - - -', '* * * * * * * * * * * * * * * *', '_ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _']
    expect(splitSymbolFont(Array.from({ length: 40 }, (_, i) => mk(lines[i % 4], 'g', 20, 700 - i * 14)), neutral)).toBeNull()
  })

  it('un filet fait d\'un seul signe répété n\'est pas une grille', () => {
    expect(splitSymbolFont(Array.from({ length: 20 }, (_, i) => mk('= = = = = = = = = = = =', 'g', 20, 700 - i * 14)), neutral)).toBeNull()
  })

  it('sous les seuils : rien n\'est retiré', () => {
    // 8 lignes de 18 glyphes = 144, sous MIN_GLYPHS.
    expect(splitSymbolFont([...prose, ...grid(8)], neutral)).toBeNull()
    // 216 glyphes noyés dans une page de texte, sous MIN_SHARE.
    const page = Array.from({ length: 20 }, (_, i) => mk('Knit to the end of the row and turn', 't', 20, 700 - i * 14))
    expect(splitSymbolFont([...page, ...grid()], neutral)).toBeNull()
  })
})

// Fausse page : getTextContent, getOperatorList, commonObjs
// Les polices n'apparaissent dans commonObjs qu'après un getOperatorList réussi.
function fakePage(items, { realNames = { f1: 'FAAAAA+kunststricken' }, opError = false, late = false } = {}) {
  let loaded = false
  let resolved = !late
  const waiting = []
  const page = {
    // déclenche la résolution tardive des polices (forme à rappel de pdf.js)
    resolveFonts() {
      resolved = true
      for (const [n, cb] of waiting.splice(0)) cb({ name: realNames[n] })
    },
    getTextContent: vi.fn(async () => ({ items, styles: { f1: {} } })),
    getOperatorList: vi.fn(async () => {
      if (opError) throw new Error('boum')
      loaded = true
      return {}
    }),
    commonObjs: {
      has: vi.fn((n) => loaded && resolved && n in realNames),
      get: vi.fn((n, cb) => {
        if (typeof cb === 'function') {
          if (resolved) cb({ name: realNames[n] })
          else waiting.push([n, cb])
          return undefined
        }
        if (!resolved) throw new Error('police pas encore résolue')
        return { name: realNames[n] }
      }),
    },
  }
  return page
}

describe('readPageText', () => {
  const pageItems = () => [...many(200, 'f1'), mk('Rang 1', 'f2', 10, 10)]

  it('page type Creamohne : zone non nulle et items sans la police de symboles', async () => {
    const page = fakePage(pageItems())
    const r = await readPageText(page, new Map())
    expect(r.zone).not.toBeNull()
    expect(r.items.some((i) => i.fontName === 'f1')).toBe(false)
    expect(r.items).toHaveLength(1)
    expect(r.styles).toEqual({ f1: {} })
  })

  // La liste des opérations sert aussi à écarter le texte jamais peint : elle est lue à chaque page
  // (pdf.js la garde en mémoire d'un appel à l'autre), mais les polices déjà vues ne le redemandent pas.
  it('deux pages avec le même cache : la seconde ne relit pas les polices déjà connues', async () => {
    const cache = new Map()
    const p1 = fakePage(pageItems())
    const p2 = fakePage(pageItems())
    await readPageText(p1, cache)
    await readPageText(p2, cache)
    expect(p2.getOperatorList).toHaveBeenCalledTimes(1)
    expect(p2.commonObjs.has).not.toHaveBeenCalled()
    expect(p2.commonObjs.get).not.toHaveBeenCalled()
  })

  it('un échec de résolution est mémorisé : pas de nouvelle attente', async () => {
    const cache = new Map()
    const p1 = fakePage(pageItems(), { realNames: {} })
    const p2 = fakePage(pageItems(), { realNames: {} })
    await readPageText(p1, cache)
    await readPageText(p2, cache)
    expect(p2.commonObjs.get).not.toHaveBeenCalled()
    expect(cache.get('f1')).toBe('')
  })

  it('sous le seuil de zone : aucune zone, mais les items de la police connue sortent du texte (Creamohne p4)', async () => {
    const legend = mk('knit (k)', 'f2', 10, 10)
    const items = [...many(28, 'f1'), legend, ...many(1972, 'f2', 20, 400)]
    const r = await readPageText(fakePage(items), new Map())
    expect(r.zone).toBeNull()
    expect(r.items.some((i) => i.fontName === 'f1')).toBe(false)
    expect(r.items).toContain(legend)
    expect(r.items).toHaveLength(1973)
  })

  it('aucune police de nom connu : zone nulle, items identiques', async () => {
    const items = [...many(149, 'f2'), mk('Rang 1', 'f2', 10, 10)]
    const r = await readPageText(fakePage(items), new Map())
    expect(r.zone).toBeNull()
    expect(r.items).toBe(items)
  })

  it('grille reconnue à la composition : zone, et les autres glyphes de police de tricot sortent aussi', async () => {
    const words = mk('Rang 1', 'f2', 10, 10)
    const items = [...Array.from({ length: 12 }, (_, i) => mk('! ! ! ! ! " " " " " " " " " & & & &', 'f9', 100, 200 + i * 12)), mk('a', 'f1', 5, 10), words]
    const r = await readPageText(fakePage(items, { realNames: { f1: 'FAAAAA+kunststricken', f2: 'Calibri', f9: 'CustomFont1' } }), new Map())
    expect(r.zone).not.toBeNull()
    expect(r.items).toEqual([words])
  })

  it('getOperatorList qui rejette : pas d\'exception, zone nulle, items identiques', async () => {
    const items = pageItems()
    const r = await readPageText(fakePage(items, { opError: true }), new Map())
    expect(r.zone).toBeNull()
    expect(r.items).toBe(items)
  })

  it('commonObjs.has faux : zone nulle', async () => {
    const items = pageItems()
    const r = await readPageText(fakePage(items, { realNames: {} }), new Map())
    expect(r.zone).toBeNull()
    expect(r.items).toBe(items)
  })

  describe('police encore en chargement après getOperatorList', () => {
    it('attend la résolution : zone détectée, vrai nom en cache, aucun minuteur pendant', async () => {
      vi.useFakeTimers()
      try {
        const cache = new Map()
        const page = fakePage(pageItems(), { late: true })
        const promise = readPageText(page, cache)
        await vi.advanceTimersByTimeAsync(10)
        page.resolveFonts()
        const r = await promise
        expect(r.zone).not.toBeNull()
        expect(cache.get('f1')).toBe('FAAAAA+kunststricken')
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('trois polices jamais résolues : l\'attente reste bornée par FONT_WAIT_MS (résolution en parallèle)', async () => {
      vi.useFakeTimers()
      try {
        const items = [mk('a', 'f1', 5, 5), mk('b', 'f2', 5, 20), mk('c', 'f3', 5, 35)]
        const page = fakePage(items, { late: true, realNames: { f1: 'x', f2: 'y', f3: 'z' } })
        let done = false
        const promise = readPageText(page, new Map()).then((r) => { done = true; return r })
        await vi.advanceTimersByTimeAsync(FONT_WAIT_MS)
        await promise
        expect(done).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    })

    it('jamais résolue : après FONT_WAIT_MS, zone nulle, cache vide, aucun minuteur pendant', async () => {
      vi.useFakeTimers()
      try {
        const cache = new Map()
        const items = pageItems()
        const promise = readPageText(fakePage(items, { late: true }), cache)
        await vi.advanceTimersByTimeAsync(FONT_WAIT_MS)
        const r = await promise
        expect(r.zone).toBeNull()
        expect(r.items).toBe(items)
        expect(cache.get('f1')).toBe('')
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
