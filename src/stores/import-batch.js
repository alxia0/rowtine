// BILAN DU DERNIER IMPORT MULTIPLE (lot 1.5.2), le temps des allers-retours vers les fiches.
//
// L'écran du lot (PdfBatchImportView.vue) ouvre la fiche d'un patron importé par `push` : il est
// démonté, puis remonté au retour. Sans ce relais, le bilan mourait avec lui et les accès aux
// autres patrons du lot disparaissaient au premier détour. Même famille qu'`import-success`
// (bloc de réussite de l'import unique) ; effacé dès qu'un nouveau lot démarre.
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useImportBatchStore = defineStore('import-batch', () => {
  const items = ref([])
  const chosen = ref(0) // nombre de fichiers choisis (plafond compris)
  const dropped = ref(0) // fichiers laissés au-delà du plafond

  // Numéro du lot en cours : seul le dernier lot démarré écrit le bilan (cf. PdfBatchImportView).
  const runId = ref(0)
  function newRun() {
    runId.value++
    return runId.value
  }

  function set(list, chosenCount, droppedCount) {
    items.value = Array.isArray(list) ? list : []
    chosen.value = chosenCount || 0
    dropped.value = droppedCount || 0
  }
  function clear() {
    set([], 0, 0)
  }

  return { items, chosen, dropped, runId, newRun, set, clear }
})
