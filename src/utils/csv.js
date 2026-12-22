// Export tableur (CSV). Séparateur « ; » (défaut Excel francophone) + BOM UTF-8 (accents).
import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

// Une CHAÎNE qui commence par = + - @ tabulation ou retour chariot est lue comme une formule
// par le tableur (injection) : préfixée d'une apostrophe. Un nombre n'est jamais touché,
// un négatif doit rester un nombre.
const FORMULA_START_RE = /^[=+\-@\t\r]/

function cell(v) {
  let s = v == null ? '' : String(v)
  if (typeof v === 'string' && FORMULA_START_RE.test(s)) s = "'" + s
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function toCsv(headers, rows) {
  const lines = [headers.map(cell).join(';')]
  for (const r of rows) lines.push(r.map(cell).join(';'))
  return lines.join('\r\n')
}

// Rend `true` quand l'app peut affirmer que le fichier est produit (web), `false` sur
// appareil : Android ne dit pas de façon fiable si le partage a abouti ou a été fermé. Un
// échec remonte à l'appelant. Sur Android, la WebView ignore un lien `download` (rien
// n'était écrit) : le fichier est posé en cache puis remis à la feuille de partage.
export async function downloadCsv(filename, csv) {
  const content = '\uFEFF' + csv
  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({ path: filename, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 })
    const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Cache })
    try {
      await Share.share({ files: [uri], title: filename })
    } catch (e) {
      if (!/cancell?ed/i.test(e?.message)) throw e
    }
    return false
  }
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(a.href)
  return true
}
