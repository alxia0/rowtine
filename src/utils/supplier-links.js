// Liens d'une fiche fournisseur. Rien n'est jamais appelé par l'app : ce sont de simples `href`
// que le système ouvre (navigateur, téléphone, messagerie). Zéro requête réseau de notre côté.
import { sanitizeUrl } from '@/utils/safe-url'

// Site : « monsite.fr » devient « https://monsite.fr » ; un schéma autre que http(s) (javascript:,
// data:…) ne donne AUCUN lien. Chaîne vide si la saisie est vide ou refusée.
export function websiteHref(raw) {
  const v = String(raw ?? '').trim()
  if (!v) return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^/\s]+:\d+(\/|$)/.test(v) ? v : `https://${v.replace(/^\/\//, '')}`
  return sanitizeUrl(withScheme)
}

// Téléphone : `tel:` avec chiffres, « + » de tête et rien d'autre.
export function phoneHref(raw) {
  const v = String(raw ?? '').trim()
  const digits = v.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '')
  return /\d/.test(digits) ? `tel:${digits}` : ''
}

export function emailHref(raw) {
  const v = String(raw ?? '').trim()
  return /^[^\s@]+@[^\s@]+$/.test(v) ? `mailto:${v}` : ''
}

// Adresse : recherche OpenStreetMap (pas de pisteur, pas de clé).
export function addressHref(raw) {
  const v = String(raw ?? '').trim().replace(/\s+/g, ' ')
  return v ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(v)}` : ''
}
