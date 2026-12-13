// Titre sauvé par l'import PDF : une section dont le titre était vide garde son
// libellé dans une note écrite `**Titre**` (Creamohne p5 à p7, p4). Les écrans
// l'affichent en gras sans astérisques ; le texte stocké et le patron.md ne
// changent pas. Rend le texte intérieur quand le texte ENTIER est `**X**`
// (X non vide, sans `**`), sinon null (toute autre note reste telle quelle).
export function boldTitleOf(text) {
  if (typeof text !== 'string') return null
  const m = /^\*\*([^*]|\*(?!\*))+\*\*$/.exec(text.trim())
  if (!m) return null
  const inner = text.trim().slice(2, -2).trim()
  return inner || null
}
