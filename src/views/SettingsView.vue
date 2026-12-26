<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import AppHeader from '@/components/AppHeader.vue'
import AppIcon from '@/components/AppIcon.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import i18n from '@/i18n'
import { useSettingsStore } from '@/stores/settings'
import { useTrashStore } from '@/stores/trash'
import { useProjectsStore } from '@/stores/projects'
import { useYarnsStore } from '@/stores/yarns'
import { useToolsStore } from '@/stores/tools'
import { hasPrice } from '@/utils/price-currency'
import { isPricedPattern } from '@/utils/pattern-price'
import { usePurchasesStore } from '@/stores/purchases'
import { usePatternsStore } from '@/stores/patterns'
import { useSnackbarStore } from '@/stores/snackbar'
import { TECHNIQUES } from '@/constants/status'
import { LANGUAGES } from '@/constants/languages'
import { CURRENCIES } from '@/constants/currencies'
import { currencySymbol } from '@/utils/units'
import { toCsv, downloadCsv } from '@/utils/csv'
import { yarnExportTable } from '@/utils/yarn-filter'
import { useSuppliersStore } from '@/stores/suppliers'
import { projectExportTable, patternExportTable, toolExportTable } from '@/utils/export-tables'
import SafFolderSection from '@/components/settings/SafFolderSection.vue'
import { KOFI_URL, GITHUB_ISSUES_URL, feedbackUrlFor } from '@/constants/app-links'
import { applyTheme, applyAccent, syncNativeChrome } from '@/theme/apply'
import { generatePalette, hueGradientCss, presetHuesFor } from '@/theme/palette'
import { useEffectiveTheme } from '@/theme/useEffectiveTheme'
import { ymdLocal } from '@/utils/time-periods'
import { useStartTour } from '@/composables/useStartTour'
import {
  isRowNotificationAvailable,
  checkRowNotificationPermission,
  requestRowNotificationPermission,
  openRowNotificationSettings,
  isBatteryOptimizationIgnored,
} from '@/native/row-notification'
import { verifyRowNotificationAuthorization } from '@/utils/row-notification-activation'
import { isKeepScreenOnAvailable } from '@/native/keep-awake'
import RowNotifOnboardingDialog from '@/components/RowNotifOnboardingDialog.vue'
import KeepScreenOnSwitchRow from '@/components/KeepScreenOnSwitchRow.vue'

const { t, locale } = useI18n()
const settings = useSettingsStore()
const { startTour } = useStartTour()

// Adresse du formulaire de retours pour la langue ACTIVE de l'interface, même mécanisme et
// même repli sur l'anglais que `GITHUB_ISSUES_URL`/`KOFI_URL` n'ont pas besoin (ils ne
// dépendent pas de la langue) mais que `websiteUrlFor`/`guideUrlFor`/`converterUrlFor` ont déjà
// ailleurs dans l'app.
const feedbackUrl = computed(() => feedbackUrlFor(locale.value))
const effectiveTheme = useEffectiveTheme()
const hueGradient = computed(() => hueGradientCss(effectiveTheme.value))
// Nuancier PAR THÈME (08/09) : la liste suit le thème effectif. Listes distinctes
// assumées : une teinte choisie absente de la liste du thème courant → aucune pastille
// allumée, le curseur la montre.
const presetHues = computed(() => presetHuesFor(effectiveTheme.value))
// Teinte AFFICHÉE (curseur du glissé, pastille active du nuancier) : le défaut dynamique
// tant que rien n'a été choisi, le choix explicite ensuite.
const hueDisplay = computed(() => settings.effectiveAccentHue(effectiveTheme.value))
function accentSwatchColor(hue) {
  return generatePalette(hue, effectiveTheme.value)['--brand']
}
function previewAccentHue(hue) {
  applyAccent(hue, effectiveTheme.value)
}
function setAccentHue(hue) {
  settings.saveAccentHue(hue)
  applyAccent(hue, effectiveTheme.value)
  syncNativeChrome(hue, effectiveTheme.value)
}
const trash = useTrashStore()
const projectsStore = useProjectsStore()
const yarnsStore = useYarnsStore()
const toolsStore = useToolsStore()
const purchasesStore = usePurchasesStore()
const suppliersStore = useSuppliersStore()
const patternsStore = usePatternsStore()
const snackbar = useSnackbarStore()

const firstName = ref(settings.firstName)
const technique = ref(settings.defaultTechnique)
const showTrash = ref(false)

// Notification du rang en cours (natif seulement) : `denied` = notifications coupées dans Android.
// `prompt` après une demande déjà faite = refus unique (Android redemandera) : une action
// relance la demande, sans quoi l'interrupteur resterait allumé sans rien produire.
// `batteryIgnoring` : l'exclusion des optimisations de batterie (spec 2026-10-01) —
// sans elle la notification s'afficherait pour ne plus marcher en arrière-plan.
const rowNotifAvailable = isRowNotificationAvailable()
const rowNotifPermission = ref('granted')
const batteryIgnoring = ref(true)
const rowNotifDenied = computed(() => settings.rowNotification && rowNotifPermission.value === 'denied')
const rowNotifAsk = computed(
  () => settings.rowNotification && rowNotifPermission.value === 'prompt' && settings.rowNotificationAsked,
)
// Ordre d'affichage des lignes d'état (la première vraie seule) : POST refusée, POST à
// demander, puis exemption d'arrière-plan manquante.
const rowNotifBattery = computed(
  () => settings.rowNotification && rowNotifPermission.value === 'granted' && !batteryIgnoring.value,
)
const onboardingOpen = ref(false)

let viewDisposed = false
let removeResume = null
async function refreshRowNotifState() {
  if (viewDisposed) return
  const state = await verifyRowNotificationAuthorization({
    checkPermission: checkRowNotificationPermission,
    checkBattery: isBatteryOptimizationIgnored,
  })
  if (viewDisposed) return
  rowNotifPermission.value = state.permission
  batteryIgnoring.value = state.battery.ignoring
}

onMounted(async () => {
  trash.load()
  if (rowNotifAvailable) await refreshRowNotifState()
})

// Retour au premier plan (souvent depuis les réglages Android ouverts par l'aide) : l'état
// des permissions est relu, l'aide ne reste pas affichée à tort.
if (rowNotifAvailable) {
  import('@capacitor/app')
    .then(({ App }) => App.addListener('resume', () => refreshRowNotifState().catch(() => {})))
    .then((handle) => {
      if (viewDisposed) Promise.resolve(handle?.remove?.()).catch(() => {})
      else removeResume = handle
    })
    .catch(() => {})
}
onBeforeUnmount(() => {
  viewDisposed = true
  Promise.resolve(removeResume?.remove?.()).catch(() => {})
  removeResume = null
})

let rowNotifBusy = false
async function toggleRowNotification() {
  if (rowNotifBusy) return
  rowNotifBusy = true
  try {
    await applyRowNotification()
  } finally {
    rowNotifBusy = false
  }
}
async function askRowNotification() {
  if (rowNotifBusy) return
  rowNotifBusy = true
  try {
    const state = await requestRowNotificationPermission()
    if (!viewDisposed) rowNotifPermission.value = state
  } finally {
    rowNotifBusy = false
  }
}
// L'activation ne s'écrit JAMAIS ici : la pop-up d'onboarding pilote le service
// (src/utils/row-notification-activation.js) et le réglage ne devient vrai qu'après les
// deux autorisations (spec 2026-10-01 : l'interrupteur de l'app ne ment jamais).
async function applyRowNotification() {
  const next = !settings.rowNotification
  if (!next) {
    await settings.saveRowNotification(false)
    return
  }
  onboardingOpen.value = true
}
// La pop-up ne se ferme pas elle-même : c'est au parent de basculer open (composant
// émetteur). Puis l'état effectif est relu pour les lignes d'aide.
async function onOnboardingAuthorized() {
  onboardingOpen.value = false
  await refreshRowNotifState()
}
async function onOnboardingDisabled() {
  onboardingOpen.value = false
  await refreshRowNotifState()
}

// Écran allumé pendant le suivi (natif seulement) : l'interrupteur est le composant
// partagé KeepScreenOnSwitchRow (Réglages + volet d'aide-mémoire du lecteur), qui écrit
// le réglage global lui-même ; le lecteur l'applique (useKeepScreenOn).
const keepScreenAvailable = isKeepScreenOnAvailable()

async function saveProfile() {
  await settings.saveProfile({ firstName: firstName.value, technique: technique.value })
  snackbar.show(t('settings.saved'))
}
async function setLocale(e) {
  const loc = e.target.value
  await settings.saveProfile({ locale: loc })
  i18n.global.locale.value = loc
}
function setTheme(v) {
  settings.saveTheme(v)
  // Fournisseur (T2, 31/08) : basculer clair/sombre fait SUIVRE la teinte par défaut
  // (rose/bleu) tant qu'aucun choix explicite n'a été fait — un choix explicite est un
  // nombre fixe et prime.
  applyTheme(v, (effective) => settings.effectiveAccentHue(effective))
}

// Premier jour de la semaine (11/08) : effet immédiat comme le thème ci-dessus, aucune
// confirmation nécessaire — ce réglage ne touche aucune donnée déjà écrite (contrairement à la
// devise, qui affiche un avertissement s'il existe déjà des prix).
function setWeekStart(v) {
  settings.saveWeekStart(v)
}

// Unités : effet immédiat, aucune donnée touchée — on ne change que des lunettes.
function setUnitSystem(v) {
  settings.saveUnits({ unitSystem: v })
}

// Devise : une devise est une ÉTIQUETTE, pas un taux de change. Changer de devise ne
// convertit AUCUN montant déjà saisi — on le dit explicitement, mais seulement si des prix
// existent (sinon l'avertissement inquiéterait pour rien).
const pendingCurrency = ref(null)
const currencyOptions = computed(() =>
  CURRENCIES.map((c) => ({ code: c, label: `${c} (${currencySymbol(c, settings.locale)})` })),
)
function hasAnyPrice() {
  return yarnsStore.yarns.some((y) => hasPrice(y.price))
    || toolsStore.tools.some((x) => hasPrice(x.price))
    || patternsStore.patterns.some(isPricedPattern)
}
async function onCurrencyChange(e) {
  const next = e.target.value
  if (next === settings.currency) return
  if (!yarnsStore.loaded) await yarnsStore.load()
  if (!toolsStore.loaded) await toolsStore.load()
  if (!patternsStore.loaded) await patternsStore.load()
  if (hasAnyPrice()) {
    pendingCurrency.value = next
    return
  }
  await settings.saveUnits({ currency: next })
}
async function confirmCurrency() {
  await settings.saveUnits({ currency: pendingCurrency.value })
  pendingCurrency.value = null
}
function cancelCurrency() {
  // Referme le dialogue ET remet le sélecteur sur la valeur réelle. Le 2e effet n'a PAS besoin
  // d'écriture DOM manuelle : `:value` est lié à settings.currency (jamais modifié tant qu'on
  // n'a pas confirmé), et Vue resynchronise déjà le <select> à CHAQUE rendu en comparant sa
  // valeur DOM réelle à la prop `value` (patchDOMProp dans @vue/runtime-dom) — pas seulement
  // quand la prop change depuis le rendu précédent. Vérifié par mutation : un reset manuel via
  // une ref serait un no-op mort. Cette ligne reste nécessaire pour
  // refermer le dialogue lui-même — sans elle, `pendingCurrency` resterait non nul et
  // ConfirmDialog ne se fermerait jamais.
  pendingCurrency.value = null
}

// --- Export tableur (CSV) ---
// Les en-têtes des trois tables passent par `t(...)` (clés `settings.export.*`), et non plus
// par un booléen anglais/français figé : avec 4 langues (allemand, espagnol en plus), ce
// booléen répondait toujours « non » pour les langues tierces et sortait des en-têtes en
// français quelle que soit la langue réelle de l'utilisatrice (passage multilingue, 29/07).
//
// Les trois tables sont désormais des fonctions PURES hors de cette vue — `yarnExportTable`
// (utils/yarn-filter.js), `projectExportTable` et `patternExportTable` (utils/export-tables.js,
// extraites à la revue finale, 29/07). Écrites en ligne ici, les deux dernières étaient
// hors de portée d'un test de module : 19 clés de traduction que rien ne vérifiait, alors
// qu'une clé mal orthographiée sort le chemin de clé brut en en-tête de colonne du tableur.
// La vue ne garde que ce qui lui revient : lire le store, nommer le fichier, le télécharger.
// Jour LOCAL : `toISOString()` datait le fichier de la veille pour toute
// exportation faite entre minuit et le décalage du fuseau — le nom du fichier contredisait alors
// la date affichée par l'app juste à côté.
const today = () => ymdLocal(new Date())

// Sur appareil, la feuille de partage sert de retour : aucun succès annoncé. Un appui pendant
// qu'elle s'ouvre est ignoré (le plugin refuserait le second partage).
let exporting = false
async function deliverCsv(name, head, rows) {
  if (exporting) return
  exporting = true
  try {
    if (await downloadCsv(`rowtine-${name}-${today()}.csv`, toCsv(head, rows))) snackbar.show(t('settings.exportDone'))
  } catch {
    snackbar.show(t('settings.exportFailed'))
  } finally {
    exporting = false
  }
}

async function exportYarns() {
  if (!yarnsStore.loaded) await yarnsStore.load()
  // `purchasesStore.forYarn` (les travaux sur le budget) : bain et date d'achat viennent
  // désormais du registre d'achats, plus des champs `yarn.bain`/`yarn.purchasedAt` (retirés
  // du formulaire auparavant) — sans ce branchement l'export sortirait ces deux
  // colonnes silencieusement vides pour toute laine créée depuis.
  if (!purchasesStore.loaded) await purchasesStore.load()
  if (!suppliersStore.loaded) await suppliersStore.load()
  // system/currency/locale explicites : l'export est un chemin séparé des
  // vues qui construit ses propres en-têtes — sans ce passage, il resterait silencieusement
  // en métrique/euro quels que soient les réglages réels de l'utilisatrice.
  const { head, rows } = yarnExportTable(yarnsStore.yarns, {
    t, system: settings.unitSystem, currency: settings.currency, locale: settings.locale,
    linesFor: purchasesStore.forYarn, suppliers: suppliersStore.suppliers,
  })
  await deliverCsv('stock', head, rows)
}

async function exportProjects() {
  if (!projectsStore.loaded) await projectsStore.load()
  const { head, rows } = projectExportTable(projectsStore.projects, { t })
  await deliverCsv('projets', head, rows)
}

async function exportPatterns() {
  if (!patternsStore.loaded) await patternsStore.load()
  const { head, rows } = patternExportTable(patternsStore.libraryPatterns, { t })
  await deliverCsv('patrons', head, rows)
}

async function exportTools() {
  // Chargés ensemble : le nom courant du fournisseur sort dans la colonne Boutique.
  await Promise.all([
    toolsStore.loaded ? null : toolsStore.load(),
    suppliersStore.loaded ? null : suppliersStore.load(),
  ])
  const { head, rows } = toolExportTable(toolsStore.tools, { t, locale: settings.locale, suppliers: suppliersStore.suppliers })
  await deliverCsv('outils', head, rows)
}

// Vider la corbeille est définitif (aucune annulation) : une confirmation avant d'effacer.
const confirmEmptyTrash = ref(false)
async function doEmptyTrash() {
  confirmEmptyTrash.value = false
  await trash.empty()
}

async function restoreTrash(id) {
  const result = await trash.restore(id)
  await Promise.all([projectsStore.load(), yarnsStore.load(), patternsStore.load()])
  if (result?.shortfalls?.length) snackbar.show(t('settings.restoreShortfall'))
}
// `deletedAt` est un INSTANT (`new Date().toISOString()`, stores/trash.js) : tronquer la chaîne
// donnerait le jour à Greenwich, pas le jour local — une suppression faite entre minuit et le
// décalage du fuseau s'affichait datée de la veille. C'est le piège documenté en tête de
// utils/date-format.js, et le même que celui déjà corrigé plus haut pour le nom du fichier CSV.
function fmtDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : ymdLocal(d)
}
</script>

<template>
<div>
  <AppHeader :title="t('nav.settings')" />
  <main class="screen">
    <!-- Profil -->
    <section class="block">
      <h2 class="block__title">{{ t('settings.profile') }}</h2>
      <label class="field-label" for="fn">{{ t('onboarding.firstName') }}</label>
      <input id="fn" v-model="firstName" class="input" :placeholder="t('onboarding.firstNamePlaceholder')" />
      <p class="field-label mt">{{ t('settings.defaultTechnique') }}</p>
      <div class="toggle">
        <button v-for="tech in TECHNIQUES" :key="tech" class="toggle__opt" :class="{ 'toggle__opt--on': technique === tech }" @click="technique = tech">
          {{ t(`technique.${tech}`) }}
        </button>
      </div>
      <button class="btn btn--primary btn--block mt" @click="saveProfile">{{ t('common.save') }}</button>
    </section>

    <!-- Apparence -->
    <section class="block">
      <h2 class="block__title">{{ t('settings.appearance') }}</h2>
      <div class="toggle">
        <button
          v-for="opt in ['system', 'light', 'dark']"
          :key="opt"
          class="toggle__opt"
          :class="{ 'toggle__opt--on': settings.theme === opt }"
          :data-test="`theme-${opt}`"
          @click="setTheme(opt)"
        >
          {{ t(`theme.${opt}`) }}
        </button>
      </div>
    </section>

    <!-- Couleur d'ambiance : nuancier + barre de teinte continue -->
    <section class="block">
      <h2 class="block__title">{{ t('accent.label') }}</h2>
      <div class="accent-swatches">
        <button
          v-for="hue in presetHues"
          :key="hue"
          type="button"
          class="accent-swatch"
          :class="{ 'accent-swatch--on': hueDisplay === hue }"
          :style="{ background: accentSwatchColor(hue) }"
          :aria-label="t('accent.preset', { hue })"
          :aria-pressed="hueDisplay === hue"
          @click="setAccentHue(hue)"
        ></button>
      </div>
      <input
        class="accent-hue"
        type="range"
        min="0"
        max="359"
        step="1"
        :value="hueDisplay"
        :style="{ backgroundImage: hueGradient }"
        :aria-label="t('accent.custom')"
        @input="previewAccentHue(Number($event.target.value))"
        @change="setAccentHue(Number($event.target.value))"
      />
    </section>

    <!-- Premier jour de la semaine (11/08) — deux choix seulement (lundi/dimanche) :
         les sept jours dans un contrôle à 360 px reproduirait le piège de débordement déjà
         mesuré deux fois sur ce projet (sélecteurs de période/technique de l'écran
         Statistiques), et un premier jour autre que lundi/dimanche casserait la lecture « quel
         jour de semaine suis-je la plus assidue » que la grille calendaire existe pour servir.
         Portée : la grille calendaire, les sept barres par jour de semaine et le total
         hebdomadaire de l'Accueil (§stats + §home). -->
    <section class="block">
      <h2 class="block__title">{{ t('settings.weekStart') }}</h2>
      <div class="toggle">
        <button
          v-for="opt in [1, 0]"
          :key="opt"
          class="toggle__opt"
          :class="{ 'toggle__opt--on': settings.weekStart === opt }"
          :data-test="`weekstart-${opt}`"
          @click="setWeekStart(opt)"
        >
          {{ opt === 1 ? t('weekStart.monday') : t('weekStart.sunday') }}
        </button>
      </div>
    </section>

    <!-- Rang en cours dans les notifications : seulement dans l'APK (le plugin natif n'existe pas
         sur le web). Interrupteur `role="switch"` nommé par le titre du bloc. -->
    <section v-if="rowNotifAvailable" class="block">
      <div class="switch-row">
        <h2 id="row-notif-title" class="block__title switch-row__title">{{ t('rowNotif.setting') }}</h2>
        <button
          type="button"
          class="switch"
          :class="{ 'switch--on': settings.rowNotification }"
          role="switch"
          :aria-checked="settings.rowNotification ? 'true' : 'false'"
          aria-labelledby="row-notif-title"
          data-test="row-notif-switch"
          @click="toggleRowNotification"
        >
          <span class="switch__thumb"></span>
        </button>
      </div>
      <p class="muted small">{{ t('rowNotif.settingHint') }}</p>
      <button
        v-if="rowNotifAsk"
        type="button"
        class="row-notif-action small"
        data-test="row-notif-ask"
        @click="askRowNotification"
      >
        {{ t('rowNotif.settingAsk') }}
      </button>
      <button
        v-if="rowNotifBattery"
        type="button"
        class="row-notif-action small"
        data-test="row-notif-battery"
        @click="onboardingOpen = true"
      >
        {{ t('rowNotif.settingBattery') }}
      </button>
      <button
        v-if="rowNotifDenied"
        type="button"
        class="row-notif-action small"
        data-test="row-notif-denied"
        @click="openRowNotificationSettings"
      >
        {{ t('rowNotif.settingDenied') }}
      </button>
    </section>

    <!-- Écran allumé pendant le suivi d'un projet : seulement dans l'APK. La rangée
         interrupteur est le composant partagé avec le volet d'aide-mémoire du lecteur
         (spec 2026-10-01) : un seul réglage global, deux endroits qui l'écrivent. -->
    <section v-if="keepScreenAvailable" class="block">
      <KeepScreenOnSwitchRow heading-id="keep-screen-title" />
      <p class="muted small mt">{{ t('settings.keepScreenOnHint') }}</p>
    </section>

    <!-- Langue -->
    <section class="block">
      <h2 class="block__title" id="language-title">{{ t('settings.language') }}</h2>
      <!-- Liste déroulante (retour ergonomie device, 29/07) : remplace la bascule à 4 boutons
           (cf. commentaire détaillé dans OnboardingView.vue, même motif que le sélecteur de
           devise ci-dessous). Libellés non traduits, cf. LANGUAGES (chacun reste dans SA
           langue). -->
      <!-- `aria-labelledby` vers le titre du bloc, et non un `<label>` comme pour la devise :
           ce bloc ne contient QUE ce select, le h2 « Langue » EST donc son libellé visible,
           un second libellé ferait doublon à l'écran. Choix volontairement différent de la
           devise (bloc à plusieurs contrôles → `<label for>` nécessaire là-bas) et de
           OnboardingView (pas de h2 par champ → `<label for>` seul disponible) : chaque
           select garde un nom accessible dérivé de son texte visible, par le mécanisme que
           le balisage environnant permet. Sans ce lien le select n'a AUCUN nom accessible
           (violation axe `select-name`, critical) — gardé par
           `tests/e2e/a11y-select-name.spec.js`. -->
      <select
        id="language"
        class="input"
        data-test="language-select"
        aria-labelledby="language-title"
        :value="settings.locale"
        @change="setLocale"
      >
        <option v-for="l in LANGUAGES" :key="l.code" :value="l.code">{{ l.label }}</option>
      </select>
    </section>

    <!-- Unités et devise (25/07) -->
    <section class="block">
      <h2 class="block__title">{{ t('settings.unitsAndCurrency') }}</h2>
      <div class="toggle">
        <button
          class="toggle__opt"
          :class="{ 'toggle__opt--on': settings.unitSystem === 'metric' }"
          data-test="units-metric"
          @click="setUnitSystem('metric')"
        >
          {{ t('settings.unitsMetric') }}
        </button>
        <button
          class="toggle__opt"
          :class="{ 'toggle__opt--on': settings.unitSystem === 'imperial' }"
          data-test="units-imperial"
          @click="setUnitSystem('imperial')"
        >
          {{ t('settings.unitsImperial') }}
        </button>
      </div>

      <label class="field-label mt2" for="currency">{{ t('settings.currencyLabel') }}</label>
      <select
        id="currency"
        class="input"
        data-test="currency-select"
        :value="settings.currency"
        @change="onCurrencyChange"
      >
        <option v-for="o in currencyOptions" :key="o.code" :value="o.code">{{ o.label }}</option>
      </select>
    </section>

    <!-- Données -->
    <section class="block">
      <h2 class="block__title">{{ t('settings.data') }}</h2>
      <p class="muted small">{{ t('settings.dataHint') }}</p>

      <p class="field-label mt">{{ t('settings.exportCsv') }}</p>
      <div class="exports">
        <button class="btn" @click="exportYarns">{{ t('nav.stash') }}</button>
        <button class="btn" @click="exportProjects">{{ t('settings.exportProjects') }}</button>
        <button class="btn" @click="exportPatterns">{{ t('nav.library') }}</button>
        <button class="btn" data-test="export-tools" @click="exportTools">{{ t('nav.tools') }}</button>
      </div>

      <button class="trash-toggle mt2" @click="showTrash = !showTrash">
        <AppIcon name="trash" :size="17" />
        {{ t('settings.trash') }} ({{ trash.items.length }})
      </button>
      <div v-if="showTrash" class="trash">
        <div v-for="it in trash.items" :key="it.id" class="trash-row">
          <span>{{ it.name || t(`settings.types.${it.type}`) }} <span class="muted small">· {{ fmtDate(it.deletedAt) }}</span></span>
          <button class="link" @click="restoreTrash(it.id)">{{ t('settings.restoreItem') }}</button>
        </div>
        <p v-if="!trash.items.length" class="muted small">{{ t('settings.trashEmpty') }}</p>
        <button v-if="trash.items.length" class="btn btn--block mt2 danger" @click="confirmEmptyTrash = true">{{ t('settings.emptyTrash') }}</button>
      </div>
    </section>

    <!-- Dossier de sauvegarde (SAF) — mode nominal : la sauvegarde
         écrit en continu (débouncée sur mutation), plus de boutons explicites
         « Sauvegarder »/« Restaurer ». Le composant affiche lui-même l'état de
         synchro (dernière sauvegarde, « Synchroniser maintenant » en secours). -->
    <SafFolderSection />

    <!-- Aide (lot « visite guidée », 23/09/2026) : relance à la demande de la visite
         guidée du lecteur, sur le projet d'exemple retrouvé ou recréé au besoin par
         `useStartTour`. Bouton SECONDAIRE (`btn btn--block`, jamais
         `btn--primary`) : cf. tests/e2e/settings-single-primary.spec.js, un seul bouton
         plein par écran (déjà pris par « Enregistrer » dans le bloc Profil). -->
    <section class="block">
      <h2 class="block__title">{{ t('settings.help.title') }}</h2>
      <button class="btn btn--block" data-test="replay-tour" @click="startTour">
        {{ t('settings.help.replayTour') }}
      </button>
      <p class="muted small mt2">{{ t('settings.help.replayTourHint') }}</p>
    </section>

    <!-- Contribuer -->
    <section class="block">
      <h2 class="block__title">{{ t('settings.contribute') }}</h2>
      <!-- « Donner ton avis » (chantier retours utilisatrices, 11/10/2026) : EN TÊTE du bloc,
           avant « Suggérer une amélioration », parce qu'elle ne demande ni compte ni dépôt
           connu de l'utilisatrice — c'est la porte la plus large des trois. Ouvre le
           formulaire du site, préremplie par `feedbackUrlFor` (langue active, `source=app`,
           version). `target`/`rel` comme les deux rangées voisines : Capacitor voit un hôte
           étranger à l'app et ouvre le navigateur système. -->
      <a
        class="link-row"
        data-test="settings-link-feedback"
        :href="feedbackUrl"
        target="_blank"
        rel="noopener"
      >
        {{ t('settings.feedback') }}
      </a>
      <!-- « Suggérer une amélioration » mène aux TICKETS du dépôt public depuis le 10/08/2026
           (décision produit). Elle ouvrait jusque-là le client mail, comme « Nous contacter »
           (À propos) — les deux menaient au même endroit, ce qui n'aidait personne.
           POURQUOI ICI ET PAS SUR « NOUS CONTACTER » : mesuré sur un Pixel 7 le 10/08, ouvrir un
           lien github.com sur un téléphone où l'app GitHub est installée affiche
           « Sign in to GitHub.com » — écrire un ticket exige un compte, et même la simple
           consultation passe par cet écran. Cette rangée-ci s'adresse à quelqu'un qui propose
           une amélioration, donc plus susceptible d'en avoir un ; « Nous contacter » garde le
           mail, seule porte qui ne demande rien à une tricoteuse qui ne code pas.
           ⚠️ `curl` recevait pourtant la page publique en 200 : la vérification en ligne de
           commande ne voit PAS ce que voit l'appareil. C'est l'essai sur device qui a tranché.
           `target`/`rel` comme la rangée Ko-fi ci-dessous : sur Android, Capacitor voit un hôte
           étranger à l'app et ouvre le navigateur système (la page de l'app n'est jamais
           remplacée) ; côté web, `rel` coupe l'accès `window.opener`.
           Plus de `v-if` : l'adresse est une constante non vide. -->
      <a
        class="link-row"
        data-test="settings-link-suggest"
        :href="GITHUB_ISSUES_URL"
        target="_blank"
        rel="noopener"
      >
        {{ t('settings.suggest') }}
      </a>
      <!-- Don « offrez-moi un café » : page Ko-fi ouverte le 05/08, adresse dans
           src/constants/app-links.js (avec la note sur la politique Play). Sur Android,
           `target="_blank"` n'ouvre pas d'onglet — Capacitor n'active pas les fenêtres
           multiples — mais `Bridge.launchIntent` voit un hôte étranger à l'app et lance le
           navigateur système ; la page de l'app n'est donc jamais remplacée. `target`/`rel`
           restent utiles côté web (aperçu navigateur) et coupent l'accès `window.opener`. -->
      <a
        class="link-row link-row--icon"
        data-test="settings-link-support"
        :href="KOFI_URL"
        target="_blank"
        rel="noopener"
      >
        <AppIcon name="kofiCup" :size="16" />
        {{ t('settings.support') }}
      </a>
    </section>

    <!-- Onboarding de la notification (spec 2026-10-01) : ouvert par la bascule du bloc
         ci-dessus ou par la ligne d'état « autorisation retirée ». Il pilote le service
         d'activation ; ici on se contente de relire l'état effectif à chaque issue. -->
    <RowNotifOnboardingDialog :open="onboardingOpen" @authorized="onOnboardingAuthorized" @disabled="onOnboardingDisabled" />
    <ConfirmDialog
      :open="pendingCurrency !== null"
      :title="t('settings.currencyChangeTitle')"
      :message="t('settings.currencyChangeMessage', { currency: pendingCurrency || '' })"
      :confirm-label="t('settings.currencyChangeConfirm')"
      :cancel-label="t('common.cancel')"
      @confirm="confirmCurrency"
      @cancel="cancelCurrency"
    />
    <ConfirmDialog
      :open="confirmEmptyTrash"
      :title="t('settings.emptyTrashTitle')"
      :message="t('settings.emptyTrashMessage')"
      :confirm-label="t('settings.emptyTrash')"
      :cancel-label="t('common.cancel')"
      danger
      @confirm="doEmptyTrash"
      @cancel="confirmEmptyTrash = false"
    />
  </main>
</div>
</template>

<style scoped>
.block { background: var(--tile); border: 1px solid var(--line); border-radius: var(--r-md); padding: var(--sp-4); margin-bottom: var(--sp-4); box-shadow: var(--clay-sm); }
.block__title { font-size: 17px; margin-bottom: var(--sp-3); }
.mt { margin-top: var(--sp-3); }
.mt2 { margin-top: var(--sp-2); }
.small { font-size: 12.5px; }
.exports { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-1); }
.exports .btn { width: 100%; min-width: 0; }
.muted { color: var(--ink-55); }
.toggle { display: flex; gap: var(--sp-2); background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-pill); padding: 4px; }
.toggle__opt { flex: 1; border: none; background: transparent; color: var(--ink-55); font-weight: 600; padding: 9px; border-radius: var(--r-pill); }
/* fond --sage : solide, ne suit PAS la teinte → texte clair statique --on-solid (jamais
   le --on-accent flippant de la bande chaude claire) */
.toggle__opt--on { background: var(--sage); color: var(--on-solid); }
.switch-row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); margin-bottom: var(--sp-2); }
.switch-row__title { margin-bottom: 0; }
.switch { flex: none; position: relative; overflow: visible; width: 48px; height: 28px; border-radius: var(--r-pill); border: 1px solid var(--line); background: var(--bg); padding: 0; }
.switch::after { content: ''; position: absolute; inset: -10px -4px; } /* zone tactile 48px, aspect inchangé */
.switch__thumb { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: var(--ink-55); transition: transform 0.15s; }
.switch--on { background: var(--sage); border-color: var(--sage); }
.switch--on .switch__thumb { transform: translateX(20px); background: var(--on-solid); }
.row-notif-action { display: block; margin-top: var(--sp-2); padding: 0; border: none; background: transparent; color: var(--ink); text-align: left; text-decoration: underline; }
.accent-swatches { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-bottom: var(--sp-3); }
.accent-swatch { width: 36px; height: 36px; border-radius: 50%; border: 2px solid var(--line); padding: 0; cursor: pointer; }
.accent-swatch--on { border-color: var(--ink); box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--ink); }
/* Barre de teinte : vrai <input type=range> habillé en dégradé — même convention que
   .cpick__hue (ColorPickerDialog.vue) : natif = clavier accessible gratuitement. */
.accent-hue { width: 100%; height: 32px; -webkit-appearance: none; appearance: none; border-radius: var(--r-pill); }
.accent-hue::-webkit-slider-thumb { -webkit-appearance: none; width: 24px; height: 24px; border-radius: 50%; background: #fff; border: 2px solid var(--ink); box-shadow: var(--clay-sm); }
.trash-toggle { display: flex; align-items: center; gap: var(--sp-2); width: 100%; text-align: left; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font-weight: 600; padding: 11px 13px; border-radius: var(--r-sm); }
.trash { margin-top: var(--sp-2); }
.trash-row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); padding: 10px 0; border-bottom: 1px solid var(--line-soft); font-size: 14px; }
.link { border: none; background: transparent; color: var(--brand-deep); font-weight: 600; }
.danger { color: var(--danger); }
.link-row { display: block; padding: 11px 0; color: var(--brand-deep); font-weight: 600; text-decoration: none; border-bottom: 1px solid var(--line-soft); }
.link-row--icon { display: flex; align-items: center; gap: var(--sp-2); }
</style>
