// Étiquettes posées SUR un schéma (Salty Days Sweater : « RIGHT FRONT », « CO EDGE », « RIGHT SHOULDER »,
// « YOKE + BODY », « SLEEVES », numéros de parties). Le PDF les écrit comme du texte, éparpillées autour du
// dessin : sans ce filtre elles ouvrent des sections (« CO EDGE »), deviennent des étapes (« RIGHT FRONT »)
// ou des remarques. Le moteur de texte ne connaît pas le cadre de l'image (les images n'existent que dans le
// navigateur) : on reconnaît la GRAPPE d'étiquettes par sa forme. Une suite de lignes consécutives, toutes
// courtes (20 caractères, 3 mots, sans ponctuation de phrase), en capitales sans chiffre ou numéro seul, dont
// aucune n'est calée sur la marge du texte courant de la page, dont au moins 2 sont des mots en capitales,
// dont les débuts de ligne se répartissent en 4 colonnes d'au moins 10 pt, ET qui porte la marque d'un dessin :
// soit au moins 3 étiquettes en petit corps (moins de 0,7 fois le corps, comme dans un schéma réduit pour
// tenir), soit au moins 4 numéros seuls (parties numérotées d'un schéma). Un vrai titre (calé sur la marge,
// suivi de texte) n'en fait jamais partie : une étiquette qui porte le même mot que le titre (« RIGHT FRONT »)
// n'enlève que sa copie du dessin. Ne sont PAS des grappes (mesuré sur le banc) : les légendes de diagrammes
// de même corps que le texte (« MANCHE GAUCHE / TAILLES XS-L / UNIQUEMENT »), les tableaux de couleurs
// (« COULEUR / A1 / 7 »), les en-têtes de tableaux de tailles (« TO FIT CHEST / BRUST WEITE / UK / US »).
// Les lignes écartées sont comptées (`trace.figureLabelsDropped`, stats de l'import).

const LABEL_MAX_CHARS = 20
const LABEL_MAX_WORDS = 3
const CAPS_LABELS_MIN = 2
const COLUMNS_MIN = 4
const COLUMN_WIDTH = 10 // pt
const MARGIN_TOLERANCE = 1 // pt : une ligne dont le début est à 1 pt de la marge est du texte courant
const SMALL_RATIO = 0.7 // étiquette en petit corps : moins de 0,7 fois le corps
const SMALL_LABELS_MIN = 3
const NUMBER_LABELS_MIN = 4
const BODY_LINE_MIN_CHARS = 30
const BODY_LINES_MIN = 3

export const startX = (l) => {
  const p = (l.parts || []).find((q) => typeof q.x === 'number' && Number.isFinite(q.x))
  return p ? p.x : null
}

const mostFrequent = (counts) => [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]

// Texte courant de la page : marge (début de ligne le plus fréquent, au 1/2 pt) et corps (le plus fréquent, au
// 1/10 pt) des lignes longues. null si la page n'a pas au moins 3 lignes longues.
export function bodyMetrics(page) {
  const margins = new Map()
  const sizes = new Map()
  let total = 0
  for (const l of page) {
    const x = startX(l)
    if (x == null || l.text.trim().length < BODY_LINE_MIN_CHARS) continue
    const k = Math.round(x * 2) / 2
    margins.set(k, (margins.get(k) || 0) + 1)
    const sz = Math.round((l.size || 0) * 10) / 10
    sizes.set(sz, (sizes.get(sz) || 0) + 1)
    total += 1
  }
  if (total < BODY_LINES_MIN) return null
  return { margin: mostFrequent(margins), size: mostFrequent(sizes) }
}

// Une étiquette est courte, sans ponctuation de phrase, et soit des mots en capitales sans chiffre, soit un
// numéro seul. « A1 », « XS-L » ne sont pas des étiquettes : une cellule de tableau n'est pas une légende.
const isNumberLabel = (text) => /^\d[\d\s]*$/.test(text.trim())
const isCapsLabel = (text) => /^\p{Lu}[\p{Lu}\s+&]*$/u.test(text.trim()) && /\p{L}{3}/u.test(text)
const isLabelText = (text) => {
  const t = text.trim()
  return t.length > 0 && t.length <= LABEL_MAX_CHARS && t.split(/\s+/).length <= LABEL_MAX_WORDS &&
    (isNumberLabel(t) || isCapsLabel(t))
}

// Lignes de `page` qui sont des étiquettes de schéma (ensemble d'objets ligne).
export function findFigureLabels(page) {
  const out = new Set()
  const body = bodyMetrics(page || [])
  if (!body) return out
  const { margin } = body
  const member = (l) => {
    const x = startX(l)
    return x != null && Math.abs(x - margin) > MARGIN_TOLERANCE && isLabelText(l.text)
  }
  let run = []
  const flush = () => {
    const small = run.filter((l) => (l.size || 0) < SMALL_RATIO * body.size).length
    const numbers = run.filter((l) => isNumberLabel(l.text)).length
    if (run.filter((l) => isCapsLabel(l.text)).length >= CAPS_LABELS_MIN &&
      new Set(run.map((l) => Math.round(startX(l) / COLUMN_WIDTH))).size >= COLUMNS_MIN && // 4 colonnes, donc 4 lignes au moins
      (small >= SMALL_LABELS_MIN || numbers >= NUMBER_LABELS_MIN)) {
      for (const l of run) out.add(l)
    }
    run = []
  }
  for (const l of page) {
    if (member(l)) run.push(l)
    else flush()
  }
  flush()
  return out
}
