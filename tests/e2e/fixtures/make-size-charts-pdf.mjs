// Générateur de `size-charts.pdf` : `node tests/e2e/fixtures/make-size-charts-pdf.mjs`.
// Patron inventé, PDF écrit à la main (aucune dépendance). Page 2 : deux diagrammes par groupe de
// tailles, titre sur deux lignes à gauche du premier, assez proches pour ne former qu'UNE région
// dessinée (blanc de 20 pt, sous le regroupement de 24 pt). Pages 3 et 4, en paysage : un diagramme
// par taille, titre au-dessus, sous-titre « Size S – back panel ».
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const text = (x, y, size, str) => `BT /F1 ${size} Tf ${x} ${y} Td (${str.replace(/[()\\]/g, '\\$&').replace(/–/g, '\\226')}) Tj ET`
const grid = (x, y, cols, rows, step) => {
  const out = []
  for (let i = 0; i <= rows; i++) out.push(`${x} ${y + i * step} m ${x + cols * step} ${y + i * step} l S`)
  for (let j = 0; j <= cols; j++) out.push(`${x + j * step} ${y} m ${x + j * step} ${y + rows * step} l S`)
  // Numéros de maille sous la grille, de droite à gauche.
  for (let j = 0; j < cols; j++) out.push(text(x + j * step + 3, y - 8, 6, String(cols - j)))
  return out
}
// Trait qui rattache la légende de gauche à la grille : la région couvre le titre.
const legend = (y, what) => [`40 ${y} m 250 ${y} l S`, `40 ${y} m 40 ${y - 14} l S`, text(60, y - 12, 8, `= ${what}`)]

const pages = [
  { box: [595, 842], ops: [
    text(60, 780, 22, 'Harbour Test Pullover'),
    text(60, 740, 10, 'Sizes: S (M) L'),
    text(60, 700, 14, 'Back panel'),
    text(60, 680, 10, 'Row 1: Cast on 40 (44) 48 sts with 4 mm needles and knit to the end of the row.'),
    text(60, 664, 10, 'Row 2: Purl all stitches to the end of the row, then turn the work.'),
    text(60, 648, 10, 'Row 3: Knit all stitches. Repeat rows 2 and 3 until the work measures 40 cm.'),
  ] },
  { box: [595, 842], ops: [
    text(40, 770, 10, 'CABLE CHART FOR SIZES S'), text(40, 758, 10, 'AND M'),
    ...legend(740, 'knit on the right side'), ...grid(260, 500, 12, 18, 16),
    text(40, 455, 10, 'CABLE CHART FOR SIZE L'),
    ...legend(430, 'purl on the right side'), ...grid(260, 180, 14, 18, 16),
  ] },
  ...['back', 'front'].map((side) => ({ box: [842, 595], ops: [
    text(300, 560, 22, `Size S – ${side} panel`), ...grid(60, 160, 45, 24, 16),
    text(60, 110, 8, `= knit on the ${side} panel`), text(60, 96, 8, `= purl on the ${side} panel`), text(60, 82, 8, `= cast on for the ${side} panel`),
  ] })),
]

const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']
const kids = pages.map(({ box, ops }) => {
  const stream = ops.join('\n')
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${box.join(' ')}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`)
  return `${objects.length} 0 R`
})
objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`
let pdf = '%PDF-1.4\n'
const offsets = objects.map((body, i) => {
  const at = pdf.length
  pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
  return at
})
const xref = pdf.length
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
writeFileSync(fileURLToPath(new URL('./size-charts.pdf', import.meta.url)), pdf, 'latin1')
