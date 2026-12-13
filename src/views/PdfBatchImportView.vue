<script setup>
// IMPORT MULTIPLE DE PATRONS PDF (lot 1.5.2, intent du 2026-11-19).
//
// Écran à part, et pas une branche de LocalPdfImportView : le parcours à un seul fichier reste
// exactement celui d'avant. La Bibliothèque n'arrive ici que si PLUSIEURS PDF sont choisis
// (cf. LibraryView.onImportFile). Toute la décision (un fichier à la fois, ordre, plafond, sort
// de chaque fichier, garde import↔synchro) vit dans la file pure `utils/import-queue.js` ; cet
// écran branche le moteur et l'enregistrement, puis affiche l'avancement et le bilan.
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import AppHeader from '@/components/AppHeader.vue'
import AppIcon from '@/components/AppIcon.vue'
import ImportProgress from '@/components/ImportProgress.vue'
import { usePatternsStore } from '@/stores/patterns'
import { parsePdfLocally } from '@/utils/pdf-import'
import { sniffFile } from '@/utils/import-kind'
import { useImportProgress } from '@/composables/useImportProgress'
import { useImportHandoff } from '@/stores/import-handoff'
import { useImportReportStore } from '@/stores/import-report'
import { useImportBatchStore } from '@/stores/import-batch'
import { beginImport, endImport } from '@/backup/import-guard'
import { isSyncRunning, whenSyncIdle } from '@/backup/patron-md-sync'
import { BATCH_REASON, BATCH_STATUS, MAX_BATCH_FILES, capBatch, runImportQueue } from '@/utils/import-queue'

const router = useRouter()
const { t } = useI18n()
const patternsStore = usePatternsStore()
const handoff = useImportHandoff()
const importReport = useImportReportStore()
const batch = useImportBatchStore()
const progress = useImportProgress()

const running = ref(false)
const waitingSync = ref(false)
const saving = ref(false) // écriture en base en vol : le bouton d'arrêt se masque (cf. import unique)
const index = ref(0) // rang (1..total) du fichier en cours
const total = ref(0)
const currentName = ref('')
const liveItems = ref([])
let cancelled = false
// Fichiers retenus et fichiers au-delà du plafond, dans l'ordre : servent au bilan immédiat d'un arrêt.
let pendingNames = []
let droppedNames = []

const items = computed(() => (running.value ? liveItems.value : batch.items))
const importedCount = computed(() => batch.items.filter((it) => it.status === BATCH_STATUS.IMPORTED).length)
const done = computed(() => !running.value && batch.items.length > 0)

async function start(files) {
  const { kept, dropped } = capBatch(files)
  // Jeton de lot, tenu par le magasin (partagé entre montages) : un lot arrêté en quittant
  // l'écran, dont l'analyse finit plus tard, ne doit pas écrire dans le bilan d'un lot démarré
  // entre-temps sur un autre montage de cet écran.
  const token = batch.newRun()
  const mine = () => batch.runId === token
  batch.clear()
  cancelled = false
  liveItems.value = []
  pendingNames = kept.map((f) => String(f?.name || ''))
  droppedNames = dropped.map((f) => String(f?.name || ''))
  total.value = kept.length
  index.value = 0
  running.value = true
  // Plafond annoncé DÈS le départ, pas seulement au bilan.
  batch.set([], files.length, dropped.length)
  let result
  try {
    result = await runImportQueue(files, {
      analyze: async (file) => {
        progress.begin('local', file.size || 0)
        try {
          return await parsePdfLocally(file, { onProgress: (e) => progress.report(e) })
        } finally {
          progress.end()
        }
      },
      save: async (pattern, warnings, low) => {
        saving.value = true
        try {
          const id = await patternsStore.add(pattern)
          // Mêmes avertissements que l'import unique : bandeau sur la fiche du patron.
          importReport.set(id, warnings, low)
          return id
        } finally {
          saving.value = false
        }
      },
      sniff: sniffFile,
      waitIdle: async () => {
        if (!isSyncRunning()) return
        waitingSync.value = true
        await whenSyncIdle()
        waitingSync.value = false
      },
      beginGuard: beginImport,
      endGuard: endImport,
      isCancelled: () => cancelled || !mine(),
      onStart: (i, n, file) => {
        if (!mine()) return
        index.value = i + 1
        total.value = n
        currentName.value = String(file?.name || '')
      },
      onItem: (item) => {
        if (!mine()) return
        liveItems.value = [...liveItems.value, item]
      },
    })
  } catch {
    // Seule l'attente de synchro peut lever ici ; la garde est déjà levée par la file.
    result = { items: liveItems.value, dropped: dropped.length }
  }
  if (!mine()) return
  // Le bilan de la file fait foi, y compris après un arrêt (il remplace le bilan immédiat).
  batch.set(result.items, files.length, result.dropped)
  running.value = false
  waitingSync.value = false
}

// Arrêt entre deux fichiers : le fichier en cours finit son analyse en arrière-plan (le moteur
// n'est pas annulable) mais son résultat est ignoré, comme l'interruption de l'import unique ;
// les suivants ne sont pas analysés. Le bilan s'affiche tout de suite.
function stop() {
  if (!running.value || cancelled) return
  cancelled = true
  const doneItems = liveItems.value
  const rest = pendingNames.slice(doneItems.length).map((fileName) => ({
    fileName,
    status: BATCH_STATUS.NOT_PROCESSED,
    reason: BATCH_REASON.CANCELLED,
  }))
  const overItems = droppedNames.map((fileName) => ({
    fileName,
    status: BATCH_STATUS.NOT_PROCESSED,
    reason: BATCH_REASON.OVER_LIMIT,
  }))
  batch.set([...doneItems, ...rest, ...overItems], batch.chosen, batch.dropped)
  running.value = false
  waitingSync.value = false
  progress.reset()
}

function lineText(item) {
  if (item.status === BATCH_STATUS.IMPORTED) return t('importBatch.line.imported')
  if (item.status === BATCH_STATUS.FAILED) return t('importBatch.line.failed')
  const key = `importBatch.line.${item.reason}`
  const known = ['scanned', 'notPattern', 'multiPattern', 'columns', BATCH_REASON.NOT_PDF, BATCH_REASON.CANCELLED, BATCH_REASON.OVER_LIMIT]
  if (known.includes(item.reason)) return t(key, { max: MAX_BATCH_FILES })
  return t(item.status === BATCH_STATUS.PAUSED ? 'importBatch.line.paused' : 'importBatch.line.rejected')
}

function iconFor(item) {
  if (item.status === BATCH_STATUS.IMPORTED) return 'check'
  if (item.status === BATCH_STATUS.PAUSED) return 'pause'
  if (item.status === BATCH_STATUS.NOT_PROCESSED) return 'minus'
  return 'warning'
}

// `push` (pas `replace`) : le retour depuis la fiche ramène sur ce bilan, pour ouvrir le suivant.
function openPattern(id) {
  router.push({ name: 'pattern', params: { id } })
}

function backToLibrary() {
  router.replace({ name: 'library' })
}

onMounted(() => {
  const files = handoff.takeBatch()
  if (files?.length) {
    start(files)
    return
  }
  // Retour depuis une fiche : le bilan est restitué tel quel (store import-batch). Rien à
  // montrer : on ne reste pas sur un écran vide.
  if (!batch.items.length) router.replace({ name: 'library' })
})

// Quitter l'écran pendant le lot arrête la suite (même règle que le bouton d'arrêt).
onUnmounted(() => {
  if (running.value) stop()
})
</script>

<template>
<div>
  <AppHeader :title="t('importBatch.title')" back />
  <main class="screen">
    <p v-if="running" class="lead">{{ t('importBatch.lead') }}</p>

    <p v-if="batch.dropped > 0" class="over" role="status" data-test="batch-over-limit">
      <AppIcon name="warning" :size="15" />
      {{ t('importBatch.overLimit', { chosen: batch.chosen, max: MAX_BATCH_FILES }) }}
    </p>

    <template v-if="running">
      <p v-if="waitingSync" class="lead">{{ t('importLocal.waitingSync') }}</p>
      <div v-else-if="index > 0" class="now" data-test="batch-now">
        <p class="now__count">{{ t('importBatch.progress', { n: index, total }) }}</p>
        <p class="now__file">{{ currentName }}</p>
      </div>
      <ImportProgress
        v-if="!waitingSync && index > 0"
        :pct="progress.pct.value"
        :label-key="progress.labelKey.value"
        :elapsed-sec="progress.elapsedSec.value"
        :page="progress.page.value"
        :total="progress.total.value"
      />
      <button v-if="!saving" type="button" class="btn btn--block mt2" data-test="batch-stop" @click="stop">
        <AppIcon name="close" :size="18" /> {{ t('importBatch.cancel') }}
      </button>
    </template>

    <section v-if="done" class="sum" data-test="batch-summary">
      <h2 class="sum__title">{{ t('importBatch.doneTitle') }}</h2>
      <p class="sum__count">{{ t('importBatch.doneCount', { n: importedCount, total: batch.chosen }, importedCount) }}</p>
      <!-- Même rappel que l'import unique : un patron importé se relit (aucune relecture forcée). -->
      <div v-if="importedCount > 0" class="caveat">
        <span class="caveat__badge"><AppIcon name="warning" :size="15" /></span>
        <div>
          <h3 class="caveat__title">{{ t('importLocal.caveatTitle') }}</h3>
          <p class="caveat__text">{{ t('importLocal.caveatBody') }}</p>
        </div>
      </div>
    </section>

    <ul v-if="items.length" class="files" :aria-label="t('importBatch.filesLabel')" data-test="batch-files">
      <li v-for="(item, i) in items" :key="i" class="file" :class="`file--${item.status}`" :data-status="item.status">
        <span class="file__icon"><AppIcon :name="iconFor(item)" :size="16" /></span>
        <div class="file__body">
          <p class="file__name">{{ item.fileName }}</p>
          <p class="file__line">
            {{ lineText(item) }}<template v-if="item.status === BATCH_STATUS.IMPORTED && item.patternName"> · « {{ item.patternName }} »</template>
          </p>
          <p v-if="item.status === BATCH_STATUS.IMPORTED && item.warnCount > 0" class="file__warn">
            {{ t('importLocal.warnings', { n: item.warnCount }) }}
          </p>
          <button
            v-if="done && item.status === BATCH_STATUS.IMPORTED && item.patternId != null"
            type="button"
            class="btn btn--block file__open"
            data-test="batch-open"
            @click="openPattern(item.patternId)"
          >
            {{ t('importBatch.openPattern') }}
          </button>
        </div>
      </li>
    </ul>

    <button v-if="done" type="button" class="btn btn--primary btn--block mt3" @click="backToLibrary">
      {{ t('importBatch.backLibrary') }}
    </button>
  </main>
</div>
</template>

<style scoped>
.lead { color: var(--ink-70); font-size: 14px; margin-bottom: var(--sp-4); }
.mt2 { margin-top: var(--sp-2); }
.mt3 { margin-top: var(--sp-4); }
.over { display: flex; gap: var(--sp-2); align-items: flex-start; color: var(--warning); font-size: 13.5px; margin: 0 0 var(--sp-4); }
.over :deep(svg) { flex-shrink: 0; margin-top: 2px; }
.now { margin-bottom: var(--sp-3); }
.now__count { font-family: var(--font-display); font-weight: 700; font-size: 18px; color: var(--ink); margin: 0; }
.now__file { font-size: 14px; color: var(--ink-70); margin: 2px 0 0; overflow-wrap: anywhere; }
.sum { margin-bottom: var(--sp-4); }
.sum__title { font-family: var(--font-display); font-weight: 700; font-size: 18px; color: var(--ink); margin: 0 0 var(--sp-1); }
.sum__count { font-size: 14px; color: var(--ink-70); margin: 0 0 var(--sp-3); }
.caveat { display: flex; gap: var(--sp-3); align-items: flex-start; background: color-mix(in srgb, var(--warning) 12%, var(--tile)); border: 1px solid var(--warning); border-radius: var(--r-lg); padding: var(--sp-3) var(--sp-4); color: var(--warning); }
.caveat__badge { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: var(--r-pill); flex-shrink: 0; background: var(--warning); color: var(--on-solid); }
.caveat__title { font-family: var(--font-display); font-weight: 700; font-size: 15px; margin: 0 0 2px; }
.caveat__text { font-size: 13.5px; line-height: 1.45; color: var(--ink-70); margin: 0; }
.files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
/* Pendant l'import, la liste des fichiers suit directement « Arrêter l'import » : sans cette marge
   le bouton touchait la première carte (vu sur le Huawei, 30/11). */
.btn + .files { margin-top: var(--sp-4); }
.file { display: flex; gap: var(--sp-3); align-items: flex-start; background: var(--tile); border: 1px solid var(--line); border-radius: var(--r-md); padding: var(--sp-3); }
.file__icon { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: var(--r-pill); flex-shrink: 0; background: var(--surface); color: var(--ink-70); }
.file--imported .file__icon { background: var(--sage); color: var(--on-solid); }
.file--rejected .file__icon,
.file--failed .file__icon,
.file--paused .file__icon { background: var(--warning); color: var(--on-solid); }
.file__body { flex: 1; min-width: 0; }
.file__name { font-weight: 600; font-size: 14px; color: var(--ink); margin: 0; overflow-wrap: anywhere; }
.file__line { font-size: 13.5px; color: var(--ink-70); margin: 2px 0 0; overflow-wrap: anywhere; }
.file__warn { font-size: 13px; font-weight: 600; color: var(--ink-70); margin: 2px 0 0; }
.file__open { margin-top: var(--sp-2); }
</style>
