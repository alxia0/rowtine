<script setup>
import { ref, reactive, computed, onMounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import AppHeader from '@/components/AppHeader.vue'
import FieldHelp from '@/components/FieldHelp.vue'
import { useProjectsStore, emptyProject, needlesPatch } from '@/stores/projects'
import { useYarnsStore } from '@/stores/yarns'
import { usePatternsStore } from '@/stores/patterns'
import { useSettingsStore } from '@/stores/settings'
import { useSnackbarStore } from '@/stores/snackbar'
import { useActiveSessionStore } from '@/stores/activeSession'
import { closeChronoSession } from '@/utils/close-chrono-session'
import { useProjectConsumption } from '@/composables/useProjectConsumption'
import { useToolParking } from '@/composables/useToolParking'
import ToolParkingDialog from '@/components/ToolParkingDialog.vue'
import { STATUS_ORDER, TECHNIQUES } from '@/constants/status'
import { fillProjectFromPattern } from '@/utils/project-fill'
import { shouldDeriveDone } from '@/utils/project-finished-at'
import { consumedOf, maxConsumptionFor, adjustProjectConsumption, reservationsOf, availableForProject, reservedByOthers, setProjectReservation, roundSkeins } from '@/utils/yarn-usage'
import { matchesBrand, NO_BRAND, yarnPickLabel } from '@/utils/yarn-filter'
import { filtrerSaisieDecimale, parseDecimal } from '@/utils/decimal'
import { formatSkeins } from '@/utils/units'
import AppIcon from '@/components/AppIcon.vue'
import AppCheckbox from '@/components/AppCheckbox.vue'
import AppToggle from '@/components/AppToggle.vue'
import YarnConsumptionDialog from '@/components/YarnConsumptionDialog.vue'
import PatternPriceFields from '@/components/PatternPriceFields.vue'
import { priceOwnerId } from '@/utils/pattern-price'
import { hasPrice } from '@/utils/price-currency'
import { patternToReader, withStepIds, hasSockProgress, resetSockProgress } from '@/utils/reader'
import { sockPairSections } from '@/utils/section-copies'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { MIN_YEAR } from '@/utils/stats-grid'

const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const projectsStore = useProjectsStore()
const yarnsStore = useYarnsStore()
const patternsStore = usePatternsStore()
const settings = useSettingsStore()
const snackbar = useSnackbarStore()
const activeSession = useActiveSessionStore()
const projectConsumption = useProjectConsumption()
const toolParking = useToolParking()

const isEdit = computed(() => !!route.params.id)
const pid = computed(() => (isEdit.value ? Number(route.params.id) : null))
const form = reactive(emptyProject())
// Même plage d'années que celle retenue par les statistiques (isPlausibleDay, stats-grid.js).
const dateMin = `${MIN_YEAR}-01-01`
const dateMax = `${new Date().getFullYear() + 1}-12-31`
const nameInput = ref(null) // pour focus auto si erreur de validation
const nameError = ref('') // message d'erreur inline sous le champ Nom
// Plus de champ visible ici (11/09) : sizesText n'est plus alimenté QUE par le patron lié
// (hydratation + applyPatternPatch ci-dessous). Il reste nécessaire pour peupler le menu
// « Taille tricotée » (sizeOptions) et pour form.sizes à l'enregistrement.
const sizesText = ref('')
const selectedYarnIds = ref([]) // laines liées (source unique : yarn.reservations[pid])
const yarnQty = reactive({}) // yarnId -> nb de pelotes utilisées par ce projet
// yarnId -> texte tapé dans le champ, miroir d'affichage. `yarnQty` change à CHAQUE
// caractère décimal valide (« 2 » → 2, « 2,5 » → 2.5) : si `:value` lisait `yarnQty`
// directement, Vue repeindrait le champ dès que la valeur numérique change de forme
// (« 2,5 » → « 2.5 »), cassant la virgule sous le doigt. Ce buffer reste calé sur ce que
// l'utilisatrice vient de taper ; seule une saisie BORNÉE (au-dessus du disponible) l'écrase.
const yarnQtyText = reactive({})

// Bloc « Pelotes tricotées » (projet déjà terminé/abandonné) : corrige APRÈS COUP combien de
// pelotes ont été consommées. Mêmes tampons que les quantités ci-dessus, pour la même raison
// (la virgule doit survivre sous le doigt). `consumedIds` est figé au chargement : une ligne
// ne doit pas apparaître ou disparaître au fil de la frappe ni des écritures.
const consumedIds = ref([]) // laines portant une trace consumed[pid] de CE projet
const consumedQty = reactive({}) // yarnId -> valeur à écrire, ou null = champ vide/illisible, ligne ignorée
const consumedInitial = reactive({}) // yarnId -> valeur déjà enregistrée (base de comparaison)
const consumedText = reactive({}) // yarnId -> texte affiché
const consumedOver = reactive({}) // yarnId -> maximum permis, tant que la saisie a dû être bornée
const patternSel = ref('') // id du patron lié (chaîne du <select>) ; '' = aucun
const originalPatternId = ref(null) // pour détecter un changement de patron
const hydrating = ref(true) // true tant que le montage initial n'est pas fini (ignore le watch de préremplissage)

// Prix du patron (depuis le 07/08). Il vit sur le PATRON, pas sur le projet : un patron acheté 18 €
// et tricoté trois fois n'a coûté 18 €, pas 54 €. Ce formulaire n'est donc qu'un point de
// SAISIE — l'écriture va dans la fiche du patron sélectionné (cf. `save()`).
const priceForm = reactive({ price: '', purchasedAt: '' })
// Devise déjà posée sur le prix du patron porteur : gardée à l'écriture, montrée au libellé.
const priceCurrency = ref('')
// N'écrire QUE si l'utilisatrice a touché aux champs. Sans ce garde, ouvrir puis enregistrer
// un projet sans rien changer réécrirait la fiche du patron — donc ré-estamperait
// `priceCurrency` d'une fiche ancienne qui n'en portait pas encore.
const priceDirty = ref(false)

const selectedPattern = computed(() =>
  patternSel.value ? patternsStore.patterns.find((p) => p.id === Number(patternSel.value)) || null : null,
)
// Le porteur du prix : le patron lui-même s'il vient de la bibliothèque, son ORIGINE si c'est
// une copie de travail, `null` s'il n'y a nulle part où écrire.
const priceOwner = computed(() => priceOwnerId(selectedPattern.value))
// La raison affichée ne vaut QUE pour le patron libre (gabarit partagé) — seul cas où le champ
// reste visible mais fermé, avec une explication. Même motif que `PatternForm.vue:41`.
const priceHiddenReason = computed(() => (selectedPattern.value?.builtin ? 'builtin' : null))
// Le composant n'est présenté DU TOUT que s'il y a quelque part où écrire (le patron libre,
// bien que sans porteur, reste présenté pour SON message via priceHiddenReason ci-dessus).
// Sans cette garde, un patron sans porteur (aucun patron sélectionné, ou une copie de travail
// sans `sourcePatternId` — cas jugé impossible aujourd'hui, ménage pré-1.0) affichait un champ
// de saisie normal dont la valeur se perdait en silence à l'enregistrement (`priceOwner.value
// != null` dans `save()` refusait déjà l'écriture, mais rien ne le disait à l'écran).
const showPriceFields = computed(() => !!selectedPattern.value?.builtin || priceOwner.value != null)

// Recharge les champs depuis le patron qui PORTE le prix. Distinct d'`applyPatternPatch`, qui
// ne préremplit que les champs DU PROJET : le prix n'est pas un champ du projet, il ne peut
// pas passer par ce chemin.
function loadPatternPrice() {
  const owner = priceOwner.value
  const holder = owner != null ? patternsStore.patterns.find((p) => p.id === owner) : null
  priceForm.price = holder?.price || ''
  priceForm.purchasedAt = holder?.purchasedAt || ''
  priceCurrency.value = holder?.priceCurrency || ''
  priceDirty.value = false
}

// Libellés adaptés à la technique (aiguilles vs crochet, taille tricotée vs crochetée).
const isCrochet = computed(() => form.technique === 'crochet')
const sizeLabel = computed(() => (isCrochet.value ? t('project.activeSizeCrochet') : t('project.activeSize')))
const sizeHint = computed(() => (isCrochet.value ? t('project.activeSizeCrochetHint') : t('project.activeSizeHint')))
// Saisie libre des tailles ("S, M, L" → ['S', 'M', 'L']) — même parsing utilisé EN DIRECT
// par sizeOptions ci-dessous et à l'enregistrement (saveProject), d'où la factorisation.
const parsedSizes = computed(() =>
  sizesText.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
)
// Options du menu « taille tricotée » : parse EN DIRECT la saisie libre des tailles
// (form.sizes n'est calculé qu'à l'enregistrement) + on garde la valeur courante même si
// elle n'y figure pas, pour ne jamais l'écraser en éditant un projet existant.
const sizeOptions = computed(() => {
  const list = [...parsedSizes.value]
  if (form.activeSize && !list.includes(form.activeSize)) list.push(form.activeSize)
  return list
})

// Pool : une laine est proposable dès qu'il lui reste des pelotes une fois déduites les
// réservations des AUTRES projets (sa propre allocation est en cours d'édition ici).
const selectableYarns = computed(() => yarnsStore.yarns.filter((y) => availableForProject(y, pid.value) > 0))
const brandFilter = ref('')
// Marques proposées : uniquement celles des laines réellement disponibles pour CE projet — un
// menu qui proposerait une marque sans laine disponible mènerait à une liste vide.
const yarnBrandOptions = computed(() => {
  const set = new Set()
  for (const y of selectableYarns.value) if (y.brand && y.brand.trim()) set.add(y.brand.trim())
  return [...set].sort((a, b) => a.localeCompare(b))
})
const hasUnbrandedSelectable = computed(() => selectableYarns.value.some((y) => !String(y.brand || '').trim()))
// Laines montrées : celles déjà cochées pour ce projet (TOUJOURS visibles, quelle que soit la
// marque filtrée — jamais l'impression d'une sélection perdue) + celles de la marque choisie.
// Contrairement à StashView, une marque vide n'affiche PAS tout le catalogue : c'est le but
// même de ce chantier (raccourcir l'écran par défaut).
const visibleYarns = computed(() => {
  const checkedIds = new Set(selectedYarnIds.value)
  const checked = selectableYarns.value.filter((y) => checkedIds.has(y.id))
  if (!brandFilter.value) return checked
  const filtered = selectableYarns.value.filter((y) => !checkedIds.has(y.id) && matchesBrand(y, brandFilter.value))
  return [...checked, ...filtered]
})
function toggleYarn(id) {
  const i = selectedYarnIds.value.indexOf(id)
  if (i === -1) {
    selectedYarnIds.value.push(id)
    if (yarnQty[id] == null) {
      const y = yarnsStore.yarns.find((v) => v.id === id)
      // Par défaut : 1 pelote (décision produit, 16/07), bornée au disponible — SANS
      // plancher à 1 : une laine avec moins d'une pelote démarre directement à ce qu'il en
      // reste (0,5), jamais forcée à 1 par un `|| 1` qui inventerait une pelote absente.
      // Prendre tout le disponible par défaut réservait la laine entière en silence —
      // l'usage partiel devenait invisible (used === total ⇒ pas de « x/N » sur le badge).
      yarnQty[id] = Math.min(1, availableForProject(y, pid.value))
    }
  } else {
    selectedYarnIds.value.splice(i, 1)
  }
  reclampConsumed()
}
// Le maximum du bloc « Pelotes tricotées » dépend de la réservation en attente : si elle
// change APRÈS que la valeur a été tapée, celle-ci est ramenée au nouveau maximum et dite,
// comme à la frappe. Sinon on accepterait à l'écran ce que l'enregistrement borne en silence.
function reclampConsumed() {
  for (const id of consumedIds.value) {
    const value = consumedQty[id]
    if (!Number.isFinite(value)) continue
    const y = yarnsStore.yarns.find((v) => v.id === id)
    if (!y) continue
    const max = consumedMax(y)
    if (value <= max) {
      // Le maximum a pu REMONTER (réservation baissée ou laine décochée) : un message resté
      // affiché avec l'ancien chiffre serait faux. Il ne reste que si la valeur colle au maximum.
      if (consumedOver[id] != null) {
        if (value < max) delete consumedOver[id]
        else consumedOver[id] = max
      }
      continue
    }
    consumedQty[id] = max
    consumedOver[id] = max
    consumedText[id] = formatSkeins(max, { locale: locale.value, grouping: false })
  }
}
// Même motif que YarnConsumptionDialog.onInput : le champ n'est réécrit que si la saisie a
// été bornée (au-dessus du disponible) — jamais pour une simple différence de forme, sinon
// « 2, » deviendrait « 2 » avant que la virgule n'ait pu rejoindre son « 5 ». `yarnQtyText`
// est mis à jour AVANT tout retour anticipé : c'est lui, pas `yarnQty`, que `:value` lit.
function setYarnQty(id, e) {
  const y = yarnsStore.yarns.find((v) => v.id === id)
  const max = availableForProject(y, pid.value)
  // Un caractère refusé (lettre, signe moins) est retiré de l'affichage tout de suite,
  // comme `onPrixLaine` : « 2a » devient « 2 », « -5 » devient « 5 ». La virgule seule
  // survit pour que « 2, » reste tapable jusqu'à « 2,5 ».
  const filtre = filtrerSaisieDecimale(e.target.value)
  if (filtre !== e.target.value) e.target.value = filtre
  yarnQtyText[id] = filtre
  if (filtre === '') return
  const n = parseDecimal(filtre)
  // Une quantité illisible ou ≤ 0 (« 0 » compris, plus aucun plancher à 1) garde la valeur
  // courante : la frappe suivante (« 0,5 ») la remplacera normalement.
  if (!Number.isFinite(n) || n <= 0) return
  const next = roundSkeins(Math.min(n, max))
  yarnQty[id] = next
  reclampConsumed()
  if (roundSkeins(n) !== next) {
    // formatSkeins (SANS groupement, un champ modifiable ne doit jamais recevoir un
    // séparateur de milliers), pas un String(next) nu : même motif que
    // YarnConsumptionDialog.onInput — la virgule française doit survivre au bornage.
    const texte = formatSkeins(next, { locale: locale.value, grouping: false })
    yarnQtyText[id] = texte
    e.target.value = texte
  }
}

// Même motif que setYarnQty. Deux différences voulues : un champ vide ou illisible n'est JAMAIS
// lu comme 0 (`adjustProjectConsumption` lit '' et null comme 0, une cellule effacée ferait
// rendre toutes les pelotes au stock) : la ligne est alors ignorée à l'enregistrement ; et un
// 0 réellement tapé est permis, il retire la trace. Le maximum est relu sur la laine FRAÎCHE
// du store (une autre correction a pu changer le stock), et un dépassement est borné, dit et
// relié à la laine : jamais de troncature silencieuse.
function setConsumed(id, e) {
  const filtre = filtrerSaisieDecimale(e.target.value)
  if (filtre !== e.target.value) e.target.value = filtre
  consumedText[id] = filtre
  const n = filtre === '' ? NaN : parseDecimal(filtre)
  if (!Number.isFinite(n) || n < 0) {
    consumedQty[id] = null
    delete consumedOver[id]
    return
  }
  const y = yarnsStore.yarns.find((v) => v.id === id)
  const max = y ? consumedMax(y) : n
  const next = roundSkeins(Math.min(n, max))
  consumedQty[id] = next
  if (roundSkeins(n) !== next) {
    consumedOver[id] = max
    const texte = formatSkeins(next, { locale: locale.value, grouping: false })
    consumedText[id] = texte
    e.target.value = texte
  } else {
    delete consumedOver[id]
  }
}
const consumedRows = computed(() =>
  consumedIds.value.map((id) => yarnsStore.yarns.find((y) => y.id === id)).filter(Boolean),
)

// Applique les corrections APRÈS applyYarnLinks. La laine est relue FRAÎCHE du store à chaque
// ligne (jamais un instantané du chargement : deux corrections successives doivent donner le
// même stock qu'une seule) ; une laine supprimée entre-temps est ignorée. `skipId` : la laine
// dont on part corriger le stock (« Corriger le stock » du bloc). Sa saisie a été bornée au
// maximum, ce n'est pas une vraie consommation : l'écrire viderait son stock juste avant qu'on
// aille le corriger. Même règle que « Corriger le stock » dans le dialogue, qui ne consomme rien.
async function applyConsumedCorrections(skipId = null) {
  for (const id of consumedIds.value) {
    if (id === skipId) continue
    const value = consumedQty[id]
    if (!Number.isFinite(value) || value === consumedInitial[id]) continue
    const fresh = yarnsStore.yarns.find((y) => y.id === id)
    if (!fresh) continue
    await yarnsStore.update(id, adjustProjectConsumption(fresh, pid.value, value))
    consumedInitial[id] = value
  }
}

onMounted(async () => {
  // Réglages (unitSystem) : nécessaires pour choisir le libellé de l'échantillon (mailles/
  // rangs par 10 cm vs par 4 po) — cf. section « mesures » plus bas. En usage réel le garde
  // de route (router/index.js) a déjà chargé les réglages ; ce filet couvre le montage direct
  // (tests). Attendu comme HomeView/StashView (décision produit, revue du 26/07) : on ne
  // façonne pas le code de production pour arranger un test — la contention observée en
  // suite était un délai fixe côté test trop court, pas une raison de rendre ce chargement
  // non bloquant ici.
  if (!settings.loaded) await settings.load()
  if (!yarnsStore.loaded) await yarnsStore.load()
  if (!patternsStore.loaded) await patternsStore.load()
  await patternsStore.ensureFreePattern(settings.locale)
  // Création : la technique principale des Réglages est la valeur proposée d'office (le
  // sélecteur reste modifiable). Jamais en édition : un projet existant garde la sienne.
  if (!isEdit.value) form.technique = settings.defaultTechnique
  if (isEdit.value) {
    const p = await projectsStore.get(route.params.id)
    if (p) {
      Object.assign(form, p)
      // Vieux projet sans showTimer en base : le défaut est « affiché » (emptyProject()).
      // Sans ce garde, Object.assign poserait undefined dans le formulaire et la case
      // s'afficherait DÉCOCHEE — une simple ouverture + enregistrement écrirait alors
      // showTimer:false sous les pieds de l'utilisatrice, sans aucun geste de masquage.
      form.showTimer = p.showTimer ?? true
      // Vieux projet (scalaires needleMm/needleUs) : reconstruire la liste + retirer les scalaires.
      const np = needlesPatch(p)
      if (np) {
        form.needles = np.needles
        delete form.needleMm
        delete form.needleUs
      }
      // Toujours au moins une ligne (un projet enregistré sans aiguille a needles: []).
      if (!form.needles.length) form.needles.push({ mm: '', us: '' })
      sizesText.value = (p.sizes || []).join(', ')
      selectedYarnIds.value = yarnsStore.yarns.filter((y) => reservationsOf(y)[p.id] != null).map((y) => y.id)
      for (const y of yarnsStore.yarns) {
        const q = reservationsOf(y)[p.id]
        if (q != null) yarnQty[y.id] = q
      }
      for (const y of yarnsStore.yarns) {
        const used = consumedOf(y)[p.id]
        if (used == null) continue
        consumedIds.value.push(y.id)
        consumedQty[y.id] = used
        consumedInitial[y.id] = used
        consumedText[y.id] = formatSkeins(used, { locale: locale.value, grouping: false })
      }
      patternSel.value = p.patternId != null ? String(p.patternId) : ''
      techMode.value = p.readerState?.copyMode === 'simultaneous' ? 'simultaneous' : 'sequential'
      originalPatternId.value = p.patternId ?? null
    }
  } else if (route.query.pattern) {
    // Création « à partir d'un patron » : pré-remplir depuis le patron.
    const pat = patternsStore.patterns.find((p) => p.id === Number(route.query.pattern))
    if (pat) {
      patternSel.value = String(pat.id)
      applyPatternPatch(pat)
    }
  }
  if (!isEdit.value && !patternSel.value && patternsStore.freePatternId) {
    patternSel.value = String(patternsStore.freePatternId)
  }
  // Premier chargement : le `watch` ci-dessus est inhibé pendant l'hydratation, il ne l'a donc
  // pas fait. Sans cette ligne, ouvrir un projet dont le patron porte un prix afficherait un
  // champ vide — et l'enregistrer l'effacerait si l'utilisatrice y touchait.
  loadPatternPrice()
  // Laisse le watch (déclenché par les assignations de patternSel ci-dessus) se vider
  // AVANT de baisser le flag, sinon il s'exécuterait juste après avec hydrating déjà à false.
  await nextTick()
  hydrating.value = false
})

// Technique des chaussettes (spec 2026-10-05) : même réglage que la carte du lecteur,
// `readerState.copyMode`. Champ visible si le patron choisi a des parties de chaussette x2.
const techMode = ref('sequential')
const sockSections = computed(() => {
  const pat = patternSel.value ? patternsStore.patterns.find((p) => p.id === Number(patternSel.value)) : null
  return pat ? sockPairSections(withStepIds(patternToReader(pat)?.sections || [])) : []
})
const pendingResetSave = ref(false)

const patternOptions = computed(() => patternsStore.selectablePatterns)

// Applique le préremplissage calculé par le helper pur, met à jour form + sizesText.
// Technique posée par un GESTE sur le sélecteur (et non la présélection des Réglages) : seule
// une technique non touchée cède la place à celle du patron (cf. project-fill.js, qui ne sait
// traiter comme « non choisie » que la valeur 'knitting').
const techniqueTouched = ref(false)
function chooseTechnique(tech) {
  form.technique = tech
  techniqueTouched.value = true
}

function applyPatternPatch(pattern) {
  const patch = fillProjectFromPattern(pattern, techniqueTouched.value || isEdit.value ? form : { ...form, technique: '' })
  Object.assign(form, patch)
  if (patch.sizes) sizesText.value = patch.sizes.join(', ')
}

// Sélection d'un patron (par l'utilisateur) : préremplit les champs vides du formulaire.
// Ignoré pendant l'hydratation initiale (montage) pour ne jamais écraser un projet existant.
watch(patternSel, (val) => {
  if (hydrating.value) return
  // Le prix se recharge à CHAQUE changement de sélection, y compris vers « aucun patron » —
  // d'où sa place AVANT le `return` ci-dessous, qui ne concerne que le préremplissage des
  // champs du projet.
  loadPatternPrice()
  if (!val) return
  const pattern = patternsStore.patterns.find((p) => p.id === Number(val))
  // Le patron libre builtin est un simple gabarit vide ("Patron libre") : pas de contenu
  // pertinent à reprendre (son nom ne doit pas écraser celui du projet).
  if (pattern && !pattern.builtin) applyPatternPatch(pattern)
})

// Une seule fonction plutôt que deux expressions dans le gabarit : la mutation de l'objet
// réactif et le marquage « touché » vont toujours ensemble, les séparer inviterait à en
// oublier une.
function onPriceInput(next) {
  Object.assign(priceForm, next)
  priceDirty.value = true
}

function setStars(n) {
  form.stars = form.stars === n ? n - 1 : n
}

// La réservation que ce formulaire écrira pour CETTE laine (null = aucune). Une seule règle,
// lue par l'enregistrement ET par le plafond du bloc « Pelotes tricotées » : les deux ne
// peuvent donc pas diverger.
function wantedReservation(y, projectId) {
  if (!selectedYarnIds.value.includes(y.id)) return null
  const max = availableForProject(y, projectId)
  // Plus de plancher à 1 ni de `|| 1` : une quantité illisible ou ≤ 0 retombe sur TOUT le
  // disponible (repli, pas une pelote inventée), jamais sur un minimum arbitraire.
  const n = roundSkeins(parseDecimal(yarnQty[y.id]))
  return Math.min(max, Number.isFinite(n) && n > 0 ? n : max)
}

// La laine telle qu'elle sera APRÈS les liaisons de ce formulaire (réservation propre en
// attente). Une laine non proposable (rien de disponible) n'est pas touchée à l'enregistrement.
function yarnAfterLinks(y) {
  if (availableForProject(y, pid.value) <= 0) return y
  return { ...y, reservations: setProjectReservation(y, pid.value, wantedReservation(y, pid.value)) }
}
// Maximum du bloc « Pelotes tricotées » : calculé sur la laine telle qu'elle sera écrite.
const consumedMax = (y) => maxConsumptionFor(yarnAfterLinks(y), pid.value)
// Quel texte dit le plafond : les autres projets d'abord, puis la seule réservation propre.
function consumedOverKey(y) {
  if (reservedByOthers(y, pid.value) > 0) return 'project.consumedOverStock'
  return reservationsOfAfter(y) > 0 ? 'project.consumedOverStockOwn' : 'project.consumedOverStockPlain'
}
const reservationsOfAfter = (y) => reservationsOf(yarnAfterLinks(y))[Number(pid.value)] || 0

// Applique les liaisons de laines : écrit/retire l'allocation de CE projet dans le pool
// de chaque laine (les allocations des autres projets ne sont jamais touchées).
async function applyYarnLinks(projectId) {
  for (const y of selectableYarns.value) {
    const linked = selectedYarnIds.value.includes(y.id)
    const before = reservationsOf(y)[projectId] ?? null
    const want = wantedReservation(y, projectId)
    if (before === want) continue
    await yarnsStore.update(y.id, { reservations: setProjectReservation(y, projectId, want) })
  }
}

function addNeedle() {
  form.needles.push({ mm: '', us: '' })
}
function removeNeedle(i) {
  form.needles.splice(i, 1)
  if (!form.needles.length) form.needles.push({ mm: '', us: '' })
}

// 3ᵉ point d'entrée vers Terminé/Abandonné (R2) : les pastilles de statut
// (`.chips` ci-dessous) ne font que poser `form.status`, le statut n'est réel qu'à
// l'ENREGISTREMENT. La question « combien de pelotes as-tu utilisées/perdues ? » (R3)
// est donc posée ICI, dans `save()`, APRÈS `applyYarnLinks` (les réservations doivent
// exister avant de demander combien en a été utilisé), jamais au clic sur une pastille,
// sinon on consommerait pour un statut que l'utilisateur peut encore changer avant de
// valider. Couvre aussi la création directe d'un projet en Terminé/Abandonné avec des
// laines liées : les réservations viennent tout juste d'être créées par `applyYarnLinks`.
// `router.replace` attendu : « Corriger le stock » (fixStock) enchaîne l'annulation, donc
// cette navigation, puis l'ouverture de la laine ; sans l'attente, la seconde navigation
// démarrerait pendant la première et pourrait l'interrompre, et le Retour depuis la laine
// ramènerait alors sur ce formulaire au lieu de la fiche du projet.
// `fixStockYarnId` (« Corriger le stock » du bloc « Pelotes tricotées ») : une fois sur la
// fiche, la laine est ouverte PAR-DESSUS, comme `fixStock` du dialogue, pour que le Retour
// depuis la laine ramène à la fiche du projet et non à ce formulaire.
async function finishSave(projectId, fixStockYarnId = null) {
  snackbar.show(isEdit.value ? t('project.saved') : t('project.created'))
  await router.replace({ name: 'project', params: { id: projectId } })
  if (fixStockYarnId != null) await router.push({ name: 'stash-edit', params: { id: fixStockYarnId } })
}

// Garde anti double-tap — même défaut et même forme que StashView.save() (constaté en
// revue), qui n'avait pas été reportée ici : entre le clic et la navigation de `finishSave`,
// la branche CRÉATION enchaîne `projectsStore.create()` puis `applyYarnLinks()`, deux écritures
// Dexie pendant lesquelles le bouton reste actif et non désarmé. Deux taps rapprochés (fenêtre
// mesurable sur la tablette) créent DEUX projets identiques et DEUX jeux de réservations de
// laine. Enveloppe plutôt que try/finally autour du corps : même garantie, sans réindenter les
// soixante-dix lignes de `saveProject()` ni ses retours anticipés.
const saving = ref(false)
async function save(options) {
  if (saving.value) return
  saving.value = true
  try {
    await saveProject(options)
  } finally {
    saving.value = false
  }
}

// « Corriger le stock » du bloc « Pelotes tricotées » : c'était un lien, qui quittait l'écran
// sans rien enregistrer (tout ce qui avait été tapé ailleurs était perdu en silence). Il passe
// désormais par l'enregistrement normal, puis ouvre la laine (cf. `finishSave`). Un nom vide
// arrête tout comme Enregistrer : on reste ici, rien n'est ouvert.
function saveThenFixStock(yarnId) {
  return save({ fixStockYarnId: yarnId })
}

// Laine à ouvrir après l'enregistrement, gardée pendant la question « Recommencer les
// chaussettes ? » : la confirmation relance `save`, qui doit encore savoir où aller ensuite.
let pendingResetFixYarn = null
function confirmResetSave() {
  pendingResetSave.value = false
  save({ resetConfirmed: true, fixStockYarnId: pendingResetFixYarn })
}

async function saveProject({ resetConfirmed = false, fixStockYarnId = null } = {}) {
  if (!form.name.trim()) {
    nameError.value = t('project.nameRequired')
    nameInput.value?.focus()
    return
  }
  nameError.value = ''
  form.sizes = [...parsedSizes.value]
  // Champ « Tailles » retiré de cet écran (11/09) : les tailles vivent désormais sur le
  // patron, corrigées depuis SON écran. `form.sizes` ne peut donc plus qu'être vide ou hérité
  // du patron — la garde ne doit effacer la taille tricotée que si une VRAIE liste existe et
  // ne la contient pas, sinon toute saisie libre (pas de patron, ou patron sans tailles)
  // serait effacée en silence à chaque enregistrement.
  if (form.sizes.length && form.activeSize && !form.sizes.includes(form.activeSize)) form.activeSize = ''

  // Patron lié : détecter un changement.
  const newPatternId = patternSel.value ? Number(patternSel.value) : null
  const patternChanged = newPatternId !== (originalPatternId.value ?? null)
  const willReplaceSections = patternChanged && newPatternId !== null
  form.patternId = newPatternId
  // Évite un activeSectionId (et un chrono) pointant vers une section supprimée.
  if (willReplaceSections) form.activeSectionId = null

  // Aiguilles : ne garder que les entrées renseignées. (Les scalaires hérités
  // needleMm/needleUs sont déjà purgés de la base par la migration au load du store.)
  const payload = { ...form, needles: form.needles.filter((n) => n.mm?.trim() || n.us?.trim()) }
  // JOURNAL DES JOURS ACTIFS (§7ter) — cet écran est un RÉGLAGE, jamais un geste de
  // progression. En édition, `form.lastWorkedAt` porte la valeur EXISTANTE du projet
  // (Object.assign(form, p) au montage, plus haut) : la renvoyer telle quelle dans le patch
  // ferait passer un simple renommage/réglage par le goulot de projectsStore.update(), qui
  // inscrirait au journal un jour où aucun tricot n'a eu lieu — contredisant le contrat de
  // `lastWorkedAt` (emptyProject(), src/stores/projects.js) et reconstruisant une partie du
  // passé (fermé par cette règle). Retirée sur les DEUX branches (update et create) pour que
  // la règle « ce champ ne se réécrit jamais depuis ce formulaire » soit uniforme — `create()`
  // ne la porte de toute façon jamais (emptyProject() la pose à ''), mais un formulaire de
  // réglage ne doit structurellement jamais reporter ce témoin.
  delete payload.lastWorkedAt
  // RÈGLE 2 (§7bis) — renseigner une date de fin termine le projet. ICI et pas dans
  // projectsStore.update() : la clôture doit passer par requestStatusChange (plus bas), sinon
  // le dialogue « combien de pelotes as-tu utilisées ? » ne s'ouvre pas et le stock reste faux.
  // AVANT l'update ci-dessous, pas seulement avant requestStatusChange : la règle 1 estamperait
  // sinon la date du jour par-dessus la date qui vient d'être tapée.
  // Ne vaut que dans le sens « renseigner » : effacer une date ne dé-termine pas un projet.
  const avant = isEdit.value ? await projectsStore.get(route.params.id) : null
  if (shouldDeriveDone(avant, payload)) payload.status = 'done'
  // Suivi du lecteur : ce formulaire ne l'édite pas. Renvoyer celui lu à l'ouverture écraserait
  // un readerState recalé entre-temps (synchro patron.md au retour dans l'app). Seule
  // exception, la taille tricotée : c'est l'INDEX `readerState.size` qui pilote le lecteur
  // (cf. ProjectDetailView.setActiveSize), réécrit ici depuis l'état frais `avant`.
  if (isEdit.value) {
    delete payload.readerState
    // Taille retirée, ou autre patron : l'ancien index ne veut plus rien dire. Le lecteur
    // retombe sur le libellé `activeSize` (effectiveSizeIndex), s'il en reste un.
    if (avant?.readerState?.size != null && (patternChanged || (!payload.activeSize && avant.activeSize))) {
      payload.readerState = { ...avant.readerState, size: null }
    } else if (avant && !patternChanged && payload.activeSize && payload.activeSize !== avant.activeSize) {
      const pat = patternsStore.patterns.find((p) => p.id === newPatternId)
      const i = pat ? (patternToReader(pat)?.sizeLabels || []).indexOf(payload.activeSize) : -1
      if (i >= 0) payload.readerState = { ...avant.readerState, size: i }
    }
    // Autre patron : un même id de partie peut y désigner autre chose, on déplie tout.
    if (patternChanged && avant?.readerState?.folded) {
      const { folded, ...rest } = payload.readerState || avant.readerState
      payload.readerState = rest
    }
  }
  // Technique des chaussettes : écrite sur l'état frais `avant`, comme la taille. Changer avec des
  // rangs de chaussette faits demande confirmation, puis remet ces parties à zéro.
  const wantedMode = sockSections.value.length && techMode.value === 'simultaneous' ? 'simultaneous' : undefined
  if (isEdit.value && avant) {
    const base = payload.readerState || avant.readerState || {}
    if ((base.copyMode === 'simultaneous' ? 'simultaneous' : undefined) !== wantedMode) {
      if (!patternChanged && hasSockProgress(sockSections.value, base) && !resetConfirmed) {
        pendingResetFixYarn = fixStockYarnId
        pendingResetSave.value = true
        return
      }
      const next = resetSockProgress(sockSections.value, base)
      if (wantedMode) next.copyMode = wantedMode
      else delete next.copyMode
      payload.readerState = next
    }
  } else if (!isEdit.value && wantedMode) {
    payload.readerState = { copyMode: wantedMode }
  }
  // Statut final (Terminé/Abandonné) DIFFÉRÉ : il n'est écrit qu'une fois la question des
  // pelotes validée (décision de Julien, 15/11 : Annuler laisse le statut tel qu'il était).
  // Le premier enregistrement porte donc tous les autres champs, mais pas ce statut : un
  // projet existant garde l'ancien, une création part en « En attente » (défaut
  // d'emptyProject). La date de fin voyage AVEC le statut : écrite seule dans ce premier
  // enregistrement, elle serait déjà en base quand `projectsStore.update` recevra le statut,
  // et la règle 1 (finishedAtPatch) n'y verrait plus une date tapée mais une date inchangée,
  // qu'elle remplacerait par celle du jour. Hors Terminé/Abandonné, rien ne change.
  const finalStatus = payload.status
  const deferred = ['done', 'abandoned'].includes(finalStatus)
  const statusPatch = { status: finalStatus }
  if (deferred) {
    if (isEdit.value) delete payload.status
    else payload.status = emptyProject().status
    statusPatch.finishedAt = payload.finishedAt
    delete payload.finishedAt
  }
  let projectId
  if (isEdit.value) {
    await projectsStore.update(route.params.id, payload)
    projectId = Number(route.params.id)
  } else {
    projectId = await projectsStore.create(payload)
  }
  await applyYarnLinks(projectId)
  await applyConsumedCorrections(fixStockYarnId)
  // Le prix va dans la fiche du PATRON, jamais dans le projet. Écrit seulement si
  // l'utilisatrice y a touché (cf. `priceDirty`). Même règle que la laine et l'outil : une
  // devise déjà posée est gardée, sinon celle des réglages ; pas de montant, pas de devise
  // (un prix effacé ne garde la devise d'aucun achat).
  if (priceDirty.value && priceOwner.value != null) {
    await patternsStore.update(priceOwner.value, {
      price: priceForm.price,
      priceCurrency: hasPrice(priceForm.price) ? priceCurrency.value || settings.currency : '',
      purchasedAt: priceForm.purchasedAt,
    })
  }
  // Un chrono qui tourne sur CE projet peut survivre à cet écran : `project-edit` reste
  // dans la « bulle » du garde de routeur (src/router/index.js, inChronoBubble) tant que
  // l'id ne change pas, et `finishSave` renvoie justement vers `project` avec le MÊME id,
  // donc le garde ne fermera RIEN à la navigation de sortie. Si le statut posé ici est
  // Terminé/Abandonné, la pastille sera masquée dès l'atterrissage sur la fiche
  // (chronoVisible, ProjectDetailView) sans que la session ait été close : même défaut que
  // changeStatus là-bas, même correctif, fermer AVANT l'écriture du statut. Ici, dans
  // `applyStatus` : un Annuler laisse le projet en cours, son chrono doit continuer.
  async function applyStatus(extra = {}) {
    // Pause/reprise : les liens rangés ou repris s'écrivent ici (le statut est déjà parti avec
    // `payload`). Rien à écrire si `extra` est vide.
    if (Object.keys(extra).length) await projectsStore.update(projectId, extra)
    if (deferred) {
      if (isEdit.value && activeSession.isActive && activeSession.projectId === pid.value) {
        await closeChronoSession()
      }
      // `projectsStore.update` pose la date de fin (règle 1) en entrant dans Terminé.
      await projectsStore.update(projectId, statusPatch)
    }
    await finishSave(projectId, fixStockYarnId)
  }
  // Annuler (et croix, voile, Échap, Retour Android, « Corriger le stock ») : les autres
  // champs sont déjà enregistrés, seul le statut final (et sa date de fin) reste non écrit.
  // On quitte quand même le formulaire vers la fiche : pour une création, y rester inviterait
  // à enregistrer de nouveau, ce qui créerait un second projet.
  // « Corriger le stock » d'une AUTRE laine dans le dialogue (`fixingStock`) ouvre déjà sa
  // propre fiche : on ne pousse pas aussi la laine du bloc, sinon l'historique empile deux fiches.
  const onCancel = (opts) => finishSave(projectId, opts?.fixingStock ? null : fixStockYarnId)
  // Ordre voulu : la question (si nécessaire) est posée APRÈS que les réservations
  // existent bel et bien. `requestStatusChange` ne bloque jamais en attendant la réponse
  // de l'utilisateur (cf. useProjectConsumption.js), c'est pourquoi la suite (statut,
  // message, navigation) est déléguée à `applyStatus`, exécuté immédiatement s'il n'y a pas
  // de question à poser (statut ni 'done' ni 'abandoned', ou aucune laine réservée), ou en
  // différé sur « Valider » seulement ; toute autre fermeture passe par `onCancel`.
  // Pause/reprise : seulement pour une modification dont le statut a changé (jamais à la
  // création). Le statut « d'avant » est celui lu en base ci-dessus (`avant`), pas celui du
  // formulaire. La consommation de pelotes reste appelée à l'intérieur : les deux questions ne
  // se posent jamais ensemble (pause et reprise ne passent pas par terminé/abandonné).
  const consume = (extra) =>
    projectConsumption.requestStatusChange({ id: projectId }, finalStatus, () => applyStatus(extra), onCancel)
  if (isEdit.value && avant && avant.status !== finalStatus) {
    await toolParking.requestStatusChange({ id: projectId, status: avant.status }, finalStatus, consume)
  } else {
    await consume({})
  }
}
</script>

<template>
<div>
  <AppHeader :title="isEdit ? t('project.editTitle') : t('project.newTitle')" back />
  <main class="screen">
    <section class="card">
      <h2 class="card__title">{{ t('project.sectionIdentity') }}</h2>
      <label class="field-label" for="name">{{ t('project.name') }} <span class="req">*</span></label>
      <input
        id="name"
        ref="nameInput"
        v-model="form.name"
        class="input"
        :class="{ 'input--err': nameError }"
        type="text"
        :aria-invalid="!!nameError"
        :placeholder="t('project.namePlaceholder')"
        @input="nameError = ''"
      />
      <p v-if="nameError" class="field-err" role="alert">{{ nameError }}</p>

      <FieldHelp class="mt" for="project-pattern" :label="t('project.pattern')" :hint="t('project.patternHint')" />
      <select id="project-pattern" v-model="patternSel" class="input pattern-sel">
        <option v-for="p in patternOptions" :key="p.id" :value="String(p.id)">{{ p.name }}</option>
      </select>

      <!-- Pas de `v-model` ici : `PatternPriceFields` émet un OBJET NEUF à chaque frappe, et
           `v-model="priceForm"` compilerait en RÉAFFECTATION de la variable — `priceForm`
           cesserait alors d'être l'objet réactif que le reste du script lit, et l'affichage
           se figerait sans qu'aucun test ne le voie. `Object.assign` MUTE l'objet réactif au
           lieu de le remplacer. Même correctif que dans `PatternForm.vue`. -->
      <PatternPriceFields
        v-if="showPriceFields"
        :model-value="priceForm"
        :hidden-reason="priceHiddenReason"
        :currency="priceCurrency"
        shared-hint
        @update:model-value="onPriceInput"
      />

      <p class="field-label mt">{{ t('project.status') }}</p>
      <div class="chips">
        <button
          v-for="s in STATUS_ORDER"
          :key="s"
          class="chip"
          :class="{ 'chip--on': form.status === s }"
          @click="form.status = s"
        >
          {{ t(`status.${s}`) }}
        </button>
      </div>

      <!-- Interrupteur « Chrono » (08/09, porte de retour durable du chrono masqué) :
           lit et persiste project.showTimer (défaut true). Le chevron de la pastille et le
           kebab de la fiche restent les gestes RAPIDES ; celui-ci est le réglage posé, qui
           survit à tout. -->
      <AppToggle v-model="form.showTimer" class="mt" :aria-label="t('project.timerField')">
        {{ t('project.timerField') }}
      </AppToggle>
      <p class="muted-hint">{{ t('project.timerFieldHint') }}</p>
    </section>

    <section class="card">
      <h2 class="card__title">{{ t('project.yarns') }}</h2>
      <p v-if="!selectableYarns.length" class="muted-hint">{{ t('project.yarnsEmpty') }}</p>
      <template v-else>
        <label class="sort ypick__brandfilter">
          <span class="sort__lbl">{{ t('yarn.brand') }}</span>
          <select v-model="brandFilter" class="input sort__sel">
            <option value="">{{ t('project.yarnsBrandPlaceholder') }}</option>
            <option v-for="b in yarnBrandOptions" :key="b" :value="b">{{ b }}</option>
            <option v-if="hasUnbrandedSelectable" :value="NO_BRAND">{{ t('yarn.brandNone') }}</option>
          </select>
        </label>
        <p v-if="!visibleYarns.length" class="muted-hint">{{ t('project.yarnsPickBrand') }}</p>
        <div v-else class="ypick">
          <div v-for="y in visibleYarns" :key="y.id" class="ypick__row" :class="{ 'ypick__row--on': selectedYarnIds.includes(y.id) }">
            <AppCheckbox class="ypick__pick" :model-value="selectedYarnIds.includes(y.id)" @update:model-value="toggleYarn(y.id)">
              {{ yarnPickLabel(y) }}
            </AppCheckbox>
            <span v-if="selectedYarnIds.includes(y.id)" class="ypick__qty">
              <input
                class="ypick__qtyin"
                inputmode="decimal"
                :aria-label="(y.brand || y.colorName) ? `${t('yarn.quantity')} — ${y.brand || y.colorName}` : t('yarn.quantity')"
                :value="yarnQtyText[y.id] ?? formatSkeins(yarnQty[y.id], { locale, grouping: false })"
                @input="setYarnQty(y.id, $event)"
              />
              <span class="ypick__unit">/ {{ formatSkeins(availableForProject(y, pid), { locale }) }} {{ t('project.yarnSkeins') }}</span>
            </span>
            <span v-else class="ypick__meta">×{{ formatSkeins(availableForProject(y, pid), { locale }) }}</span>
          </div>
        </div>
      </template>
    </section>

    <section v-if="isEdit && consumedRows.length" class="card" data-test="consumed-block">
      <h2 class="card__title">{{ t('project.consumedTitle') }}</h2>
      <p class="muted-hint">{{ t('project.consumedHint') }}</p>
      <div class="ypick">
        <div v-for="y in consumedRows" :key="y.id" class="ypick__row ypick__row--on">
          <span class="ypick__pick">{{ yarnPickLabel(y) }}</span>
          <span class="ypick__qty">
            <input
              class="ypick__qtyin"
              inputmode="decimal"
              :aria-label="`${t('project.consumedTitle')} : ${yarnPickLabel(y)}`"
              :value="consumedText[y.id]"
              @input="setConsumed(y.id, $event)"
            />
            <span class="ypick__unit">{{ t('project.yarnSkeins') }}</span>
          </span>
          <p v-if="consumedOver[y.id] != null" class="muted-hint" role="status">
            {{ t(consumedOverKey(y), { n: formatSkeins(consumedOver[y.id], { locale }) }) }}
            <!-- Un bouton, pas un lien : il enregistre d'abord (cf. `saveThenFixStock`). Ni
                 `btn--primary` (les tests et l'œil cherchent LE bouton Enregistrer). -->
            <button type="button" class="consumed-fix" data-test="consumed-fix-stock" :disabled="saving" @click="saveThenFixStock(y.id)">
              {{ t('project.consumedFixStock') }}
            </button>
          </p>
        </div>
      </div>
    </section>

    <!-- `technique` reste dans CE bloc, avec les aiguilles/crochet : isCrochet pilote les
    libellés juste en dessous (t('project.hooks') vs t('project.needles'), placeholders
    différents) — les séparer dans un bloc « Identité » couperait la cause de son effet. -->
    <section class="card">
      <h2 class="card__title">{{ t('project.sectionGear') }}</h2>
      <p class="field-label">{{ t('project.technique') }}</p>
      <div class="toggle">
        <button
          v-for="tech in TECHNIQUES"
          :key="tech"
          class="toggle__opt"
          :class="{ 'toggle__opt--on': form.technique === tech }"
          @click="chooseTechnique(tech)"
        >
          {{ t(`technique.${tech}`) }}
        </button>
      </div>

      <div v-if="sockSections.length" class="mt">
        <label class="field-label" for="techsel">{{ t('reader.copies.technique') }}</label>
        <select id="techsel" v-model="techMode" class="input">
          <option value="sequential">{{ t('reader.copies.sequential') }}</option>
          <option value="simultaneous">{{ t('reader.copies.together') }}</option>
        </select>
      </div>

      <label class="field-label mt" for="needle-mm-0">{{ isCrochet ? t('project.hooks') : t('project.needles') }}</label>
      <div v-for="(n, i) in form.needles" :key="i" class="needle-row">
        <input :id="i === 0 ? 'needle-mm-0' : undefined" v-model="n.mm" class="input" inputmode="decimal" :placeholder="isCrochet ? t('project.hookMm') : t('project.needleMm')" :aria-label="isCrochet ? t('project.hookMm') : t('project.needleMm')" />
        <input v-model="n.us" class="input" :placeholder="isCrochet ? 'H / 5,0' : 'US 7'" :aria-label="isCrochet ? t('project.hookUs') : t('project.needleUs')" />
        <button v-if="form.needles.length > 1" type="button" class="needle-del" :aria-label="t('common.delete')" @click="removeNeedle(i)"><AppIcon name="close" :size="16" /></button>
      </div>
      <button type="button" class="btn btn--block mt2" @click="addNeedle"><AppIcon name="plus" :size="17" /> {{ isCrochet ? t('project.addHook') : t('project.addNeedle') }}</button>
    </section>

    <section class="card">
      <h2 class="card__title">{{ t('project.sectionMeasurements') }}</h2>
      <div class="row">
        <div class="col">
          <FieldHelp
            for="gs"
            :label="settings.unitSystem === 'imperial' ? t('project.gaugeStitchesImperial') : t('project.gaugeStitches')"
            :hint="settings.unitSystem === 'imperial' ? t('project.gaugeHintImperial') : t('project.gaugeHint')"
          />
          <input id="gs" v-model="form.gaugeStitches" class="input" inputmode="decimal" placeholder="20" />
        </div>
        <div class="col">
          <label class="field-label" for="gr">{{ settings.unitSystem === 'imperial' ? t('project.gaugeRowsImperial') : t('project.gaugeRows') }}</label>
          <input id="gr" v-model="form.gaugeRows" class="input" inputmode="decimal" placeholder="28" />
        </div>
      </div>

      <div class="mt">
        <FieldHelp for="asize" :label="sizeLabel" :hint="sizeHint" />
        <select v-if="sizeOptions.length" id="asize" v-model="form.activeSize" class="input">
          <option value="">{{ t('project.activeSizeNone') }}</option>
          <option v-for="s in sizeOptions" :key="s" :value="s">{{ s }}</option>
        </select>
        <input v-else id="asize" v-model="form.activeSize" class="input" placeholder="M" />
      </div>

    </section>

    <section class="card">
      <h2 class="card__title">{{ t('project.sectionDates') }}</h2>
      <div class="row">
        <div class="col">
          <label class="field-label" for="start">{{ t('project.startedAt') }}</label>
          <input id="start" v-model="form.startedAt" class="input" type="date" :min="dateMin" :max="dateMax" />
        </div>
        <div class="col">
          <label class="field-label" for="end">{{ t('project.finishedAt') }}</label>
          <input id="end" v-model="form.finishedAt" class="input" type="date" :min="dateMin" :max="dateMax" />
        </div>
      </div>

      <p class="field-label mt">{{ t('project.stars') }}</p>
      <div class="stars">
        <button v-for="n in 5" :key="n" class="star" :class="{ 'star--on': n <= form.stars }" :aria-label="t('project.starsValue', { n })" @click="setStars(n)">
          <AppIcon :name="n <= form.stars ? 'starFilled' : 'star'" :size="22" />
        </button>
      </div>

      <label class="field-label mt" for="notes">{{ t('project.notes') }}</label>
      <textarea id="notes" v-model="form.notes" class="input notes" rows="4"></textarea>
    </section>

    <div class="actions">
      <button class="btn" @click="router.back()">{{ t('common.cancel') }}</button>
      <button class="btn btn--primary" :disabled="saving" @click="save()">{{ t('common.save') }}</button>
    </div>
  </main>

  <ConfirmDialog
    :open="pendingResetSave"
    :title="t('reader.copies.resetTitle')"
    :message="t('reader.copies.resetMsg')"
    :confirm-label="t('reader.copies.resetConfirm')"
    :cancel-label="t('common.cancel')"
    danger
    @confirm="confirmResetSave"
    @cancel="pendingResetSave = false"
  />
  <!-- « Combien de pelotes as-tu réellement utilisées/perdues ? » (3ᵉ point d'entrée,
  posée à l'enregistrement si le statut choisi est Terminé/Abandonné et que des laines
  sont réservées — R2 + R3, cf. commentaire de `save()`). -->
  <YarnConsumptionDialog
    :open="projectConsumption.open"
    :yarns="projectConsumption.yarns"
    :mode="projectConsumption.mode"
    @confirm="projectConsumption.confirm"
    @cancel="projectConsumption.cancel"
    @fix-stock="projectConsumption.fixStock"
  />
  <!-- Pause : « libérer les outils ? » ; reprise : « les reprendre ? ». -->
  <ToolParkingDialog
    :open="toolParking.open"
    :mode="toolParking.mode"
    :entries="toolParking.entries"
    @confirm="toolParking.confirm"
    @cancel="toolParking.cancel"
  />
</div>
</template>

<style scoped>
.mt {
  margin-top: var(--sp-5);
}
/* Blocs titrés : `.card` est la classe globale existante
   (src/styles/tokens.css) — on la réutilise telle quelle, on ajoute seulement l'espacement
   entre cartes consécutives et le style du titre, comme le fait déjà `.block__title` dans
   SettingsView.vue/SafFolderSection.vue pour leur propre carte. */
.card + .card {
  margin-top: var(--sp-4);
}
.card__title {
  font-size: 17px;
  margin-bottom: var(--sp-3);
}
.toggle {
  display: flex;
  gap: var(--sp-2);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  padding: 4px;
}
.toggle__opt {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--ink-55);
  font-weight: 600;
  padding: 10px;
  border-radius: var(--r-pill);
}
.toggle__opt--on {
  background: var(--sage);
  /* fond solide ne suivant pas la teinte : texte clair statique --on-solid (jamais
     le --on-accent flippant de la bande chaude claire) */
  color: var(--on-solid);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.chip {
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink-55);
  font-weight: 600;
  font-size: 13px;
  /* Cible tactile du projet (44 px, cf. PatternForm/StashView) : hauteur pilotée par
     min-height, centrage flex, padding vertical nul pour garder la pilule équilibrée. */
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  padding: 0 13px;
  border-radius: var(--r-pill);
}
.chip--on {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--on-accent);
}
.row {
  display: flex;
  gap: var(--sp-3);
}
.col {
  flex: 1;
  /* Sans min-width: 0, une colonne flexible refuse de descendre sous la largeur minimale
     de son contenu — et un champ de saisie de date en impose une, fixée par le navigateur,
     plus large que la demi-colonne à 360px. Même correctif que .needle-row .input ci-dessous.
     NB : ne pas écrire ici la balise input de type date en toutes lettres — le garde-fou
     de tests/unit/select-arrow.spec.js scanne le CONTENU des fichiers et compterait ce
     commentaire comme un champ de date de plus. */
  min-width: 0;
}
.needle-row {
  display: flex;
  gap: var(--sp-2);
  align-items: center;
  margin-bottom: var(--sp-2);
}
.needle-row .input {
  flex: 1;
  min-width: 0;
}
.needle-del {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--bg);
  color: var(--ink-55);
  cursor: pointer;
}
.notes {
  resize: vertical;
  font-family: var(--font-ui);
}
.stars {
  display: flex;
  gap: var(--sp-1);
}
.star {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border: none;
  background: transparent;
  font-size: 28px;
  color: var(--ink-25);
  padding: 0;
}
.star--on {
  color: var(--mustard);
}
.actions {
  display: flex;
  gap: var(--sp-3);
  margin-top: var(--sp-6);
}
.actions .btn {
  flex: 1;
}
.muted-hint {
  color: var(--ink-55);
  font-size: 14px;
  margin: var(--sp-2) 0 0;
}
/* Menu « Marque » du sélecteur de laine — mêmes classes que StashView.vue (styles scoped,
   donc non partagées : redéfinies ici, PAS à l'identique — flex: 1 est volontairement omis,
   cet écran n'a qu'un seul filtre, pas une rangée de plusieurs côte à côte). */
.sort {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sort__lbl {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-55);
}
.sort__sel {
  font-family: var(--font-ui);
  max-width: 200px;
}
.ypick__brandfilter {
  margin-top: var(--sp-2);
}
.ypick {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  margin-top: var(--sp-2);
}
.ypick__row {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  background: var(--tile);
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  padding: var(--sp-2) var(--sp-3);
  box-shadow: var(--clay-sm);
}
.ypick__row--on {
  border-color: var(--brand);
}
.ypick__pick {
  flex: 1;
  min-width: 0;
}
.ypick__qty {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  flex: none;
}
.ypick__qtyin {
  width: 52px;
  border: 1px solid var(--line);
  border-radius: var(--r-sm);
  background: var(--bg);
  padding: 6px;
  text-align: center;
  font-family: var(--font-ui);
  color: var(--ink);
}
.ypick__unit {
  color: var(--ink-55);
  font-size: 12.5px;
}
/* « Corriger le stock » du bloc « Pelotes tricotées » : même allure que `.ycn__fix` du dialogue
   (YarnConsumptionDialog.vue), cible tactile de 44 px. */
.consumed-fix {
  display: block;
  margin-top: var(--sp-1);
  min-height: 44px;
  padding: 0 var(--sp-3);
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  border-radius: var(--r-md);
  font-weight: 700;
}
.ypick__meta {
  color: var(--ink-55);
  font-size: 13px;
}
</style>
