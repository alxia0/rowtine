// File d'attente de l'import multiple de PDF (lot 1.5.2, cf. src/utils/import-queue.js).
// Le moteur est injecté : ces tests n'ouvrent aucun PDF.
import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import {
  BATCH_REASON,
  BATCH_STATUS,
  MAX_BATCH_FILES,
  capBatch,
  patternFromResult,
  runImportQueue,
} from '@/utils/import-queue'
import { detectRejection } from '@/utils/pdf-import/reject'
import { beginImport, endImport, isImportRunning } from '@/backup/import-guard'

afterEach(() => endImport())

const file = (name) => new File(['%PDF'], name)
const files = (n) => Array.from({ length: n }, (_, i) => file(`p${i + 1}.pdf`))

const okResult = (name, overrides = {}) => ({
  pattern: { name, photos: [] },
  reader: { sizeLabels: ['S', 'M'], sections: [{ id: 'a' }], reference: {} },
  warnings: [],
  confidence: { global: 90 },
  blocking: { blocked: false, reasons: [] },
  rejected: null,
  ...overrides,
})

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('runImportQueue : un fichier à la fois, dans l’ordre', () => {
  it('jamais deux analyses simultanées, ordre du choix respecté, chaque patron enregistré', async () => {
    const list = files(4)
    let inFlight = 0
    let maxInFlight = 0
    const order = []
    const pending = []
    const analyze = vi.fn((f) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      order.push(f.name)
      const d = deferred()
      pending.push(d)
      return d.promise.finally(() => inFlight--)
    })
    let nextId = 100
    const save = vi.fn(async () => nextId++)
    const run = runImportQueue(list, { analyze, save })
    // Résout chaque analyse, une par une, en laissant la file avancer entre deux.
    for (let i = 0; i < list.length; i++) {
      await vi.waitFor(() => expect(pending.length).toBe(i + 1))
      // Pendant l'analyse du fichier i, aucune autre n'a été lancée.
      expect(analyze).toHaveBeenCalledTimes(i + 1)
      pending[i].resolve(okResult(`Patron ${i + 1}`))
    }
    const { items, dropped } = await run
    expect(maxInFlight).toBe(1)
    expect(order).toEqual(['p1.pdf', 'p2.pdf', 'p3.pdf', 'p4.pdf'])
    expect(dropped).toBe(0)
    expect(items.map((it) => it.status)).toEqual(Array(4).fill(BATCH_STATUS.IMPORTED))
    expect(items.map((it) => it.patternId)).toEqual([100, 101, 102, 103])
    expect(items.map((it) => it.patternName)).toEqual(['Patron 1', 'Patron 2', 'Patron 3', 'Patron 4'])
    expect(save).toHaveBeenCalledTimes(4)
  })

  it('le patron enregistré est celui de l’import unique (patternFromResult), avec avertissements et drapeau de qualité faible', async () => {
    const out = okResult('Pull', { warnings: ['w1', 'w2'], confidence: { global: 30 } })
    const save = vi.fn(async () => 7)
    const { items } = await runImportQueue([file('pull.pdf')], { analyze: async () => out, save })
    expect(save).toHaveBeenCalledWith(patternFromResult(out), ['w1', 'w2'], true)
    expect(patternFromResult(out).sizes).toEqual(['S', 'M'])
    expect(items[0]).toMatchObject({ status: BATCH_STATUS.IMPORTED, patternId: 7, warnCount: 2 })
  })
})

describe('runImportQueue : un fichier qui ne passe pas n’arrête pas la file', () => {
  it('refusé, recueil, en pause, échec du moteur, échec de l’enregistrement : sautés et notés, les autres importés', async () => {
    const list = ['ok1', 'scan', 'recueil', 'colonnes', 'plante', 'ecriture', 'ok2'].map((n) => file(`${n}.pdf`))
    const analyze = vi.fn(async (f) => {
      const n = f.name.replace('.pdf', '')
      // Refus réel du moteur : aucune page = PDF scanné (cf. reject.js).
      if (n === 'scan') return { ...okResult(null), pattern: null, reader: null, rejected: detectRejection([]) }
      if (n === 'recueil') return { ...okResult(null), pattern: null, reader: null, rejected: { reason: 'multiPattern', detail: null } }
      if (n === 'colonnes') return okResult('Colonnes', { blocking: { blocked: true, reasons: ['columns'] } })
      if (n === 'plante') throw new Error('moteur en panne')
      return okResult(n)
    })
    const save = vi.fn(async (p) => {
      if (p.name === 'ecriture') throw new Error('disque plein')
      return p.name === 'ok1' ? 1 : 2
    })
    // Sept fichiers : plus que le plafond d'un lot, donc deux lots (les mêmes analyze et save).
    const lot1 = list.slice(0, 5)
    const lot2 = list.slice(5)
    expect(lot1.length).toBeLessThanOrEqual(MAX_BATCH_FILES)
    const r1 = await runImportQueue(lot1, { analyze, save })
    const r2 = await runImportQueue(lot2, { analyze, save })
    expect(r1.dropped + r2.dropped).toBe(0)
    const items = [...r1.items, ...r2.items]
    expect(analyze).toHaveBeenCalledTimes(7)
    expect(items.map((it) => [it.fileName, it.status, it.reason ?? null])).toEqual([
      ['ok1.pdf', BATCH_STATUS.IMPORTED, null],
      ['scan.pdf', BATCH_STATUS.REJECTED, 'scanned'],
      ['recueil.pdf', BATCH_STATUS.REJECTED, 'multiPattern'],
      ['colonnes.pdf', BATCH_STATUS.PAUSED, 'columns'],
      ['plante.pdf', BATCH_STATUS.FAILED, null],
      ['ecriture.pdf', BATCH_STATUS.FAILED, null],
      ['ok2.pdf', BATCH_STATUS.IMPORTED, null],
    ])
    // Ni le refusé, ni le recueil, ni celui en pause ne sont enregistrés.
    expect(save.mock.calls.map(([p]) => p.name)).toEqual(['ok1', 'ecriture', 'ok2'])
  })

  it('une archive (.rowtine / .zip) dans le lot est notée « pas un PDF » sans passer par le moteur', async () => {
    const analyze = vi.fn(async (f) => okResult(f.name))
    const sniff = vi.fn(async (f) => (f.name.endsWith('.zip') ? 'zip' : 'pdf'))
    const { items } = await runImportQueue([file('kit.zip'), file('a.pdf')], { analyze, save: async () => 1, sniff })
    expect(items[0]).toMatchObject({ status: BATCH_STATUS.REJECTED, reason: BATCH_REASON.NOT_PDF })
    expect(items[1].status).toBe(BATCH_STATUS.IMPORTED)
    expect(analyze).toHaveBeenCalledTimes(1)
  })
})

describe('runImportQueue : plafond', () => {
  it(`au-delà de ${MAX_BATCH_FILES} fichiers, seuls les ${MAX_BATCH_FILES} premiers sont analysés, les autres notés`, async () => {
    // Décision de Julien du 30/11 : 5 fichiers au plus. Le reste du test suit la constante.
    expect(MAX_BATCH_FILES).toBe(5)
    const extra = 3
    const list = files(MAX_BATCH_FILES + extra)
    const analyze = vi.fn(async (f) => okResult(f.name))
    const { items, dropped } = await runImportQueue(list, { analyze, save: async () => 1 })
    expect(analyze).toHaveBeenCalledTimes(MAX_BATCH_FILES)
    expect(analyze.mock.calls.at(-1)[0].name).toBe(`p${MAX_BATCH_FILES}.pdf`)
    expect(dropped).toBe(extra)
    expect(items).toHaveLength(MAX_BATCH_FILES + extra)
    expect(items.slice(MAX_BATCH_FILES).map((it) => [it.fileName, it.status, it.reason])).toEqual(
      Array.from({ length: extra }, (_, i) => [`p${MAX_BATCH_FILES + i + 1}.pdf`, BATCH_STATUS.NOT_PROCESSED, BATCH_REASON.OVER_LIMIT]),
    )
    expect(capBatch(files(MAX_BATCH_FILES)).dropped).toHaveLength(0)
    expect(capBatch(files(MAX_BATCH_FILES + 1)).dropped).toHaveLength(1)
  })
})

describe('plafond : le guide intégré cite la même valeur que la constante', () => {
  // Le guide est du Markdown statique : il ne peut pas interpoler, ce test le garde aligné.
  const phrases = {
    fr: /\((\d+) au plus par import\)/,
    en: /\((\d+) at most per\s+import\)/,
    es: /por sí solo \((\d+)\s+como máximo por importación\)/,
    de: /höchstens (\d+) pro Import/,
  }
  for (const [lang, re] of Object.entries(phrases)) {
    it(`guide ${lang}`, () => {
      const md = fs.readFileSync(new URL(`../../src/content/guide/${lang}.md`, import.meta.url), 'utf8')
      const m = md.match(re)
      expect(m, `phrase du plafond introuvable dans ${lang}.md`).not.toBeNull()
      expect(Number(m[1])).toBe(MAX_BATCH_FILES)
    })
  }
})

describe('runImportQueue : garde import↔synchro', () => {
  const guard = { beginGuard: beginImport, endGuard: endImport }

  it('posée pendant TOUT le lot (entre deux fichiers aussi), levée à la fin', async () => {
    const seen = []
    const analyze = async (f) => {
      seen.push(['analyze', isImportRunning()])
      return okResult(f.name)
    }
    const save = async () => {
      seen.push(['save', isImportRunning()])
      return 1
    }
    const onStart = () => seen.push(['start', isImportRunning()])
    await runImportQueue(files(3), { analyze, save, onStart, ...guard })
    expect(seen).toHaveLength(9)
    expect(seen.every(([, held]) => held)).toBe(true)
    expect(isImportRunning()).toBe(false)
  })

  it('levée même si l’attente de synchro lève, et sur un échec de fichier', async () => {
    await expect(
      runImportQueue(files(2), { analyze: async () => okResult('x'), save: async () => 1, waitIdle: async () => { throw new Error('sync') }, ...guard }),
    ).rejects.toThrow('sync')
    expect(isImportRunning()).toBe(false)

    const { items } = await runImportQueue(files(1), { analyze: async () => { throw new Error('boom') }, save: async () => 1, ...guard })
    expect(items[0].status).toBe(BATCH_STATUS.FAILED)
    expect(isImportRunning()).toBe(false)
  })

  it('attend une synchro déjà en cours AVANT la première analyse', async () => {
    const d = deferred()
    const analyze = vi.fn(async (f) => okResult(f.name))
    const run = runImportQueue(files(1), { analyze, save: async () => 1, waitIdle: () => d.promise })
    await Promise.resolve()
    expect(analyze).not.toHaveBeenCalled()
    d.resolve()
    await run
    expect(analyze).toHaveBeenCalledTimes(1)
  })
})

describe('runImportQueue : arrêt', () => {
  it('arrêt pendant l’analyse du 2e fichier : son résultat tardif est ignoré, les suivants ne sont pas analysés', async () => {
    let cancelled = false
    const analyze = vi.fn(async (f) => {
      if (f.name === 'p2.pdf') cancelled = true // arrêt demandé pendant cette analyse
      return okResult(f.name)
    })
    const save = vi.fn(async () => 1)
    const { items } = await runImportQueue(files(4), { analyze, save, isCancelled: () => cancelled, beginGuard: beginImport, endGuard: endImport })
    expect(analyze).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenCalledTimes(1)
    expect(items.map((it) => [it.status, it.reason ?? null])).toEqual([
      [BATCH_STATUS.IMPORTED, null],
      [BATCH_STATUS.NOT_PROCESSED, BATCH_REASON.CANCELLED],
      [BATCH_STATUS.NOT_PROCESSED, BATCH_REASON.CANCELLED],
      [BATCH_STATUS.NOT_PROCESSED, BATCH_REASON.CANCELLED],
    ])
    expect(isImportRunning()).toBe(false)
  })
})

describe('runImportQueue : recueil signalé comme pause', () => {
  it('un résultat bloqué pour « multiPattern » est noté recueil refusé, comme un recueil refusé par le moteur', async () => {
    const out = okResult('R', { blocking: { blocked: true, reasons: ['columns', 'multiPattern'] } })
    const save = vi.fn(async () => 1)
    const { items } = await runImportQueue([file('r.pdf')], { analyze: async () => out, save })
    expect(items[0]).toMatchObject({ status: BATCH_STATUS.REJECTED, reason: 'multiPattern' })
    expect(save).not.toHaveBeenCalled()
  })
})
