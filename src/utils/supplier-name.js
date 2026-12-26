// Nom de fournisseur : forme de COMPARAISON (l'affichage garde la saisie).
// trim, espaces internes réduits, minuscules, sans accents.
export function normalizeSupplierName(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function emptySupplier() {
  return { name: '', address: '', phone: '', website: '', email: '', notes: '' }
}

// À l'enregistrement d'un formulaire : résout le choix du sélecteur en { supplierId, supplierName }.
// Fournisseur connu : son nom actuel fait foi. Id introuvable (fiche supprimée) : on garde le
// nom mémorisé. Saisie libre : ensureByName retrouve ou crée la fiche (jamais de nom vide).
export async function resolveSupplierChoice(store, supplierId, supplierName) {
  const typed = String(supplierName ?? '').trim()
  if (supplierId != null) {
    const known = store.suppliers.find((s) => s.id === supplierId)
    return { supplierId, supplierName: known ? known.name : typed }
  }
  if (!typed) return { supplierId: null, supplierName: '' }
  const id = await store.ensureByName(typed)
  const found = store.suppliers.find((s) => s.id === id)
  return { supplierId: id, supplierName: found ? found.name : typed }
}

// Enregistrement d'une fiche EXISTANTE : un élément détaché (fiche fournisseur supprimée, nom gardé
// en texte, `supplierDetached`) dont le texte n'a pas été touché garde ce texte tel quel, sans lien
// et sans recréer la fiche supprimée. Choisir un fournisseur ou modifier le texte « Autre » rend la
// résolution normale, et le marqueur s'efface (rendu `false`).
export async function resolveSupplierForSave(store, { supplierId, supplierName, detached, original }) {
  const typed = String(supplierName ?? '').trim()
  if (supplierId == null && detached && typed !== '' && typed === String(original ?? '').trim()) {
    return { supplierId: null, supplierName: typed, supplierDetached: true }
  }
  return { ...(await resolveSupplierChoice(store, supplierId, supplierName)), supplierDetached: false }
}

// Nom de fournisseur à afficher ou exporter pour une laine ou un outil. Lien vivant : le nom
// COURANT de la table (le texte mémorisé peut être périmé). Sinon (détaché, fiche disparue,
// saisie libre) : le texte mémorisé, `supplierName` pour une laine, `shop` pour un outil.
export function supplierLabelFor(item, suppliers, textField = 'supplierName') {
  if (item?.supplierId != null) {
    const known = (suppliers || []).find((s) => s.id === item.supplierId)
    if (known?.name) return known.name
  }
  return item?.[textField] || ''
}
