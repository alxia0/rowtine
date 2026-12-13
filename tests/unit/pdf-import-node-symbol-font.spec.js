import { describe, it, expect, vi } from 'vitest'

// Moteur Node (banc) : extractPagesFromPath et extractPagesAndMetaFromPath lisent le texte par
// readPageText, donc le texte d'une police de symboles n'entre plus dans les lignes. pdfjs et le
// système de fichiers sont mockés ; readPageText et pageToLines sont les vrais.

const { docRef } = vi.hoisted(() => ({ docRef: { current: null } }))
vi.mock('node:fs', () => ({ readFileSync: () => Buffer.from('x') }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: () => ({ promise: Promise.resolve(docRef.current), destroy: async () => {} }),
}))

import { extractPagesFromPath, extractPagesAndMetaFromPath } from '@/utils/pdf-import/node.mjs'

const GLYPH = ''
const NAMES = { f1: 'FAAAAA+kunststricken', f2: 'Calibri-Bold' }
const STYLES = { f1: { fontFamily: 'sans-serif' }, f2: { fontFamily: 'sans-serif' } }
const item = (str, fontName, x, y) => ({
  str, fontName, dir: 'ltr', transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10, hasEOL: false,
})
const items = [
  item('Chart-E', 'f2', 50, 750),
  ...Array.from({ length: 4000 }, (_, i) => item(GLYPH, 'f1', 100 + (i % 80) * 5, 100 + Math.floor(i / 80) * 12)),
]
const page = {
  view: [0, 0, 595, 842],
  getTextContent: async () => ({ items, styles: STYLES }),
  getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
  commonObjs: { has: (n) => n in NAMES, get: (n) => ({ name: NAMES[n] }) },
}
const makeDoc = () => ({
  numPages: 1,
  getPage: async () => page,
  getMetadata: async () => ({ info: { Title: 'Titre' } }),
  loadingTask: { destroy: async () => {} },
})

describe('node.mjs : police de symboles', () => {
  it('extractPagesFromPath ne renvoie plus les glyphes des symboles et garde le titre', async () => {
    docRef.current = makeDoc()
    const pages = await extractPagesFromPath('x.pdf')
    const texts = pages[0].map((l) => l.text)
    expect(texts).toEqual(['Chart-E'])
  })

  it('extractPagesAndMetaFromPath de même, et garde le titre du document', async () => {
    docRef.current = makeDoc()
    const { pages, metaTitle } = await extractPagesAndMetaFromPath('x.pdf')
    expect(pages[0].map((l) => l.text)).toEqual(['Chart-E'])
    expect(metaTitle).toBe('Titre')
  })
})
