// Comptes de mailles rangés dans une colonne à part, à droite des rangs (Go Handmade : « 3.) *1 ms, 2 ms
// aug* » à gauche, « (18) » 150 pt plus loin). La lecture en colonnes les détache de leur rang : seuls
// sur leur ligne, ou collés au début de la colonne voisine (« (18) 13. - 16.) 54 fm »). Chacun rejoint
// ici la ligne de même hauteur la plus proche à sa gauche. Sans cette ligne, il reste où il est.
const COUNT_RE = /^\(\d{1,3}\)$/
const ENDS_WITH_COUNT_RE = /\(\d{1,3}\)$/
const SAME_LINE = 1.5 // pt
const MIN_PAIRS = 3 // en dessous, une rencontre de hauteurs peut être un hasard

// « k1 » suivi du compte « (4) » a la forme d'un vecteur de tailles « 1 (4) ». Ce caractère invisible,
// posé entre les deux, empêche la lecture des tailles (sizes.js) de les réunir, y compris après le recollage
// des lignes. L'assemblage l'efface du patron produit.
const COUNT_MARK = '\u2060'
export const stripCountMarks = (v) => {
  if (typeof v === 'string') return v.replaceAll(COUNT_MARK, '')
  if (Array.isArray(v)) return v.map(stripCountMarks)
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripCountMarks(x)])) : v
}

// « (1) (2) (3) » de haut en bas : des repères de liste ou d'image, pas des comptes de mailles.
const isListMarkers = (lines) =>
  /(?:^|\))\(1\)\(2\)\(3\)/.test([...lines].sort((a, b) => b.y - a.y).map((l) => l.parts[0].text.trim()).join(''))

const firstX = (l) => l.parts?.[0]?.x

// `mark` : avec le séparateur ci-dessus (lecture du texte), sinon le texte nu (place des images).
export function attachRowCounts(pages, { mark = false } = {}) {
  return (pages || []).map((page) => {
    const pairs = new Map() // ligne du compte → ligne du rang
    const taken = new Set()
    for (const l of page) {
      const count = l.parts?.[0]?.text?.trim() ?? ''
      if (!COUNT_RE.test(count) || !l.text.trim().startsWith(count)) continue
      let row = null
      for (const o of page) {
        if (o === l || taken.has(o) || Math.abs(o.y - l.y) > SAME_LINE || !(firstX(o) < firstX(l))) continue
        if (ENDS_WITH_COUNT_RE.test(o.text.trim())) continue
        if (!row || firstX(o) > firstX(row)) row = o
      }
      if (row) { pairs.set(l, row); taken.add(row) }
    }
    if (pairs.size < MIN_PAIRS || isListMarkers(pairs.keys())) return page
    const counts = new Map([...pairs].map(([l, row]) => [row, l.parts[0]]))
    return page.flatMap((l) => {
      let out = l
      if (pairs.has(l)) {
        const text = l.text.trim().slice(l.parts[0].text.trim().length).trim()
        if (!text) return []
        const next = l.parts.findIndex((p, i) => i > 0 && p.text?.trim())
        out = { ...l, text, parts: l.parts.slice(Math.max(next, 1)) }
      }
      const count = counts.get(l)
      return [count ? { ...out, text: `${out.text.trimEnd()} ${mark ? COUNT_MARK : ''}${count.text.trim()}`, parts: [...out.parts, count] } : out]
    })
  })
}
