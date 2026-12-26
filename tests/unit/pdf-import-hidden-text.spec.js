import { describe, it, expect } from 'vitest'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { HIDDEN_TEXT_OPS, splitHiddenText } from '@/utils/pdf-import/hidden-text'
import { readPageText } from '@/utils/pdf-import/symbol-font'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'
import { pageToLines } from '@/utils/pdf-import/blocks'
import { TEXT_ONLY_MAX_IMAGE_SIZE } from '@/utils/pdf-import/hidden-text'

// Texte présent dans le PDF mais jamais peint, parce que hors du cadre de découpe en vigueur : un
// PDF placé dans une mise en page puis rogné garde sa légende d'origine. Les PDF d'essai sont écrits
// à la main (texte inventé) et passent par le vrai pdf.js, l'ordre des opérations est donc le vrai.

const ascii = (s) => new Uint8Array([...s].map((c) => c.charCodeAt(0)))

// PDF d'une page de 400 x 300 pt. `form` : objet incrusté facultatif { bbox, content }, nommé /X1.
function makePdf(content, { form } = {}) {
  const stream = (dict, body) => `<< ${dict} /Length ${body.length} >>\nstream\n${body}\nendstream`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >>${form ? ' /XObject << /X1 6 0 R >>' : ''} >> >>`,
    stream('', content),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ]
  if (form) objs.push(stream(`/Type /XObject /Subtype /Form /BBox [${form.bbox.join(' ')}] /Resources << /Font << /F1 5 0 R >> >>`, form.content))
  let out = '%PDF-1.4\n'
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  out += offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return ascii(out)
}

const text = (str, x, y) => `BT /F1 12 Tf 1 0 0 1 ${x} ${y} Tm (${str}) Tj ET\n`
// Contenu rogné au rectangle x y w h, comme un PDF placé.
const cropped = (rect, body) => `q ${rect} re W n\n${body}Q\n`

// Même chaîne que la lecture de l'app (readPageText puis pageToLines), sans worker.
async function read(content, opts) {
  const doc = await getDocument({ data: makePdf(content, opts), isEvalSupported: false, maxImageSize: TEXT_ONLY_MAX_IMAGE_SIZE }).promise
  const page = await doc.getPage(1)
  const { items, styles, hidden } = await readPageText(page, new Map())
  const pages = [pageToLines(items, styles, { pageWidth: page.view?.[2] || 595 })]
  await doc.loadingTask.destroy()
  return { texts: pages[0].map((l) => l.text), hidden, pages }
}

describe('texte hors du cadre de découpe', () => {
  it('écarte la légende rognée, garde la légende visible, et compte les éléments écartés', async () => {
    const { texts, hidden, pages } = await read(
      cropped('20 20 60 20', text('OK', 30, 26) + text('Vrangmaske', 200, 150) + text('Rettmaske', 200, 130)) +
      text('= purl stitch', 100, 26),
    )
    expect(texts).toEqual(['OK = purl stitch'])
    expect(hidden).toBe(2)
    expect(buildReaderFromPages(pages, { fileName: 'x.pdf', hiddenTextItems: hidden }).stats.hiddenTextItems).toBe(2)
  })

  it('écarte le texte rogné même quand un texte visible passe sur la même ligne', async () => {
    const { texts, hidden } = await read(
      cropped('20 20 60 20', text('Rett maske mot venstre', 200, 150)) + text('Main text over it', 230, 150),
    )
    expect(texts).toEqual(['Main text over it'])
    expect(hidden).toBe(1)
  })

  it('garde une légende bilingue entièrement visible', async () => {
    const { texts, hidden } = await read(
      text('Vrangmaske', 200, 150) + text('Purl stitch', 200, 130) + cropped('190 80 150 40', text('Rettmaske', 200, 100)),
    )
    expect(texts).toEqual(['Vrangmaske', 'Purl stitch', 'Rettmaske'])
    expect(hidden).toBe(0)
  })

  it('garde un texte dont une partie dépasse du cadre', async () => {
    const { texts, hidden } = await read(cropped('20 90 60 30', text('Rettmaske og vrangmaske', 30, 100)))
    expect(texts).toEqual(['Rettmaske og vrangmaske'])
    expect(hidden).toBe(0)
  })

  it('garde un texte tourné d\'un quart de tour dans un cadre étroit', async () => {
    const { texts, hidden } = await read(
      cropped('190 90 20 80', 'BT /F1 12 Tf 0 1 -1 0 205 100 Tm (repeat) Tj ET\n'),
    )
    expect(texts).toEqual(['repeat'])
    expect(hidden).toBe(0)
  })

  it('suit les lignes successives d\'un même bloc : seules celles hors du cadre partent', async () => {
    const { texts, hidden } = await read(
      cropped('20 95 200 20', 'BT /F1 12 Tf 30 TL 1 0 0 1 30 100 Tm (Visible) Tj T* (Skjult) Tj 0 -30 Td (Borte) Tj ET\n'),
    )
    expect(texts).toEqual(['Visible'])
    expect(hidden).toBe(2)
  })

  it('compose le cadre avec le changement de repère', async () => {
    const { texts, hidden } = await read(
      `q 1 0 0 1 100 100 cm 0 0 80 20 re W n\n${text('Inside', 5, 5)}${text('Utenfor', 5, 60)}Q\n${text('After', 105, 200)}`,
    )
    expect(texts).toEqual(['After', 'Inside'])
    expect(hidden).toBe(1)
  })

  it('applique la boîte d\'un objet incrusté', async () => {
    const { texts, hidden } = await read(`/X1 Do\n${text('Title', 30, 250)}`, {
      form: { bbox: [0, 0, 100, 50], content: text('Inside', 30, 20) + text('Utenfor', 30, 120) },
    })
    expect(texts).toEqual(['Title', 'Inside'])
    expect(hidden).toBe(1)
  })

  it('garde le texte transparent posé sur une page numérisée (mode de rendu 3)', async () => {
    const { texts, hidden } = await read('BT /F1 12 Tf 3 Tr 1 0 0 1 30 100 Tm (Row 1: knit) Tj ET\n')
    expect(texts).toEqual(['Row 1: knit'])
    expect(hidden).toBe(0)
  })
})

describe('chemin de lecture de l\'app et garde-fous', () => {
  it('readPageText écarte aussi le texte rogné et rend le compte', async () => {
    const content = cropped('20 20 60 20', text('Vrangmaske', 200, 150)) + text('= purl stitch', 100, 26)
    const doc = await getDocument({ data: makePdf(content), isEvalSupported: false }).promise
    const { items, hidden } = await readPageText(await doc.getPage(1), new Map())
    await doc.loadingTask.destroy()
    expect(items.map((i) => i.str).filter((s) => s.trim())).toEqual(['= purl stitch'])
    expect(hidden).toBe(1)
  })

  it('garde tous les items si la liste des opérations est illisible', async () => {
    const items = [{ str: 'Vrang', transform: [12, 0, 0, 12, 10, 10], width: 30, height: 12 }]
    const page = { view: [0, 0, 400, 300], getOperatorList: async () => { throw new Error('non') } }
    expect(await splitHiddenText(page, items)).toEqual({ items, hidden: 0 })
  })

  it('les codes d\'opérations sont ceux du pdf.js installé', () => {
    expect(Object.keys(HIDDEN_TEXT_OPS).length).toBeGreaterThan(15)
    for (const [name, code] of Object.entries(HIDDEN_TEXT_OPS)) expect([name, OPS[name]]).toEqual([name, code])
  })
})
