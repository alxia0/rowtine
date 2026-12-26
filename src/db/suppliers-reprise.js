// src/db/suppliers-reprise.js
// Reprise de l'existant : les boutiques saisies en texte libre sur les outils (`tool.shop`)
// deviennent des fiches fournisseur, et chaque outil est lié (`supplierId`). `shop` n'est JAMAIS
// modifié. Idempotente par construction, sans drapeau : ne traite que les outils à boutique non
// vide, sans `supplierId` et SANS `supplierDetached` (marque posée quand on supprime la fiche
// d'un fournisseur : l'outil garde le nom en texte et ne doit être ni relié ni voir la fiche
// recréée au lancement suivant), et réutilise un fournisseur existant de même nom normalisé. Une
// restauration d'une sauvegarde ancienne la rejoue sans danger.
import { db } from '@/db/db'
import { normalizeSupplierName } from '@/utils/supplier-name'
import { refreshSuppliersIfLoaded } from '@/stores/suppliers'
import { refreshToolsIfLoaded } from '@/stores/tools'
import { refreshYarnsIfLoaded } from '@/stores/yarns'

// Liens morts : une laine ou un outil dont `supplierId` ne désigne aucune fiche (élément revenu de
// la corbeille, restauration dont fournisseurs.json était illisible...) est détaché, texte gardé.
// Sinon l'id, un jour réutilisé par une NOUVELLE fiche, rattacherait l'élément à un inconnu.
// Rejouable sans danger. Rend le nombre d'éléments détachés.
export async function detachDeadSupplierLinks() {
  const ids = new Set((await db.suppliers.toArray()).map((s) => s.id))
  const dead = (r) => r.supplierId != null && !ids.has(r.supplierId)
  const [yarns, tools] = await Promise.all([db.yarns.toArray(), db.tools.toArray()])
  const deadYarns = yarns.filter(dead)
  const deadTools = tools.filter(dead)
  if (!deadYarns.length && !deadTools.length) return 0
  await db.transaction('rw', db.yarns, db.tools, async () => {
    for (const y of deadYarns) await db.yarns.update(y.id, { supplierId: null, supplierDetached: true })
    for (const t of deadTools) await db.tools.update(t.id, { supplierId: null, supplierDetached: true })
  })
  await Promise.all([refreshYarnsIfLoaded(), refreshToolsIfLoaded()])
  return deadYarns.length + deadTools.length
}

export async function runSuppliersReprise() {
  await detachDeadSupplierLinks() // AVANT le rattachement par nom
  const todo = (await db.tools.toArray()).filter((t) => normalizeSupplierName(t.shop) !== '' && t.supplierId == null && !t.supplierDetached)
  if (!todo.length) return false
  const byKey = new Map((await db.suppliers.toArray()).map((s) => [normalizeSupplierName(s.name), s.id]))
  for (const tool of todo) {
    const key = normalizeSupplierName(tool.shop)
    let id = byKey.get(key)
    if (id == null) {
      id = await db.suppliers.add({ name: String(tool.shop).trim(), address: '', phone: '', website: '', email: '', notes: '' })
      byKey.set(key, id)
    }
    await db.tools.update(tool.id, { supplierId: id })
  }
  // Les stores chargés avant la reprise ne verraient pas ses écritures de la session.
  await Promise.all([refreshSuppliersIfLoaded(), refreshToolsIfLoaded()])
  return true
}
