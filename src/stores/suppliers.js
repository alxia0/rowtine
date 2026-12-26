// Fournisseurs (boutiques) — CRUD local, modèle : stores/tools.js.
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { db, plain } from '@/db/db'
import { createLoadGuard } from '@/stores/load-guard'
import { normalizeSupplierName, emptySupplier } from '@/utils/supplier-name'
import { refreshYarnsIfLoaded } from '@/stores/yarns'
import { refreshToolsIfLoaded } from '@/stores/tools'

function cleanName(data) {
  const name = String(data?.name ?? '').trim()
  if (!name) throw new Error('supplier name required')
  return name
}

// Code de refus (pas une phrase) : la vue le traduit.
const NAME_TAKEN = 'taken'

export const useSuppliersStore = defineStore('suppliers', () => {
  const suppliers = ref([])
  const loaded = ref(false)
  const loadGuard = createLoadGuard()
  function load() {
    return loadGuard.run(async (isCurrent) => {
      const rows = await db.suppliers.toArray()
      if (!isCurrent()) return
      rows.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }) || a.id - b.id)
      suppliers.value = rows
      loaded.value = true
    })
  }
  async function add(data) {
    const name = cleanName(data)
    const id = await db.suppliers.add({ ...emptySupplier(), ...plain(data), name })
    await load()
    return id
  }
  async function update(id, data) {
    if (data && 'name' in data) data = { ...data, name: cleanName(data) }
    const current = await db.suppliers.get(Number(id))
    if (!current) return
    await db.suppliers.put({ ...current, ...plain(data), id: Number(id) })
    await load()
  }
  // Laines et outils liés à une fiche (lecture en base : fiable avant tout `load()`).
  async function linked(id) {
    const key = Number(id)
    const [yarns, tools] = await Promise.all([db.yarns.toArray(), db.tools.toArray()])
    return { yarns: yarns.filter((y) => y.supplierId === key), tools: tools.filter((t) => t.supplierId === key) }
  }
  // Laines et outils de la corbeille qui citent la fiche (leur payload garde l'id).
  async function trashedLinked(id) {
    const key = Number(id)
    const rows = await db.trash.toArray()
    return rows.filter((r) => (r.type === 'yarn' || r.type === 'tool') && r.payload?.supplierId === key)
  }
  async function usage(id) {
    const { yarns, tools } = await linked(id)
    return { yarns: yarns.length, tools: tools.length, trashed: (await trashedLinked(id)).length }
  }
  // Décomptes de toutes les fiches en une lecture : { [id]: { yarns, tools } }.
  async function usageAll() {
    const [yarns, tools] = await Promise.all([db.yarns.toArray(), db.tools.toArray()])
    const out = {}
    const slot = (id) => (out[id] ||= { yarns: 0, tools: 0 })
    for (const y of yarns) if (y.supplierId != null) slot(y.supplierId).yarns++
    for (const t of tools) if (t.supplierId != null) slot(t.supplierId).tools++
    return out
  }
  // Renommer : refuse un nom (normalisé) déjà pris par une AUTRE fiche, sinon met la fiche à jour
  // et propage le nouveau nom aux laines (`supplierName`) et outils (`shop`) liés, dans une seule
  // transaction (jamais une fiche renommée dont les éléments gardent l'ancien nom).
  async function rename(id, name) {
    const fresh = String(name ?? '').trim()
    if (!fresh) throw new Error('supplier name required')
    const key = normalizeSupplierName(fresh)
    const fid = Number(id)
    const rows = await db.suppliers.toArray()
    if (rows.some((s) => s.id !== fid && normalizeSupplierName(s.name) === key)) return { ok: false, reason: NAME_TAKEN }
    await db.transaction('rw', db.suppliers, db.yarns, db.tools, async () => {
      const current = await db.suppliers.get(fid)
      if (!current) return
      await db.suppliers.put({ ...current, name: fresh })
      const { yarns, tools } = await linked(fid)
      for (const y of yarns) await db.yarns.update(y.id, { supplierName: fresh })
      for (const t of tools) await db.tools.update(t.id, { shop: fresh })
    })
    await Promise.all([load(), refreshYarnsIfLoaded(), refreshToolsIfLoaded()])
    return { ok: true }
  }
  // Supprimer = détacher : laines et outils liés gardent le NOM en texte, plus de lien. Laines et outils
  // reçoivent `supplierDetached: true` : la reprise du lancement le respecte (sinon elle les
  // relierait de nouveau et recréerait la fiche supprimée).
  async function remove(id) {
    const fid = Number(id)
    const detached = { yarns: 0, tools: 0, trashed: 0 }
    await db.transaction('rw', db.suppliers, db.yarns, db.tools, db.trash, async () => {
      const { yarns, tools } = await linked(fid)
      for (const y of yarns) await db.yarns.update(y.id, { supplierId: null, supplierDetached: true })
      for (const t of tools) await db.tools.update(t.id, { supplierId: null, supplierDetached: true })
      // Éléments de la corbeille : détachés aussi, sinon leur restauration ramènerait un id mort
      // (qu'une fiche créée plus tard, au même id, adopterait en silence).
      const trashed = await trashedLinked(fid)
      for (const r of trashed) await db.trash.update(r.id, { payload: { ...r.payload, supplierId: null, supplierDetached: true } })
      detached.trashed = trashed.length
      detached.yarns = yarns.length
      detached.tools = tools.length
      await db.suppliers.delete(fid)
    })
    await Promise.all([load(), refreshYarnsIfLoaded(), refreshToolsIfLoaded()])
    return { detached }
  }
  // Lit la base (pas l'état du store) : fiable même avant `load()`.
  async function findInDb(name) {
    const key = normalizeSupplierName(name)
    if (!key) return undefined
    return (await db.suppliers.toArray()).find((s) => normalizeSupplierName(s.name) === key)
  }
  function findByName(name) {
    const key = normalizeSupplierName(name)
    if (!key) return undefined
    return suppliers.value.find((s) => normalizeSupplierName(s.name) === key)
  }
  // Lève si le nom est vide (aucune fiche créée) : l'appelant filtre les saisies vides.
  async function ensureByName(name) {
    const existing = await findInDb(name)
    if (existing) {
      if (!loaded.value) await load()
      return existing.id
    }
    return add({ name })
  }
  return { suppliers, loaded, load, add, update, rename, remove, usage, usageAll, findByName, ensureByName }
})

export async function refreshSuppliersIfLoaded() {
  const store = useSuppliersStore()
  if (store.loaded) await store.load()
}
