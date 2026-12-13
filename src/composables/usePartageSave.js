// Enregistrer sur le téléphone (badge, photos d'un projet) : l'écran qui le demande passe ici
// ses images, ce composable les envoie dans `Partage/` (saveToPartage, backup-service.js) et
// annonce l'issue par la barre de messages.
//
// Issues, alignées sur la sauvegarde :
// - réussite : « N photos enregistrées dans <dossier>/Partage » ;
// - accès perdu (dossier supprimé, accès retiré) : même diagnostic que la sauvegarde, avec
//   l'action « Choisir le dossier » qui ouvre la même porte que les Réglages ;
// - échec d'écriture : l'erreur en court, et le rapport complet à copier, comme l'échec de
//   l'enregistrement automatique (App.vue) ;
// - web (pas de pont SAF) : dit que c'est l'appli Android qui le fait.
//
// Progression : affichée dès la première image (décision du 02/12, qui remplace celle du 30/11
// « au-delà de 5 images »). Mesuré sur le Huawei : deux photos de 300 Ko mettent environ 4 s
// à s'écrire dans le dossier SAF, et le seul signe de vie était un bouton grisé : « il ne se
// passe rien ».
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { saveToPartage } from '@/backup/backup-service'
import { folderName } from '@/backup/saf-folder'
import { PARTAGE_DIR } from '@/backup/partage'
import { composeBackupFailureReport } from '@/backup/failure-report'
import { copyToClipboard } from '@/utils/copy-to-clipboard'
import { useSnackbarStore } from '@/stores/snackbar'
import { useFolderChangeStore } from '@/stores/folder-change'

// Titre du rapport copiable : celui par défaut parle de l'enregistrement AUTOMATIQUE,
// faux ici (cf. failure-report.js, qui ne traduit pas ses titres).
export const PARTAGE_FAILURE_REPORT_TITLE = 'Enregistrement sur le téléphone (dossier Partage), échec'

// Nom lisible du dossier : celui du dossier désigné (« Rowtine » le plus souvent, un autre
// nom s'il a été adopté tel quel, cf. folder-base.js), suivi de `Partage`. Repli : le nom
// de l'app, qui est celui du dossier créé par défaut.
async function partageLabel(appName) {
  let base = null
  try {
    base = await folderName()
  } catch {
    // Web ou pont absent : le nom par défaut.
  }
  return `${base || appName}/${PARTAGE_DIR}`
}

export function usePartageSave() {
  const { t } = useI18n()
  const snackbar = useSnackbarStore()
  const folderChange = useFolderChangeStore()
  const saving = ref(false)
  // { done, total } pendant tout enregistrement.
  const progress = ref(null)

  // `items` : [{ name, dataUrl }] ; `kind` : 'badge' ou 'photos'. Rend true si tout est
  // enregistré.
  async function save(items, { kind = 'photos' } = {}) {
    if (saving.value || !items.length) return false
    saving.value = true
    const total = items.length
    progress.value = { done: 0, total }
    try {
      const res = await saveToPartage(items, {
        onProgress: ({ done }) => {
          progress.value = { done, total }
        },
      })
      if (res.ok) {
        const folder = await partageLabel(t('app.name'))
        let msg
        if (kind === 'badge') msg = t('partage.badgeSaved', { folder })
        else if (res.written === 1) msg = t('partage.photoSaved1', { folder })
        else msg = t('partage.photosSavedN', { n: res.written, folder })
        snackbar.show(msg)
        return true
      }
      if (res.skipped === 'permission') {
        snackbar.show(t('partage.noFolder'), {
          actionLabel: t('partage.chooseFolder'),
          duration: 10000,
          onAction: () => folderChange.requestChange(),
        })
      } else if (res.skipped === 'web') {
        snackbar.show(t('partage.androidOnly'))
      } else {
        const err = String(res.error ?? '')
        const shortError = err.length > 80 ? `${err.slice(0, 80)}…` : err
        const path = await partageLabel(t('app.name'))
        snackbar.show(t('partage.failed', { error: shortError }), {
          actionLabel: t('backupFailure.copyAction'),
          duration: 10000,
          onAction: async () => {
            const report = composeBackupFailureReport({ title: PARTAGE_FAILURE_REPORT_TITLE, error: err, path, at: new Date() })
            if (!(await copyToClipboard(report))) snackbar.show(t('backupFailure.copyFailed'))
          },
        })
      }
      return false
    } finally {
      saving.value = false
      progress.value = null
    }
  }

  return { saving, progress, save }
}
