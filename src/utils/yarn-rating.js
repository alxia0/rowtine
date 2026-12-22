// Favori et note d'une laine : lecture tolérante. Une fiche d'avant n'a ni `favorite` ni
// `rating`, et une valeur illisible ne doit jamais faire planter un écran ni fausser un tri.
// Les composants, le tri et l'export passent par ces deux fonctions, jamais par le champ brut.

export const RATING_MAX = 5

// Vrai seulement pour le booléen `true` : une chaîne « true », 1 ou « oui » n'est pas un favori.
export function isFavorite(yarn) {
  return yarn?.favorite === true
}

// Entier de 0 (non notée) à 5. Tout le reste (absent, chaîne, décimal, hors plage, NaN) vaut 0 :
// on ne fabrique jamais une note à partir d'une valeur douteuse.
export function ratingOf(yarn) {
  const n = yarn?.rating
  return Number.isInteger(n) && n >= 1 && n <= RATING_MAX ? n : 0
}

// Note après un appui sur la `tapped`-ième étoile : appuyer sur l'étoile de la note courante
// remet la laine à non notée (0) ; une autre étoile pose cette note ; une étoile hors plage ou
// illisible laisse la note courante inchangée.
export function nextRating(current, tapped) {
  if (!Number.isInteger(tapped) || tapped < 1 || tapped > RATING_MAX) return current
  return tapped === current ? 0 : tapped
}
