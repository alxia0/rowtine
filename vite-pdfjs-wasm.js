// Décodeurs d'images de pdf.js (JPEG 2000, JBIG2), chargés à la demande
// depuis `<base>pdfjs-wasm/` (`wasmUrl` dans src/utils/pdf.js). Servis depuis node_modules en
// développement, émis tels quels au build : aucune copie dans le dépôt, qui dériverait à la
// montée de version de pdfjs-dist. L'app est hors ligne, aucun CDN.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const WASM_DIR = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'wasm')

// Liste fermée, SANS aucun `.wasm` : F-Droid refuse les binaires précompilés, pdf.js est ouvert
// avec `useWasm: false` (src/utils/pdf.js) et prend les replis JavaScript.
// Ne sont pas pris non plus : quickjs-eval, et qcms (profils de couleur), que pdf.js
// désactive sans `useWorkerFetch`, que l'app ne demande pas. Un fichier disparu d'une nouvelle
// version fait échouer le build.
const FILES = [
  'openjpeg_nowasm_fallback.js',
  'jbig2_nowasm_fallback.js',
  'LICENSE_JBIG2',
  'LICENSE_OPENJPEG',
  'LICENSE_PDFJS_JBIG2',
  'LICENSE_PDFJS_OPENJPEG',
]

const contentType = (name) =>
  name.endsWith('.js') ? 'text/javascript' : 'text/plain'

export function pdfjsWasm() {
  return {
    name: 'rowtine-pdfjs-wasm',
    configureServer(server) {
      server.middlewares.use('/pdfjs-wasm', (req, res, next) => {
        const name = req.url.split('?')[0].slice(1)
        if (!FILES.includes(name)) return next()
        res.setHeader('Content-Type', contentType(name))
        res.end(readFileSync(join(WASM_DIR, name)))
      })
    },
    generateBundle() {
      for (const name of FILES) {
        this.emitFile({ type: 'asset', fileName: `pdfjs-wasm/${name}`, source: readFileSync(join(WASM_DIR, name)) })
      }
    },
  }
}
