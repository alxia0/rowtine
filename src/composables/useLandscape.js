import { ref, onBeforeUnmount } from 'vue'

// Orientation de l'écran : vrai quand l'écran est tenu en paysage.
// - Orientation seule, sans largeur ni hauteur : une hauteur maximale exclurait les grandes
//   tablettes en paysage, qui sont justement à l'origine du retour. L'orientation tranche
//   sans paliers : une tablette en portrait reste en `portrait` quelle que soit sa largeur.
// - Le clavier ne fausse pas la mesure : le manifeste déclare `adjustNothing`, la fenêtre de
//   la WebView ne rétrécit donc pas à l'ouverture du clavier (pas de faux paysage).
// - Lu en JS et non en media query CSS : la classe qui en découle dépend aussi du mode deux
//   volets (`splitMode`), qu'une media query ne connaît pas (même précédent que
//   useSplitReader.js).
export const LANDSCAPE_QUERY = '(orientation: landscape)'

export function useLandscape() {
  const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(LANDSCAPE_QUERY) : null
  const landscape = ref(!!mq?.matches)
  const onChange = (e) => { landscape.value = e.matches }
  // addListener : repli pour les WebView anciennes (Chrome < 63), où addEventListener
  // n'existe pas sur MediaQueryList (la Nexus 7 peut être sous Android 6).
  if (mq?.addEventListener) mq.addEventListener('change', onChange)
  else mq?.addListener?.(onChange)
  onBeforeUnmount(() => {
    if (mq?.removeEventListener) mq.removeEventListener('change', onChange)
    else mq?.removeListener?.(onChange)
  })
  return { landscape }
}
