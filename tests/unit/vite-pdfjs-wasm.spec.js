// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { pdfjsWasm } from '../../vite-pdfjs-wasm.js'

describe('greffon pdfjsWasm', () => {
  it('émet les décodeurs d’images et leurs licences, sans qcms que pdf.js n’utilise pas ici', () => {
    const emis = []
    pdfjsWasm().generateBundle.call({ emitFile: (f) => emis.push(f.fileName) })
    expect(emis.sort()).toEqual([
      'LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_PDFJS_JBIG2', 'LICENSE_PDFJS_OPENJPEG',
      'jbig2.wasm', 'jbig2_nowasm_fallback.js', 'openjpeg.wasm', 'openjpeg_nowasm_fallback.js',
    ].map((n) => `pdfjs-wasm/${n}`).sort())
  })
})
