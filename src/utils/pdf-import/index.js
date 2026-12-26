// Orchestrateur navigateur de l'import PDF local (voie par défaut) :
// extraction pdfjs → refus nets (reject.js : scanné, pas un patron, plusieurs patrons) →
// cœur pur (assemble) → images best-effort depuis le PDF de l'utilisatrice.
// Pages choisies : cf. page-subset.js.
import { extractPages, extractDocMetaTitle, renderPdfPageToDataUrl, extractImagesWithPos, extractVectorRegions, readFileAsDataUrl } from '@/utils/pdf'
import { buildReaderFromPages } from './assemble'
import { associateImages, placesZoneImage } from './associate'
import { reconcileFramedCharts } from './vector-regions'
import { coverCropBox } from './cover-crop'
import { normalizePageSelection, toSubsetPages, toRealPages } from './page-subset'
import { promoteGridSections, placeScopedCharts, missingChartWarnings, splitUnanchoredGrids, appendChartSection } from './promote-grids'
import { joinSplitChartTitles, chartHeadings } from './chart-headings'
import { attachRowCounts } from './row-counts'
import { detectRejection } from './reject'

const CHART_HINT_RE = /diagramme|chart|grille|legend|légende/i
// Auto-détection d'un compteur de répétition de diagramme : « répéter le diagramme/motif N fois »
// / « repeat the chart/diagram N times ». Best-effort — appelé sur le texte de la page du
// diagramme (déjà filtrée par CHART_HINT_RE), donc un « répéter … N fois » y réfère au diagramme.
const REP_CHART_RE = /(?:répéter|repeat)\b[^.]{0,60}?(?:diagramme|motif|chart|diagram|grille)[^.]{0,20}?(\d+)\s*(?:fois|times)\b|(?:diagramme|motif|chart|diagram|grille)[^.]{0,40}?(?:répéter|repeat)\b[^.]{0,30}?(\d+)\s*(?:fois|times)\b/i
export function detectChartReps(text) {
  const m = REP_CHART_RE.exec(String(text || ''))
  if (!m) return null
  const n = Number(m[1] || m[2])
  return Number.isFinite(n) && n > 0 ? n : null
}

function detectChartPage(pages) {
  for (let i = 1; i < pages.length; i++) {
    const text = pages[i].map((l) => l.text).join(' ')
    if (CHART_HINT_RE.test(text) && text.length < 600) return i + 1
  }
  return 0
}

function fallbackResult(file) {
  const base = (file?.name || 'Patron').replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim()
  const reader = { sizeLabels: ['Taille unique'], sizeSub: [], sizeSubLabel: '', easeHint: '', sections: [], reference: {} }
  const pattern = {
    name: base,
    type: 'knitting',
    category: '',
    categoryCustom: '',
    author: '',
    sizes: [],
    source: `PDF (local) : ${file?.name || ''} (texte non extrait)`,
    photos: [],
    pdf: '',
    gallery: [],
    sections: [],
    reader,
  }
  return {
    pattern,
    reader,
    warnings: [],
    confidence: { global: 0, level: 'low', bySection: {} },
    stats: null,
    scanned: false,
    notPattern: false,
    notPatternReason: null,
    rejected: null,
  }
}

// Résultat d'un refus : aucun patron. Les vues ne lisent que `rejected` ; `scanned`,
// `notPattern` et `notPatternReason` restent posés pour la compatibilité et la spec §4.1.
function rejectedResult(rejected) {
  return {
    pattern: null,
    reader: null,
    warnings: [],
    confidence: null,
    stats: null,
    blocking: null,
    scanned: rejected.reason === 'scanned',
    notPattern: rejected.reason === 'notPattern',
    notPatternReason: rejected.reason === 'notPattern' ? rejected.detail : null,
    rejected,
  }
}

export async function parsePdfLocally(file, { onProgress, pages: wanted } = {}) {
  // Import d'une partie du PDF (spec 2026-10-04) : numéros du PDF complet. Vide = tout le PDF :
  // aucun `pageNumbers` ne part alors vers l'extraction, qui lit toutes les pages. Le tableau
  // `symbolZones` (ci-dessous) part, lui, dans tous les cas.
  const pageNumbers = normalizePageSelection(wanted)
  const subset = pageNumbers.length ? { pageNumbers } : null
  onProgress?.({ phase: 'extract', page: 0, total: 0 })
  // Zones de police de symboles (diagrammes écrits en texte) : extractPages les relève et retire
  // leurs glyphes des lignes ; elles repartent plus bas comme régions à rasteriser. Numéros de page
  // RÉELS du PDF, comme les filtres de extractVectorRegions (la réduction 1..k se fait sur le résultat).
  const symbolZones = []
  const textStats = {}
  let pages
  try {
    pages = await extractPages(file, (page, total) => onProgress?.({ phase: 'extract', page, total }), { ...(subset || {}), symbolZones, textStats })
  } catch {
    // Repli : extraction impossible (worker indispo…) → patron au nom du
    // fichier, reader vide mais valide, confiance basse. Le PDF est quand même
    // retenu best-effort (lecture fichier indépendante de pdfjs) : c'est tout
    // l'intérêt du filet de sécurité. La galerie reste vide (pdfjs indispo).
    const fb = fallbackResult(file)
    try {
      fb.pattern.pdf = await readFileAsDataUrl(file)
    } catch {
      /* lecture impossible : on garde pdf vide */
    }
    return fb
  }

  // Même recollage que dans l'assemblage : les titres des sections se retrouvent dans ces lignes.
  pages = attachRowCounts(joinSplitChartTitles(pages))

  const rejected = detectRejection(pages)
  if (rejected) return rejectedResult(rejected)

  onProgress?.({ phase: 'parse' })
  // Fiche d'identité du PDF (best-effort, jamais bloquant) : sert à recoller un titre de
  // couverture écrit lettre par lettre (cf. spaced-title.js). Comme les autres appels
  // best-effort ci-dessous (images, régions vectorielles) : une erreur ne doit jamais
  // faire échouer tout l'import, seulement priver le titre de ce recollage.
  let docMetaTitle
  try {
    docMetaTitle = await extractDocMetaTitle(file)
  } catch {
    docMetaTitle = ''
  }
  // Zones de police de symboles en numéros 1..k (document réduit) : chacune devient une section de
  // diagramme, où son image sera rangée (Creamohne p5 à p7). Assemblage refait plus bas sans les
  // zones qui ne donnent aucune image (cf. `imagedZones`). Chaque assemblage reçoit des lignes
  // neuves : il pose `consumed` sur certaines (auteur, glossaire), un second assemblage ne doit
  // pas hériter de ces marques, et les pages lues servent encore aux images plus bas.
  const build = (zones) => buildReaderFromPages(pages.map((page) => page.map((l) => ({ ...l }))), {
    fileName: file?.name || '',
    docMetaTitle,
    symbolZones: zones,
    hiddenTextItems: textStats.hiddenTextItems || 0,
  })
  const subsetZones = toSubsetPages(symbolZones, pageNumbers)
  let { symbolZoneSections, chartSections, chapterStarts, chapterEnds, sectionStarts, ...out } = build(subsetZones)

  onProgress?.({ phase: 'images', page: 0, total: 0 })
  // Rétention du PDF (best-effort, comme les images de page).
  try {
    out.pattern.pdf = await readFileAsDataUrl(file)
  } catch {
    out.pattern.pdf = ''
  }

  // Images raster embarquées (positionnées) + régions vectorielles (toutes pages).
  let imagesWithPos
  let vecRegions
  try {
    const res = await extractImagesWithPos(file, (page, total) =>
      onProgress?.({ phase: 'images', page, total }), ...(subset ? [subset] : []))
    imagesWithPos = Array.isArray(res) ? res : []
  } catch { imagesWithPos = [] }
  try {
    // Boîtes raster en points PDF pour la dédup (x,y déjà en points ; w,h px CSS → points).
    const rasterBoxes = imagesWithPos.map((im) => ({
      page: im.page, kind: im.kind, image: im, x0: im.x, y0: im.y - im.h * 72 / 96, x1: im.x + im.w * 72 / 96, y1: im.y,
    }))
    // Titres des diagrammes par taille, en numéros de page réels : une région qui en couvre deux est
    // coupée entre les diagrammes.
    const headings = toRealPages(chartHeadings(pages, out.reader.sizeLabels, chartSections), pageNumbers)
    const res = await extractVectorRegions(file, (page, total) =>
      onProgress?.({ phase: 'images', page, total }), { rasterBoxes, extraRegions: symbolZones, ...(headings.length ? { headings } : {}), ...(subset || {}) })
    ;({ images: imagesWithPos, regions: vecRegions } = reconcileFramedCharts(imagesWithPos, Array.isArray(res) ? res : []))
  } catch { vecRegions = [] }

  // Texte et images doivent s'accorder (Knits-to-Wear p63 à p66) : mergeExtraRegions écarte une zone
  // couverte par un regroupement de tracés gardé, et un rendu peut échouer. Une zone sans image
  // `symbolFont` ne donne pas de section : l'assemblage est refait sans elle, sortie identique à
  // celle d'avant les sections de zone (titres et placement). Rare : sinon, un seul assemblage.
  // « Image » = image que la pré-passe de associateImages rangera vraiment (placesZoneImage,
  // même prédicat), en numéros 1..k comme les zones.
  const imagedPages = new Set(toSubsetPages(vecRegions, pageNumbers).filter(placesZoneImage).map((r) => r.page))
  const imagedZones = subsetZones.filter((z) => imagedPages.has(z.page))
  if (imagedZones.length !== subsetZones.length) {
    const pdf = out.pattern.pdf
    ;({ symbolZoneSections, chartSections, chapterStarts, chapterEnds, sectionStarts, ...out } = build(imagedZones))
    out.pattern.pdf = pdf
  }

  // Avertissements qui citent une page : numéro du PDF complet. Ceux des diagrammes, ajoutés plus bas,
  // passent par la même conversion, une seule fois chacun.
  const onRealPages = (list) => list.map((w) =>
    w?.params?.page ? { ...w, params: { ...w.params, page: pageNumbers[w.params.page - 1] || w.params.page } } : w)
  out.warnings = onRealPages(out.warnings)

  // Le cœur pur indexe les pages par position : on lui présente le document réduit 1..k.
  imagesWithPos = toSubsetPages(imagesWithPos, pageNumbers)
  vecRegions = toSubsetPages(vecRegions, pageNumbers)

  // Couverture = rendu de la page 1. Si elle porte aussi les instructions, on n'en garde que la
  // photo principale et le titre-descriptif collé à elle (cover-crop.js). Rendue après
  // l'extraction des images : le cadrage part de la photo principale.
  const page1Images = imagesWithPos.filter((im) => im && im.page === 1)
  let coverBox = null
  try {
    const crop = (pageWidth, pageHeight) =>
      (coverBox = coverCropBox({ lines: pages[0] || [], images: page1Images, pageWidth, pageHeight }))
    out.pattern.photos = [await renderPdfPageToDataUrl(file, pageNumbers[0] || 1, 800, { crop })]
  } catch {
    out.pattern.photos = []
    coverBox = null
  }

  onProgress?.({ phase: 'assemble' })
  // Diagrammes par taille d'abord : leur image va dans la section de leur titre, avec ses tailles.
  const charts = placeScopedCharts(out.reader, [...vecRegions, ...imagesWithPos], chartHeadings(pages, out.reader.sizeLabels, chartSections), {
    rtlPages: toSubsetPages((textStats.rtlPages || []).map((page) => ({ page })), pageNumbers).map((p) => p.page),
  })
  out.reader = charts.reader
  out.warnings = [...out.warnings, ...onRealPages(charts.warnings)]
  vecRegions = vecRegions.filter((r) => !charts.used.has(r))
  imagesWithPos = imagesWithPos.filter((im) => !charts.used.has(im))
  // Grilles dessinées (kind:'grid') : promues en diagrammes INTERACTIFS suivables rang-par-rang
  // (lot #2-B), chacune sa section — donc PAS ancrées comme simples images. Le reste (raster +
  // régions 'reference' : schémas de mesures, légendes) suit l'ancrage habituel (step.imgs/galerie).
  // Grilles vectorielles ET images raster classées grille (E) → diagrammes interactifs.
  // Une grille qu'aucune section active ne situe (avant le premier titre : photo à carreaux) n'est
  // pas promue : image ordinaire (cf. splitUnanchoredGrids).
  const vecSplit = splitUnanchoredGrids(out.reader, vecRegions.filter((r) => r && r.kind === 'grid'), pages, { symbolZoneSections })
  // Une grille qui encadrait une image et reste sans section rend la place à cette image, avec les
  // autres blocs de son cadre : sinon une image de schéma, ou rien (écartée par envelopesPhotos).
  const lost = new Set(vecSplit.unanchored.filter((r) => r.anchorY != null).map((r) => r.framedBy).filter(Boolean))
  const inPlace = (r) => !lost.has(r.framedBy)
  imagesWithPos = [...imagesWithPos, ...toSubsetPages([...lost], pageNumbers)]
  vecRegions = vecRegions.filter(inPlace)
  const imgSplit = splitUnanchoredGrids(out.reader, imagesWithPos.filter((im) => im && im.kind === 'grid'), pages, { symbolZoneSections })
  const vecGrids = vecSplit.anchored.filter(inPlace)
  const imageGrids = imgSplit.anchored
  // Rétrogradées : région vectorielle → 'reference' (image de schéma), raster → image simple.
  const demotedRegions = vecSplit.unanchored.filter(inPlace).map((r) => ({ ...r, kind: 'reference' }))
  const demotedImages = imgSplit.unanchored.map((im) => {
    const { kind: _kind, ...plain } = im
    return plain
  })
  const nonGridRegions = [...vecRegions.filter((r) => !(r && r.kind === 'grid')), ...demotedRegions]
  const imageNonGrids = [...imagesWithPos.filter((im) => !(im && im.kind === 'grid')), ...demotedImages]
  const gridRegions = [...vecGrids, ...imageGrids, ...charts.promote]
  // #5 : images (raster + régions 'reference') ancrées sous leur ligne d'instruction ; le reste → galerie.
  // Couverture rendue : les images de la page 1 y sont déjà visibles, elles restent en galerie.
  // Un PDF d'une seule page EST le patron (pas une couverture séparée) : ses images restent dans le fil.
  // Ordre de lecture (page croissante puis y décroissant, haut de page d'abord) : sous une même
  // étape, plusieurs images s'empilent dans l'ordre où on les voit dans le PDF, pas dans l'ordre
  // d'extraction (raster puis régions).
  const orderedImages = [...imageNonGrids, ...nonGridRegions].sort(
    (a, b) => (a.page || 1) - (b.page || 1) || (b.y ?? 0) - (a.y ?? 0),
  )
  // Couverture rognée : seules les images de son cadre y sont visibles, les autres suivent le fil.
  const { sections, gallery } = associateImages(out.reader.sections, orderedImages, pages, {
    coverShown: !coverBox && out.pattern.photos.length > 0 && pages.length > 1,
    coverBox,
    symbolZoneSections,
    chartSections,
    chapterStarts,
    chapterEnds,
    sectionStarts,
  })
  out.reader.sections = sections
  out.pattern.gallery = toRealPages(gallery, pageNumbers)
  out.reader = promoteGridSections(out.reader, gridRegions, pages, { symbolZoneSections, sectionStarts })
  out.warnings = [...out.warnings, ...onRealPages(missingChartWarnings(out.reader, chartSections, charts.shared))]

  // Option B : diagramme page-entière SEULEMENT en repli (aucune région vectorielle ni image-grille
  // détectée). Section dédiée « Diagramme » avec son étape {chart} (visible au Lecteur, écrite par
  // patternToMd) : un `reader.chart` global sans étape n'était ni affiché ni sauvegardé.
  if (vecRegions.length === 0 && imageGrids.length === 0 && charts.used.size === 0) {
    const chartPage = detectChartPage(pages)
    if (chartPage) {
      const realChartPage = pageNumbers[chartPage - 1] || chartPage
      try {
        const img = await renderPdfPageToDataUrl(file, realChartPage)
        const reps = detectChartReps((pages[chartPage - 1] || []).map((l) => l.text).join(' '))
        out.reader = appendChartSection(out.reader, img, { reps })
      } catch {
        // best-effort : pas de diagramme si le rendu échoue
      }
    }
  }

  return { ...out, scanned: false, notPattern: false, notPatternReason: null, rejected: null }
}
