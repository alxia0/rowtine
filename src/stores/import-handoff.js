// Relais de fichier PDF entre l'écran Bibliothèque (où l'utilisateur choisit le fichier,
// geste nécessaire pour ouvrir le sélecteur natif) et l'écran de progression d'import.
// take() renvoie le fichier ET l'efface : jamais de fichier périmé réutilisé au montage.
// Même règle pour un lot de fichiers (setBatch / takeBatch).
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useImportHandoff = defineStore('import-handoff', () => {
  const pendingFile = ref(null)

  function set(file) {
    pendingFile.value = file || null
  }
  function take() {
    const f = pendingFile.value
    pendingFile.value = null
    return f
  }

  // Import multiple (lot 1.5.2) : un lot de PDF passe par une case À PART, jamais par `set` /
  // `take`, pour que le parcours à un seul fichier reste exactement celui d'avant.
  const pendingBatch = ref(null)
  function setBatch(files) {
    const list = Array.from(files || [])
    pendingBatch.value = list.length ? list : null
  }
  function takeBatch() {
    const list = pendingBatch.value
    pendingBatch.value = null
    return list
  }

  return { pendingFile, set, take, pendingBatch, setBatch, takeBatch }
})
