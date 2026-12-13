// Relais transitoire des avertissements d'un import PDF réussi vers la
// fiche patron. Depuis ce lot, la conversion réussie navigue DIRECTEMENT
// sur `pattern` (plus d'écran de revue post-conversion) : ce store est le seul endroit
// où les warnings survivent le temps du saut d'écran, pour être affichés en bandeau
// persistant sur PatternView (jamais en snackbar, qui disparaîtrait seule — cf. règle
// « jamais perdre d'info »).
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useImportReportStore = defineStore('import-report', () => {
  // Une entrée PAR PATRON, clé = id en chaîne (import multiple, lot 1.5.2) : un lot enregistre
  // plusieurs patrons d'affilée, et chacun doit retrouver SES avertissements à l'ouverture de
  // sa fiche, comme après un import unique. Une case unique gardait seulement le dernier.
  const entries = ref({})
  // Vue « dernier enregistré », gardée pour la lecture directe (tests, outils de mise au point).
  const patternId = ref(null)
  const warnings = ref([])
  // Qualité d'import faible (confidence.global < 50, cf. LocalPdfImportView)
  // transportée au même titre que les warnings, jusqu'au bandeau de PatternView.
  const lowConfidence = ref(false)

  // Appelé à l'enregistrement d'un patron importé (import unique ou lot).
  function set(id, w, low = false) {
    const entry = { warnings: Array.isArray(w) ? w : [], lowConfidence: !!low }
    entries.value = { ...entries.value, [String(id)]: entry }
    patternId.value = id
    warnings.value = entry.warnings
    lowConfidence.value = entry.lowConfidence
  }

  // Appelé par PatternView au montage. Ne renvoie (et ne retire) QUE l'entrée du patron
  // affiché : les autres restent en place, elles concernent des patrons pas encore visités,
  // les vider ici les perdrait pour de bon. Comparaison en chaîne : route.params.id est une
  // chaîne, l'id sauvegardé est un nombre (IndexedDB).
  function consume(id) {
    const key = String(id)
    const entry = entries.value[key]
    if (!entry) return { warnings: [], lowConfidence: false }
    const { [key]: _gone, ...rest } = entries.value
    entries.value = rest
    if (patternId.value != null && String(patternId.value) === key) {
      patternId.value = null
      warnings.value = []
      lowConfidence.value = false
    }
    return { warnings: entry.warnings, lowConfidence: entry.lowConfidence }
  }

  return { entries, patternId, warnings, lowConfidence, set, consume }
})
