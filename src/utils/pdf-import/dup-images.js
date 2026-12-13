// Image de diagramme en double (bug 9, Croissant Sweater, règle 4 de la spec 09/12/2026).
// Cas réel : la copie agrandie de « CHART A SIZES XS-L PART 2 » (page 15, sans texte, 777x204)
// est rangée sous la même étape que l'original (page 14, 985x259). Une seule doit rester.
// Ce que la règle ne doit PAS attraper : une image sans empreinte (banc Node, région
// vectorielle), deux images d'empreintes éloignées (deux diagrammes de même format), deux
// images de sections différentes.

export const DUP_RATIO_TOL = 0.03 // écart relatif maximal des rapports largeur/hauteur
export const DUP_HASH_BITS = 6 // écart maximal de l'empreinte, en bits sur 64
export const DUP_AREA_MIN_DIFF = 0.05 // une copie AGRANDIE n'a pas la même taille (mesure G6 :
// des photos d'étapes voisines, de même taille, ont des empreintes à 0-6 bits : Zig-Zag, Hurricane)

export const HASH_MIN_CONTRAST = 8 // écart minimal (sur 255) entre la case la plus claire et la plus sombre

const GRID = 8

// Empreinte moyenne 8x8 (niveaux de gris) d'un RGBA plat : chaîne de 64 caractères 0/1, ou ''
// si l'image est inexploitable. Pur : pas de canvas. Le transparent est posé sur du blanc.
export function averageHash(data, width, height) {
  if (!data || !(width >= GRID) || !(height >= GRID)) return ''
  const sums = new Array(GRID * GRID).fill(0)
  const counts = new Array(GRID * GRID).fill(0)
  // Échantillonnage (au plus ~128 points par axe) : le coût reste négligeable devant le
  // décodage, la moyenne de chaque case d'une empreinte 8x8 n'en a pas besoin de plus.
  const step = Math.max(1, Math.floor(Math.min(width, height) / 128))
  for (let y = 0; y < height; y += step) {
    const gy = Math.min(GRID - 1, Math.floor((y * GRID) / height))
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4
      const a = data[i + 3] / 255
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      const k = gy * GRID + Math.min(GRID - 1, Math.floor((x * GRID) / width))
      sums[k] += lum * a + 255 * (1 - a)
      counts[k]++
    }
  }
  const cells = sums.map((s, k) => (counts[k] ? s / counts[k] : 255))
  // Image uniforme (un aplat blanc 100x30 et un aplat noir 200x60) : toutes les cases sont égales,
  // l'empreinte serait 64 zéros pour n'importe quel aplat et deux aplats se prendraient pour des
  // doublons. Sans contraste, pas d'empreinte : l'image n'est jamais écartée.
  if (Math.max(...cells) - Math.min(...cells) < HASH_MIN_CONTRAST) return ''
  const mean = cells.reduce((a, b) => a + b, 0) / cells.length
  return cells.map((v) => (v > mean ? '1' : '0')).join('')
}

export function hashDistance(a, b) {
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++
  return d
}

function isDuplicate(a, b) {
  if (!a.hash || !b.hash || a.hash.length !== b.hash.length) return false
  if (!(a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0)) return false
  const aa = a.w * a.h
  const ab = b.w * b.h
  if (Math.abs(aa - ab) / Math.max(aa, ab) <= DUP_AREA_MIN_DIFF) return false
  const ra = a.w / a.h
  const rb = b.w / b.h
  if (Math.abs(ra - rb) / Math.max(ra, rb) > DUP_RATIO_TOL) return false
  return hashDistance(a.hash, b.hash) <= DUP_HASH_BITS
}

// `entries` : [{ key, section, hash?, w, h }] (images déjà rangées). Renvoie l'ensemble des
// `key` à écarter : dans une même section, la plus petite en pixels de chaque paire en double
// (jamais à égalité de surface : deux images de même taille sont distinctes). Une image sans empreinte n'est jamais écartée.
export function findDuplicateKeys(entries) {
  const dropped = new Set()
  const list = Array.isArray(entries) ? entries : []
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]
      const b = list[j]
      if (dropped.has(a.key) || dropped.has(b.key)) continue
      if (a.section !== b.section || !isDuplicate(a, b)) continue
      dropped.add(a.w * a.h > b.w * b.h ? b.key : a.key)
    }
  }
  return dropped
}
