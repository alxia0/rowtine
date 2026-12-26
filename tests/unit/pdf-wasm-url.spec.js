// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'

// Sans `wasmUrl`, pdf.js ne peut décoder ni le JPEG 2000 ni le JBIG2 : la page sort blanche.
const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn() }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ GlobalWorkerOptions: {}, OPS: {}, getDocument }))
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '' }))

import { pdfPageCount } from '@/utils/pdf'

describe('openPdf', () => {
  it('donne à pdf.js l’adresse absolue de ses décodeurs d’images, même depuis une route profonde', async () => {
    window.history.pushState({}, '', '/pattern/12/read')
    getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 3 }), destroy: async () => {} })
    await pdfPageCount({ arrayBuffer: async () => new ArrayBuffer(8) })
    expect(getDocument.mock.calls[0][0].wasmUrl).toBe(`${window.location.origin}/pdfjs-wasm/`)
    // F-Droid refuse les binaires précompilés : pdf.js doit prendre ses décodeurs JavaScript.
    expect(getDocument.mock.calls[0][0].useWasm).toBe(false)
  })
})
