import { describe, it, expect } from 'vitest'
import { associateImages, buildTitleEvents } from '@/utils/pdf-import/associate'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'
import { promoteGridSections } from '@/utils/pdf-import/promote-grids'
import { averageHash, hashDistance, DUP_HASH_BITS } from '@/utils/pdf-import/dup-images'

// Page 0 : deux lignes de texte, y décroissant vers le bas de page.
const linesByPage = [
  [
    { text: 'Rép. les rangs 2-3, encore 10 fois.', y: 500 },
    { text: 'Monter 96 mailles.', y: 700 },
  ],
]

const sections = [
  {
    id: 's1',
    steps: [
      { t: 'Monter {{0}} mailles.', c: [[96]] },
      { t: 'Rép. les rangs 2-3, encore 10 fois.', c: [] },
    ],
  },
]

const img = (o) => ({ src: 'data:image/png;base64,AAA', page: 1, x: 40, y: 470, w: 300, h: 200, ...o })

describe('associateImages', () => {
  it('ancre l’image à la ligne juste au-dessus et la relie au bon step', () => {
    const { sections: out, gallery } = associateImages(sections, [img()], linesByPage)
    // image (y_top=470) → ligne la plus proche AU-DESSUS = "Rép..." (y=500)
    expect(out[0].steps[1].imgs).toEqual(['data:image/png;base64,AAA'])
    expect(out[0].steps[0].imgs).toBeUndefined()
    // reliée ⇒ absente de la galerie
    expect(gallery).toEqual([])
  })

  it('matching insensible aux accents et aux marqueurs {{i}}', () => {
    const secs = [{ id: 's', steps: [{ t: 'Tricoter {{0}} m. à l’endroit', c: [[10]] }] }]
    const pages = [[{ text: 'Tricoter 10 m. a l endroit', y: 600 }]]
    const { sections: out, gallery } = associateImages(secs, [img({ y: 560 })], pages)
    expect(out[0].steps[0].imgs).toHaveLength(1)
    expect(gallery).toHaveLength(0)
  })

  it('sans ligne d’ancrage sûre → image en galerie, aucun imgs', () => {
    // image très haut (y_top=1200), aucune ligne au-dessus dans la limite → galerie
    const { sections: out, gallery } = associateImages(sections, [img({ y: 1200 })], linesByPage)
    expect(out[0].steps.every((s) => !s.imgs)).toBe(true)
    expect(gallery).toEqual([{ src: 'data:image/png;base64,AAA', page: 1, w: 300, h: 200 }])
  })

  it('ligne sans step correspondant → galerie', () => {
    const pages = [[{ text: 'Texte sans équivalent dans le reader', y: 500 }]]
    const { sections: out, gallery } = associateImages(sections, [img()], pages)
    expect(out[0].steps.every((s) => !s.imgs)).toBe(true)
    expect(gallery).toHaveLength(1)
  })

  it('plusieurs images sous une même ligne s’empilent dans imgs', () => {
    const imgs = [img({ src: 'data:image/png;base64,A' }), img({ src: 'data:image/png;base64,B', x: 200 })]
    const { sections: out } = associateImages(sections, imgs, linesByPage)
    expect(out[0].steps[1].imgs).toEqual(['data:image/png;base64,A', 'data:image/png;base64,B'])
  })

  it('entrées vides → sections copiées, galerie vide', () => {
    const { sections: out, gallery } = associateImages(sections, [], [])
    expect(gallery).toEqual([])
    expect(out).toHaveLength(1)
    expect(out).not.toBe(sections)
  })

  // Couverture affichée : la page 1 y est déjà visible, ses images ne vont pas dans le fil.
  it('coverShown : une image de page 1 ancrable reste en galerie', () => {
    const { sections: out, gallery } = associateImages(sections, [img()], linesByPage, { coverShown: true })
    expect(out[0].steps.every((s) => !s.imgs)).toBe(true)
    expect(gallery).toHaveLength(1)
  })

  // Couverture rognée : seules les images de page 1 visibles dans le cadre restent hors du fil.
  it('coverBox : une image dans le cadre reste en galerie, une image hors cadre suit le fil', () => {
    const inside = associateImages(sections, [img()], linesByPage, { coverBox: { x0: 0, y0: 200, x1: 400, y1: 500 } })
    expect(inside.gallery).toHaveLength(1)
    const outside = associateImages(sections, [img()], linesByPage, { coverBox: { x0: 0, y0: 600, x1: 400, y1: 800 } })
    expect(outside.sections[0].steps[1].imgs).toHaveLength(1)
  })
})

// Plusieurs rangs correspondent à la ligne d'ancrage : choisir celui que le texte
// au-dessus de l'image prolonge, puis celui de la section active, sinon le premier.
describe('associateImages : choix parmi plusieurs rangs qui correspondent', () => {
  const X = 'data:image/png;base64,X'
  const attachedAt = (out) =>
    out.flatMap((s) => s.steps.map((st, k) => (st.imgs ? `${s.title}#${k}` : null))).filter(Boolean)

  it('repli chiffres neutralisés : le rang dont les lignes précédentes font partie (margrethe p3)', () => {
    const pages = [
      [
        { text: 'LE HAUT DU PANTALON', y: 429 },
        { text: 'Tour 1 : Monter 184 (200) 216 (232) ml et relier avec une mc.', y: 414 },
        { text: 'Tour 2-5 : Réaliser 2 ml, 183 (199) 215 (231) br, terminer avec une mc.', y: 401 },
        { text: 'Tour 6-29 : Réaliser 2 ml, 35 (39) 43 (47) br, crocheter le point fantaisie (voir la section', y: 387 },
        { text: '« POINT FANTAISIE »). Réaliser 72 (80) 88 (96) br et crocheter le point fantaisie. Crocheter 36', y: 374 },
        { text: '(40) 44 (48) br. Terminer avec une mc.', y: 360 },
      ],
    ]
    const secs = [
      {
        title: 'LE HAUT DU PANTALON',
        steps: [
          { t: 'Tour 1 : Monter {{0}} ml et relier avec une mc.' },
          { t: 'Tour 2-5 : Réaliser 2 ml, {{0}} br, terminer avec une mc.' },
          {
            t: 'Tour 6-29 : Réaliser 2 ml, {{0}} br, crocheter le point fantaisie (voir la section « POINT FANTAISIE »). Réaliser {{1}} br et crocheter le point fantaisie. Crocheter {{2}} br. Terminer avec une mc.',
          },
        ],
      },
    ]
    const { sections: out } = associateImages(secs, [img({ src: X, y: 341.5 })], pages)
    expect(attachedAt(out)).toEqual(['LE HAUT DU PANTALON#2'])
  })

  it('correspondance stricte : le rang de la section active que le texte prolonge (Love for Squares p5)', () => {
    const pages = [
      [
        { text: 'CARRÉ UNI', y: 220 },
        { text: 'Tour 1 (END) : avec 01, faire un cercle magique. En travaillant dans le cercle : 1 ms', y: 162 },
        { text: 'superposée, 2 br, 2 ml, *3 br, 2 ml* rép de * à * 2 fois, mc jusqu’en haut de la ms', y: 149 },
        { text: 'superposée. Tourner de manière à ce que le fil tombe du côté ENV.', y: 135 },
      ],
      [
        { text: 'CARRÉ À DEUX COULEURS', y: 619 },
        { text: 'Tour 2 (ENV) : mc dans l’esp de 2 ml dans l’angle, 1 ml, mc jusqu’en haut de la ms', y: 352 },
        { text: 'superposée. Tourner de manière à ce que fil tombe du côté devant (END),', y: 338 },
      ],
    ]
    const secs = [
      {
        title: 'CARRÉ UNI',
        steps: [
          {
            t: 'Tour 1 (END) : avec 01, faire un cercle magique. En travaillant dans le cercle : 1 ms superposée, 2 br, 2 ml, *3 br, 2 ml* rép de * à * 2 fois, mc jusqu’en haut de la ms superposée. Tourner de manière à ce que le fil tombe du côté ENV.',
          },
        ],
      },
      {
        title: 'CARRÉ À DEUX COULEURS',
        steps: [
          {
            t: 'Tour 2 (ENV) : mc dans l’esp de 2 ml dans l’angle, 1 ml, mc jusqu’en haut de la ms superposée. Tourner de manière à ce que fil tombe du côté devant (END),',
          },
        ],
      },
    ]
    const { sections: out } = associateImages(secs, [img({ src: X, page: 2, y: 334 })], pages)
    expect(attachedAt(out)).toEqual(['CARRÉ À DEUX COULEURS#0'])
  })

  it('correspondance stricte : les chiffres comptent dans la continuité (Hurricane p6)', () => {
    const r9 = '9. Crochet 1 dc cluster. 10. Ch 1. The next cluster is made in the ch-space shown by the needle.'
    const r26 = '26. Crochet 1 dc cluster. 27. Ch 1. The next cluster is made in the ch-space shown by the needle'
    const secs = [{ title: 'Instructions', steps: [{ t: r9 }, { t: r26 }] }]
    const pages = [
      [
        { text: '26. Crochet 1 dc cluster. 27. Ch 1. The next cluster is made in the ch-space', y: 370 },
        { text: 'shown by the needle', y: 356 },
      ],
    ]
    const { sections: out } = associateImages(secs, [img({ src: X, y: 339 })], pages)
    expect(attachedAt(out)).toEqual(['Instructions#1'])
  })

  it('texte identique dans deux sections : la section active départage', () => {
    const line = 'Répéter les rangs 1 à 10 encore une fois.'
    const secs = [
      { title: 'DOS', steps: [{ t: line }] },
      { title: 'DEVANT', steps: [{ t: line }] },
    ]
    const pages = [[{ text: 'DOS', y: 800 }, { text: line, y: 700 }, { text: 'DEVANT', y: 400 }, { text: line, y: 300 }]]
    const { sections: out } = associateImages(secs, [img({ src: X, y: 280 })], pages)
    expect(attachedAt(out)).toEqual(['DEVANT#0'])
  })

  it('sans titre localisé ni texte discriminant : le premier rang en ordre du document', () => {
    const line = 'Répéter les rangs 1 à 10 encore une fois.'
    const secs = [
      { title: 'DOS', steps: [{ t: line }] },
      { title: 'DEVANT', steps: [{ t: line }] },
    ]
    const { sections: out } = associateImages(secs, [img({ src: X, y: 280 })], [[{ text: line, y: 300 }]])
    expect(attachedAt(out)).toEqual(['DOS#0'])
  })
})

// Passe 3 : une image que le texte juste au-dessus ne rattache pas va sous l'étape qui la précède en ordre de lecture.
describe('associateImages : placement par position de lecture', () => {
  const A = 'data:image/png;base64,A'
  const B = 'data:image/png;base64,B'
  const attachedAt = (out) =>
    out.flatMap((s, si) => s.steps.map((st, k) => (st.imgs ? `${s.title ?? si}#${k}:${st.imgs.length}` : null))).filter(Boolean)
  const filler = (n, top) => Array.from({ length: n }, (_, i) => ({ text: `Ligne de remplissage du glossaire ${i}`, y: top - i * 8 }))

  it('image en haut de page : sous l’étape qui finit la page précédente, section sans titre comprise', () => {
    const secs = [{ id: 's', steps: [{ t: 'Monter {{0}} mailles et tricoter en côtes.' }, { t: 'Rabattre toutes les mailles souplement.' }] }]
    const pages = [
      [{ text: 'Couverture', y: 800 }],
      [{ text: 'Monter 80 mailles et tricoter en côtes.', y: 200 }],
      [{ text: 'Rabattre toutes les mailles souplement.', y: 300 }],
    ]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 3, y: 780 })], pages)
    expect(attachedAt(out)).toEqual(['0#0:1'])
    expect(gallery).toEqual([])
  })

  it('page photo sans texte : la remontée franchit la page', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Tricoter le dos en jersey sur 40 cm.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'DOS', y: 800 }, { text: 'Tricoter le dos en jersey sur 40 cm.', y: 700 }], []]
    const { sections: out } = associateImages(secs, [img({ src: A, page: 3, y: 700 })], pages)
    expect(attachedAt(out)).toEqual(['DOS#0:1'])
  })

  it('image sous un titre de section : première étape texte de la section, diagramme sauté', () => {
    const secs = [
      { title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] },
      { title: 'MANCHES', steps: [{ chart: true }, { t: 'Tricoter {{0}} cm en jersey.' }] },
    ]
    const pages = [
      [{ text: 'DOS', y: 800 }, { text: 'Monter les mailles du dos.', y: 700 }],
      [{ text: 'MANCHES', y: 800 }, { text: 'Tricoter 20 cm en jersey.', y: 400 }],
    ]
    const { sections: out } = associateImages(secs, [img({ src: A, page: 2, y: 760 })], pages)
    expect(attachedAt(out)).toEqual(['MANCHES#1:1'])
  })

  it('titre d’une section faite seulement de diagrammes : on continue de remonter', () => {
    const secs = [
      { title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] },
      { title: 'DIAGRAMME', steps: [{ chart: true }] },
    ]
    const pages = [
      [{ text: 'DOS', y: 800 }, { text: 'Monter les mailles du dos.', y: 700 }],
      [{ text: 'DIAGRAMME', y: 800 }],
    ]
    const { sections: out } = associateImages(secs, [img({ src: A, page: 2, y: 760 })], pages)
    expect(attachedAt(out)).toEqual(['DOS#0:1'])
  })

  it('image de la page 1 non rattachée par le texte : reste en galerie (déjà dans la couverture)', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Monter les mailles du dos.', y: 700 }]]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 1, y: 400 })], pages)
    expect(attachedAt(out)).toEqual([])
    expect(gallery).toHaveLength(1)
  })

  it('plus de 80 lignes sans étape reconnue : l’image reste en galerie', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 900 }, ...filler(85, 890)]]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 2, y: 100 })], pages)
    expect(attachedAt(out)).toEqual([])
    expect(gallery).toHaveLength(1)
  })

  it('suite de diagramme sur la page suivante sans texte reconnu : même étape que l’image précédente', () => {
    const secs = [{ title: 'DIAGRAMME A', steps: [{ t: 'Suivre le diagramme A sur toutes les mailles.' }] }]
    const pages = [
      [{ text: 'Couverture', y: 800 }],
      [{ text: 'DIAGRAMME A', y: 800 }, { text: 'Suivre le diagramme A sur toutes les mailles.', y: 780 }],
      filler(85, 800),
    ]
    const imgs = [img({ src: A, page: 2, y: 600 }), img({ src: B, page: 3, y: 50 })]
    const { sections: out, gallery } = associateImages(secs, imgs, pages)
    expect(out[0].steps[0].imgs).toEqual([A, B])
    expect(gallery).toEqual([])
  })

  // Une image rattachée par la passe 1 alimente aussi la série de la page suivante.
  it('image rattachée par la passe 1, puis une image que la passe 3 ne place pas : même étape', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [
      [{ text: 'Couverture', y: 800 }],
      [{ text: 'DOS', y: 800 }, { text: 'Monter les mailles du dos.', y: 700 }],
      filler(85, 890),
    ]
    const imgs = [img({ src: A, page: 2, y: 680 }), img({ src: B, page: 3, y: 100 })]
    const { sections: out, gallery } = associateImages(secs, imgs, pages)
    expect(attachedAt(out)).toEqual(['DOS#0:2'])
    expect(gallery).toEqual([])
  })

  // Un saut de page en arrière ne doit pas prolonger la série d'une image déjà placée plus loin.
  it('image plus loin dans le document puis image sur une page antérieure : la seconde ne prolonge pas la série', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Tricoter le dos en jersey sur 40 cm.' }] }]
    const pages = [
      [{ text: 'Couverture', y: 800 }],
      filler(85, 800),
      [{ text: 'DOS', y: 800 }, { text: 'Tricoter le dos en jersey sur 40 cm.', y: 700 }],
      [{ text: 'Rabattre.', y: 300 }],
    ]
    const imgs = [img({ src: A, page: 4, y: 780 }), img({ src: B, page: 2, y: 100 })]
    const { sections: out, gallery } = associateImages(secs, imgs, pages)
    expect(attachedAt(out)).toEqual(['DOS#0:1'])
    expect(gallery).toEqual([{ src: B, page: 2, w: 300, h: 200 }])
  })

  // Deux rangs qui finissent par la même formule : la continuité des lignes au-dessus départage.
  it('deux rangs qui finissent pareil : la continuité des lignes au-dessus départage, pas le premier du document', () => {
    const secs = [
      {
        title: 'CARRÉ',
        steps: [
          { t: 'Tour 1 : faire 3 mailles chainette terminer par 1 ms tourner' },
          { t: 'Tour 2 : faire 5 brides doubles terminer par 1 ms tourner' },
        ],
      },
    ]
    const pages = [
      [{ text: 'Couverture', y: 800 }],
      [
        { text: 'CARRÉ', y: 800 },
        { text: 'faire 5 brides doubles', y: 700 },
        { text: 'terminer par 1 ms tourner', y: 690 },
        { text: 'Note hors sujet, sans rapport avec un rang.', y: 200 },
      ],
    ]
    const { sections: out } = associateImages(secs, [img({ src: A, page: 2, y: 190 })], pages)
    expect(attachedAt(out)).toEqual(['CARRÉ#1:1'])
  })

  // Un titre de section ne se confond pas avec un autre qui ne diffère que par un chiffre.
  it('deux sections dont le titre ne diffère que par un chiffre : la ligne exacte désigne la bonne', () => {
    const secs = [
      { title: 'MOTIF 1', steps: [{ t: 'Suivre le premier motif.' }] },
      { title: 'MOTIF 2', steps: [{ t: 'Suivre le second motif.' }] },
    ]
    const pages = [
      [{ text: 'Couverture', y: 800 }],
      [
        { text: 'MOTIF 1', y: 800 },
        { text: 'Suivre le premier motif.', y: 700 },
        { text: 'MOTIF 2', y: 600 },
      ],
    ]
    const { sections: out } = associateImages(secs, [img({ src: A, page: 2, y: 590 })], pages)
    expect(attachedAt(out)).toEqual(['MOTIF 2#0:1'])
  })

  // Les passes 1 et 2 gardent toujours la priorité sur la passe 3, même si celle-ci désignerait une autre étape.
  it('passes 1 et 2 gardent la priorité sur la position de lecture, même si celle-ci désignerait une autre étape', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }, { t: 'Rabattre les mailles restantes.' }] }]
    const pages = [
      [{ text: 'Couverture', y: 800 }],
      [
        { text: 'DOS', y: 800 },
        { text: 'Rabattre les mailles restantes.', y: 750 },
        { text: 'Bas de colonne gauche, sans rapport.', y: 500 },
        { text: 'Monter les mailles du dos.', y: 685 },
      ],
    ]
    const { sections: out } = associateImages(secs, [img({ src: A, page: 2, y: 680 })], pages)
    expect(attachedAt(out)).toEqual(['DOS#0:1'])
  })

  // PLACE_MAX_LINES (80) est une frontière stricte : trouvée à 80 lignes, hors limite à 81.
  it('étape reconnue exactement 80 lignes plus haut : trouvée', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 900 }, ...filler(79, 890)]]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 2, y: 100 })], pages)
    expect(attachedAt(out)).toEqual(['DOS#0:1'])
    expect(gallery).toEqual([])
  })

  it('étape reconnue 81 lignes plus haut : hors limite, reste en galerie', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 900 }, ...filler(80, 890)]]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 2, y: 100 })], pages)
    expect(attachedAt(out)).toEqual([])
    expect(gallery).toHaveLength(1)
  })

  // Une image dont la page dépasse le document ne doit pas être placée par la passe 3, galerie.
  it('image sur une page au-delà du document : pas de placement par position, galerie', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'DOS', y: 800 }, { text: 'Monter les mailles du dos.', y: 700 }]]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 9, y: 400 })], pages)
    expect(attachedAt(out)).toEqual([])
    expect(gallery).toHaveLength(1)
  })

  it('image répétée (logo, en-tête) : pas de placement par position, reste en galerie', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 700 }]]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 2, y: 400, repeated: true })], pages)
    expect(out[0].steps[0].imgs).toBeUndefined()
    expect(gallery).toEqual([{ src: A, page: 2, w: 300, h: 200 }])
  })

  it('région vectorielle qui recouvre une photo de la page : reste en galerie, la photo est placée', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    // ligne loin au-dessus (> 140 pt) : la passe 1 ne s'applique pas, seule la passe 3 joue
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 900 }]]
    const photo = img({ src: A, page: 2, x: 80, y: 560, w: 200, h: 136 })
    // cadre + légendes qui recouvrent la moitié de la photo, sans l'englober (sinon : écartée, cf. M6)
    const region = img({ src: B, page: 2, x: 70, y: 580, w: 120, h: 400, kind: 'reference' })
    const { sections: out, gallery } = associateImages(secs, [photo, region], pages)
    expect(out[0].steps[0].imgs).toEqual([A])
    expect(gallery.map((g) => g.src)).toEqual([B])
  })

  it('région vectorielle sans photo sous elle (schéma de mesures) : placée normalement', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    // ligne loin au-dessus (> 140 pt) : la passe 1 ne s'applique pas, seule la passe 3 joue
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 900 }]]
    const photo = img({ src: A, page: 2, x: 80, y: 300, w: 200, h: 136 })
    const region = img({ src: B, page: 2, x: 70, y: 600, w: 400, h: 200, kind: 'reference' })
    const { sections: out } = associateImages(secs, [photo, region], pages)
    expect(out[0].steps[0].imgs).toEqual([A, B])
  })

  it('image répétée juste sous une ligne qui correspond : la passe 1 ne l’ancre pas non plus', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 420 }]]
    const { sections: out, gallery } = associateImages(secs, [img({ src: A, page: 2, y: 400, repeated: true })], pages)
    expect(out[0].steps[0].imgs).toBeUndefined()
    expect(gallery.map((g) => g.src)).toEqual([A])
  })

  it('région posée sur une photo juste sous une ligne qui correspond : la passe 1 ne l’ancre pas, la photo si', () => {
    const secs = [{ title: 'DOS', steps: [{ t: 'Monter les mailles du dos.' }] }]
    const pages = [[{ text: 'Couverture', y: 800 }], [{ text: 'Monter les mailles du dos.', y: 600 }]]
    const photo = img({ src: A, page: 2, x: 80, y: 560, w: 200, h: 136 })
    const region = img({ src: B, page: 2, x: 70, y: 580, w: 120, h: 400, kind: 'reference' })
    const { sections: out, gallery } = associateImages(secs, [photo, region], pages)
    expect(out[0].steps[0].imgs).toEqual([A])
    expect(gallery.map((g) => g.src)).toEqual([B])
  })
})

// Règle 4 (bug 9, Croissant Sweater) : la copie agrandie d'un diagramme (page 15, sans texte,
// 777x204) est rangée sous la même étape que l'original (page 14, 985x259). Une seule reste, la
// plus grande. Ne doit jamais écarter : une image sans empreinte (banc Node, vectoriel), deux
// images d'empreintes éloignées, ni deux images de sections différentes.
describe('associateImages : image de diagramme en double', () => {
  const H1 = '0'.repeat(32) + '1'.repeat(32)
  // 20 bits d'écart avec H1
  const H20 = '1'.repeat(20) + H1.slice(20)
  const secs2 = [
    { id: 's1', title: 'CHART A', steps: [{ t: 'Tricoter le rang un du diagramme.', c: [] }] },
    { id: 's2', title: 'CHART B', steps: [{ t: 'Tricoter le rang deux du diagramme.', c: [] }] },
  ]
  const pages2 = [[
    { text: 'CHART A', y: 700 }, { text: 'Tricoter le rang un du diagramme.', y: 650 },
    { text: 'CHART B', y: 300 }, { text: 'Tricoter le rang deux du diagramme.', y: 250 },
  ]]
  const big = (o) => img({ src: 'data:image/png;base64,BIG', y: 640, x: 40, w: 985, h: 259, ...o })
  const small = (o) => img({ src: 'data:image/png;base64,SMALL', y: 630, x: 50, w: 777, h: 204, ...o })
  const run = (list) => associateImages(secs2, list, pages2)
  const all = (r) => r.sections.flatMap((s) => s.steps.flatMap((st) => st.imgs || []))

  it('même section, même format, même empreinte : seule la plus grande reste', () => {
    const r = run([big({ hash: H1 }), small({ hash: H1 })])
    expect(all(r)).toEqual(['data:image/png;base64,BIG'])
    expect(r.gallery).toEqual([])
  })

  it('la plus grande reste même quand elle vient en second', () => {
    const r = run([small({ hash: H1 }), big({ hash: H1 })])
    expect(all(r)).toEqual(['data:image/png;base64,BIG'])
  })

  it('empreintes à 20 bits d’écart : les deux restent', () => {
    expect(all(run([big({ hash: H1 }), small({ hash: H20 })]))).toHaveLength(2)
  })

  it('même empreinte mais sections différentes : les deux restent', () => {
    const r = run([big({ hash: H1 }), small({ hash: H1, y: 240 })])
    expect(all(r)).toHaveLength(2)
  })

  it('sans empreinte : les deux restent', () => {
    expect(all(run([big(), small()]))).toHaveLength(2)
    expect(all(run([big({ hash: H1 }), small()]))).toHaveLength(2)
  })

  // Mesure G6 : sur Zig-Zag, Hurricane et Love for Squares, des photos d'étapes successives de
  // même taille ont des empreintes à 0-6 bits. Une copie agrandie a une autre taille.
  it('même taille exacte, même empreinte : les deux restent (photos d’étapes voisines)', () => {
    expect(all(run([big({ hash: H1 }), big({ src: 'data:image/png;base64,BIG2', hash: H1, y: 630 })]))).toHaveLength(2)
  })

  // Seuil de 5 % de surface : à 4 % d'écart (même format) les deux restent, à 6 % la copie part.
  it('écart de surface de 4 % : les deux restent ; de 6 % : la plus petite est écartée', () => {
    expect(all(run([big({ hash: H1 }), small({ hash: H1, w: 965, h: 254 })]))).toHaveLength(2)
    expect(all(run([big({ hash: H1 }), small({ hash: H1, w: 955, h: 251 })]))).toEqual(['data:image/png;base64,BIG'])
  })

  it('formats trop différents (plus de 3 %) : les deux restent', () => {
    expect(all(run([big({ hash: H1 }), small({ hash: H1, h: 300 })]))).toHaveLength(2)
  })
})

describe('averageHash (règle 4)', () => {
  // Image synthétique : moitié gauche sombre, moitié droite claire, à deux échelles.
  const halves = (w, h) => {
    const d = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = x < w / 2 ? 20 : 235
      d.set([v, v, v, 255], (y * w + x) * 4)
    }
    return d
  }
  it('64 bits, identique à deux échelles, différent d’un motif inversé', () => {
    const a = averageHash(halves(200, 80), 200, 80)
    const b = averageHash(halves(100, 40), 100, 40)
    expect(a).toHaveLength(64)
    expect(hashDistance(a, b)).toBe(0)
    expect(hashDistance(a, a.replace(/[01]/g, (c) => (c === '0' ? '1' : '0')))).toBe(64)
  })
  // Échantillonnage : le pas vaut 1 à 200x80, 2 à 400x300 (min/128 = 2), 9 à 1600x1200. Une
  // image texturée (dégradé + vagues) doit garder des empreintes proches à toutes les échelles.
  const textured = (w, h) => {
    const d = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w
      const v = y / h
      const g = 40 + 120 * u + 60 * v + 40 * Math.sin(u * 20 + v * 6)
      d.set([g, g, g, 255], (y * w + x) * 4)
    }
    return d
  }
  it('image texturée : empreintes proches à des pas d’échantillonnage différents', () => {
    const a = averageHash(textured(400, 300), 400, 300)
    const b = averageHash(textured(1600, 1200), 1600, 1200)
    expect(a).toHaveLength(64)
    expect(new Set(a).size).toBe(2) // anti-test-vide : l'empreinte porte bien des 0 et des 1
    expect(hashDistance(a, b)).toBeLessThanOrEqual(DUP_HASH_BITS)
  })
  // Cas réel : un aplat blanc 100x30 et un aplat noir 200x60 avaient la même empreinte (64 zéros).
  it('image uniforme : pas d’empreinte (jamais écartée)', () => {
    const flat = (w, h, v) => new Uint8ClampedArray(w * h * 4).fill(v)
    expect(averageHash(flat(100, 30, 255), 100, 30)).toBe('')
    expect(averageHash(flat(200, 60, 0), 200, 60)).toBe('')
  })
  it('image trop petite ou absente : pas d’empreinte', () => {
    expect(averageHash(null, 100, 100)).toBe('')
    expect(averageHash(new Uint8ClampedArray(16), 2, 2)).toBe('')
  })
})

// Creamohne p5 à p7 : l'image d'une zone de police de symboles (provenance `symbolFont`) va dans
// la section de zone de SA page (rendue par buildReaderFromPages), comme le diagramme de cette
// section, quelle que soit sa position par rapport aux titres. Les autres images suivent les
// règles habituelles.
describe('associateImages : image de zone de police de symboles', () => {
  const pages = [
    [{ text: 'Cast on 8 stitches.', y: 700 }],
    [
      { text: 'Work rows 1 to 10 of the chart below.', y: 560 },
      { text: 'Chart-E', y: 444 },
      { text: 'Chart-D', y: 344 },
    ],
    [{ text: 'Chart-C', y: 315 }],
  ]
  const secs = () => [
    { id: 'work', title: 'Work', kind: 'pelote', steps: [{ t: 'Cast on 8 stitches.' }, { t: 'Work rows 1 to 10 of the chart below.' }] },
    { id: 'z2', title: 'Chart-E · Chart-D', kind: 'diagramme', steps: [] },
    { id: 'z3', title: 'Chart-C · Chart-B', kind: 'diagramme', steps: [{ t: 'junction to Chart D', note: true }] },
  ]
  const zones = [
    { page: 2, id: 'z2', titles: ['Chart-E', 'Chart-D'] },
    { page: 3, id: 'z3', titles: ['Chart-C', 'Chart-B'] },
  ]
  const zoneImg = (page, src) => img({ src, page, x: 300, y: 527, symbolFont: true, kind: 'reference' })

  it('l’image de la zone de la page N devient le diagramme de la section de zone de la page N, même sous une étape reconnue', () => {
    const { sections: out, gallery } = associateImages(secs(), [zoneImg(2, 'data:z2'), zoneImg(3, 'data:z3')], pages, { symbolZoneSections: zones })
    const z2 = out.find((s) => s.id === 'z2')
    const z3 = out.find((s) => s.id === 'z3')
    expect(z2.chart?.img).toBe('data:z2')
    expect(z2.steps[0]).toEqual({ chart: true })
    expect(z3.chart?.img).toBe('data:z3')
    expect(z3.steps.map((st) => st.chart ? 'chart' : st.t)).toEqual(['chart', 'junction to Chart D'])
    expect(out[0].steps.some((st) => st.imgs)).toBe(false)
    expect(gallery).toEqual([])
  })

  it('une autre image de la même page suit les règles habituelles', () => {
    const other = img({ src: 'data:other', page: 2, y: 540 })
    const { sections: out } = associateImages(secs(), [zoneImg(2, 'data:z2'), other], pages, { symbolZoneSections: zones })
    expect(out[0].steps[1].imgs).toEqual(['data:other'])
    expect(out.find((s) => s.id === 'z2').chart.img).toBe('data:z2')
  })

  it('sans section de zone pour sa page, l’image de zone suit les règles habituelles', () => {
    const { sections: out } = associateImages(secs(), [zoneImg(2, 'data:z2')], pages)
    expect(out[0].steps[1].imgs).toEqual(['data:z2'])
    expect(out.find((s) => s.id === 'z2').chart).toBeUndefined()
  })

  it('les titres d’une section de zone, sur sa page, la rendent active pour les images qui suivent', () => {
    // Image sans texte reconnu sous « Chart-C » (page 3) : la section active est la zone de la
    // page 3 (son titre « Chart-C » y est lu), pas « Work ».
    const later = img({ src: 'data:later', page: 3, y: 300 })
    const { sections: out } = associateImages(secs(), [later], pages, { symbolZoneSections: zones })
    expect(out.find((s) => s.id === 'z3').steps[0].imgs).toEqual(['data:later'])
  })
})

// M5 : la légende d'une photo est parfois SOUS elle (tutoriels Hobbii : Hurricane, Zig-Zag). Ancrer
// seulement sur la ligne du dessus donnait à chaque photo la légende de la précédente, ou, en haut de
// page, l'en-tête caché `hobbii-pattern-sku:` (jamais une ancre).
describe('associateImages : légende sous la photo (M5)', () => {
  const S3 = '3. Work 1 dc in the next 3 ch stitches.'
  const S4 = '4. Work 3 dc tog over the next 3 stitches.'
  const S5 = '5. Work 3 dc in the same stitch.'
  const secs = () => [{ id: 's', title: 'Instructions', steps: [{ t: S3 }, { t: S4 }, { t: S5 }] }]
  // Photo en page 2 : bord haut 680, hauteur 150 pt (200 px), bord bas 530 ; x de 40 à 265 pt.
  const photo = (o) => img({ src: 'data:p', page: 2, x: 40, y: 680, w: 300, h: 200, ...o })
  const dest = (out) => out[0].steps.map((st, k) => (st.imgs ? k : null)).filter((k) => k !== null)

  it('la légende sous la photo, plus proche que la ligne du dessus, l’emporte (rangée suivante d’un tutoriel)', () => {
    const pages = [[], [{ text: S3, y: 699, parts: [{ x: 40 }] }, { text: S5, y: 526, parts: [{ x: 40 }] }]]
    expect(dest(associateImages(secs(), [photo()], pages).sections)).toEqual([2])
  })

  it('la photo de droite prend la légende de SA colonne, pas celle de la photo de gauche', () => {
    const pages = [[], [{ text: S3, y: 526, parts: [{ x: 40 }] }, { text: S4, y: 526, parts: [{ x: 300 }] }]]
    const right = photo({ x: 290 }) // 290 à 515 pt : la légende S4 commence à x 300
    expect(dest(associateImages(secs(), [right], pages).sections)).toEqual([1])
  })

  it('en haut de page, l’en-tête caché n’est jamais une ancre : la légende dessous prend le relais', () => {
    const pages = [[{ text: S3, y: 300, parts: [{ x: 40 }] }], [{ text: 'hobbii-pattern-sku:pattern-1001-184-3557', y: 758, parts: [{ x: 40 }] }, { text: S4, y: 526, parts: [{ x: 40 }] }]]
    expect(dest(associateImages(secs(), [photo({ y: 680 })], pages).sections)).toEqual([1])
  })

  it('un en-tête caché collé à la photo ne sert pas d’ancre, même sans légende dessous', () => {
    // Le texte de l'en-tête est AUSSI celui d'une étape (copie de pied de page tombée dans le patron) :
    // il ne doit pas rattacher la photo.
    const sku = 'hobbii-pattern-sku:pattern-1001-184-3557'
    const secsSku = [{ id: 's', title: 'Instructions', steps: [{ t: S3 }, { t: sku }] }]
    const pages = [[], [{ text: sku, y: 690, parts: [{ x: 40 }] }]]
    const out = associateImages(secsSku, [photo()], pages)
    expect(out.sections[0].steps[1].imgs).toBeUndefined()
  })

  it('une ligne instruction proche au-dessus reste l’ancre, malgré un texte court plus loin dessous', () => {
    const pages = [[], [{ text: S3, y: 690, parts: [{ x: 40 }] }, { text: S5, y: 515, parts: [{ x: 40 }] }]] // dessus 10 pt, dessous 15 pt
    expect(dest(associateImages(secs(), [photo()], pages).sections)).toEqual([0])
  })

  it('une légende numérotée très courte (« 4. Ch 3. ») est trouvée dans l’étape qui regroupe deux légendes (Hurricane)', () => {
    const secsPair = [{ id: 's', title: 'Instructions', steps: [
      { t: '1. Ch 6, and join with a slip stich to make a ring. 2. Ch 5.' },
      { t: '3. Crochet 3 dc into the ring. 4. Ch 3.' },
    ] }]
    const pages = [[], [
      { text: '1. Ch 6, and join with a slip stich to make a ring.', y: 699, parts: [{ x: 40 }] },
      { text: '4. Ch 3.', y: 526, parts: [{ x: 300 }] },
    ]]
    expect(dest(associateImages(secsPair, [photo({ x: 290 })], pages).sections)).toEqual([1])
  })

  it('une légende fusionnée sur les deux colonnes (un seul rang de texte) rattache les deux photos côte à côte (Hurricane)', () => {
    const merged = '3. Crochet 3 dc into the ring. 4. Ch 3.'
    const secsMerged = [{ id: 's', title: 'I', steps: [{ t: S3 }, { t: merged }] }]
    const caption = { text: merged, y: 526, size: 9, parts: [{ x: 41, text: '3. Crochet 3 dc into the ring.' }, { x: 303, text: '4. Ch 3.' }] }
    const pages = [[], [{ text: S3, y: 699, parts: [{ x: 40, text: S3 }] }, caption]]
    const imgs = [photo({ src: 'data:L', x: 40 }), photo({ src: 'data:R', x: 303 })]
    expect(associateImages(secsMerged, imgs, pages).sections[0].steps[1].imgs).toEqual(['data:L', 'data:R'])
  })

  it('page « légendes sous les photos » : le bout de la légende précédente, collé au-dessus, n’est pas l’ancre (Hurricane)', () => {
    const A = '1. Ch 6 and turn the work. 2. The next cluster is made shown by the needle.'
    const B = '3. Crochet 3 dc into the ring. 4. Ch 3.'
    const secsTut = [{ id: 's', title: 'I', steps: [{ t: A }, { t: B }] }]
    const pages = [[], [
      { text: '1. Ch 6 and turn the work. 2. The next cluster', y: 526, parts: [{ x: 40, text: '1. Ch 6 and turn the work.' }] },
      { text: 'shown by the needle.', y: 515, parts: [{ x: 40, text: 'shown by the needle.' }] }, // suite de la légende
      { text: B, y: 351, parts: [{ x: 40, text: B }] },
    ]]
    const imgs = [photo({ src: 'data:1' }), photo({ src: 'data:2', y: 512 })] // 2e photo : bord haut 512, bas 362
    const out = associateImages(secsTut, imgs, pages).sections[0].steps
    expect(out[0].imgs).toEqual(['data:1'])
    expect(out[1].imgs).toEqual(['data:2'])
  })

  it('deux légendes à égale distance qui recouvrent toutes deux la photo : celle qui commence dans son emprise l’emporte', () => {
    const longLeft = { text: S3, y: 526, size: 10, parts: [{ x: 40, text: S3 + ' (légende longue, assez pour déborder sous la photo de droite)' }] }
    const right = { text: S4, y: 526, parts: [{ x: 300, text: S4 }] }
    expect(dest(associateImages(secs(), [photo({ x: 290 })], [[], [longLeft, right]]).sections)).toEqual([1])
  })

  it('une légende numérotée trop loin sous la photo (60 pt) n’en est pas une : la photo reste en galerie', () => {
    const out = associateImages(secs(), [photo()], [[], [{ text: S5, y: 470, parts: [{ x: 40, text: S5 }] }]])
    expect(dest(out.sections)).toEqual([])
    expect(out.gallery).toHaveLength(1)
  })

  it('un intertitre au-dessus (« Row 1: ») qui ne correspond à aucune étape cède à la légende dessous, un peu plus loin', () => {
    const pages = [[], [{ text: 'Row 1:', y: 690, parts: [{ x: 40 }] }, { text: S4, y: 518, parts: [{ x: 40 }] }]]
    expect(dest(associateImages(secs(), [photo()], pages).sections)).toEqual([1])
  })

  it('un texte non numéroté sous la photo (début du paragraphe suivant) ne prend pas la place de la ligne du dessus', () => {
    const pages = [[], [{ text: S3, y: 699, parts: [{ x: 40 }] }, { text: S4.slice(3), y: 526, parts: [{ x: 40 }] }]]
    const secsPlain = [{ id: 's', title: 'I', steps: [{ t: S3 }, { t: S4.slice(3) }] }]
    expect(dest(associateImages(secsPlain, [photo()], pages).sections)).toEqual([0])
  })

  it('une région vectorielle (kind reference) n’a pas de légende dessous : ancrage dessus seul', () => {
    const pages = [[], [{ text: S3, y: 699, parts: [{ x: 40 }] }, { text: S5, y: 526, parts: [{ x: 40 }] }]]
    expect(dest(associateImages(secs(), [photo({ kind: 'reference' })], pages).sections)).toEqual([0])
  })

  it('une ligne sous la photo mais hors de son emprise horizontale n’est pas sa légende', () => {
    const pages = [[], [{ text: S3, y: 699, parts: [{ x: 40 }] }, { text: S5, y: 526, parts: [{ x: 400 }] }]]
    expect(dest(associateImages(secs(), [photo()], pages).sections)).toEqual([0])
  })

  it('un long paragraphe sous la photo n’est pas une légende', () => {
    const long = `${S5} ${'Continuer en rond selon le motif. '.repeat(8)}`
    const secsLong = [{ id: 's', title: 'I', steps: [{ t: S3 }, { t: long }] }]
    const pages = [[], [{ text: S3, y: 699, parts: [{ x: 40 }] }, { text: long, y: 526, parts: [{ x: 40 }] }]]
    expect(dest(associateImages(secsLong, [photo()], pages).sections)).toEqual([0])
  })

  it('une légende dessous qui ne correspond à aucune étape : on retombe sur la ligne du dessus', () => {
    const pages = [[], [{ text: S3, y: 699, parts: [{ x: 40 }] }, { text: '9. Photo : Hobbii', y: 526, parts: [{ x: 40 }] }]]
    expect(dest(associateImages(secs(), [photo()], pages).sections)).toEqual([0])
  })
})

// M6 : une région vectorielle `reference` qui ENGLOBE des photos déjà extraites (cadre de page, bandeau,
// cadre de photos : Dragon, Hurricane, Bonnet, Zig-Zag) n'est qu'un second rendu de ces photos. Elle ne
// va ni dans le fil ni en galerie. Une région authentique (schéma, légende) reste inchangée.
describe('associateImages : régions qui englobent des photos (M6)', () => {
  const photoA = { src: 'data:photoA', page: 1, x: 100, y: 600, w: 200, h: 200 } // 100..250 pt, 450..600 pt
  const photoB = { src: 'data:photoB', page: 1, x: 300, y: 600, w: 200, h: 200 }
  const region = (o) => ({ src: 'data:region', page: 1, kind: 'reference', ...o })
  const gallerySrcs = (r) => r.gallery.map((g) => g.src)
  const none = [[]]

  it('un cadre qui contient deux photos n’est ni en galerie ni sous une étape', () => {
    const frame = region({ x: 40, y: 700, w: 700, h: 600 }) // 40..565 pt, 250..700 pt
    const r = associateImages([], [photoA, photoB, frame], none)
    expect(gallerySrcs(r)).toEqual(['data:photoA', 'data:photoB'])
  })

  it('une région qui couvre presque toute la page et contient une photo est écartée (page entière)', () => {
    const page = region({ x: 0, y: 800, w: 794, h: 1123, pageW: 794, pageH: 1123 }) // A4, 96 dpi
    expect(gallerySrcs(associateImages([], [photoA, page], none))).toEqual(['data:photoA'])
  })

  it('une région pleine page SANS photo dessous reste (page entière de schéma)', () => {
    const page = region({ x: 0, y: 800, w: 794, h: 1123, pageW: 794, pageH: 1123 })
    expect(gallerySrcs(associateImages([], [{ ...photoA, page: 2 }, page], [[], []]))).toContain('data:region')
  })

  it('une SEULE photo dans une région plus petite que la page ne suffit pas (figure annotée : Anders p5)', () => {
    const figure = region({ x: 40, y: 800, w: 600, h: 900, pageW: 794, pageH: 1123 }) // contient la photo, 0,53 de la page
    expect(gallerySrcs(associateImages([], [photoA, figure], none)).sort()).toEqual(['data:photoA', 'data:region'])
  })

  it('une image répétée (logo) dans une région n’est pas une photo qu’elle englobe (Arctic p4)', () => {
    const logo = { ...photoA, src: 'data:logo', repeated: true }
    const logoB = { ...photoB, src: 'data:logo2', repeated: true }
    const diagram = region({ x: 40, y: 700, w: 700, h: 600 })
    expect(gallerySrcs(associateImages([], [logo, logoB, diagram], none))).toContain('data:region')
  })

  it('une région qui n’est presque qu’un fragment de photo (rendu rogné) est écartée', () => {
    const big = { ...photoA, w: 400, h: 200 } // 100..400 pt, 450..600 pt
    const crop = region({ x: 150, y: 560, w: 200, h: 100 }) // 150..300 pt, 485..560 pt : dans la photo
    expect(gallerySrcs(associateImages([], [big, crop], none))).toEqual(['data:photoA'])
  })

  it('une région sans photo dessous reste en galerie (schéma de mesures, légende)', () => {
    const schema = region({ x: 40, y: 300, w: 300, h: 200 })
    expect(gallerySrcs(associateImages([], [photoA, schema], none)).sort()).toEqual(['data:photoA', 'data:region'])
  })

  it('une région qui ne frôle qu’un coin d’une photo n’est pas écartée', () => {
    const corner = region({ x: 230, y: 480, w: 300, h: 200 }) // 230..455 pt, 330..480 pt : effleure le bas de la photo
    expect(gallerySrcs(associateImages([], [photoA, corner], none)).sort()).toEqual(['data:photoA', 'data:region'])
  })

  it('une zone de police de symboles qui couvre une photo n’est pas écartée (placesZoneImage)', () => {
    const zone = region({ x: 40, y: 800, w: 700, h: 900, symbolFont: true, page: 1 })
    expect(gallerySrcs(associateImages([], [photoA, photoB, zone], none))).toContain('data:region')
  })

  it('une grille (kind grid) posée sur une photo n’est pas concernée', () => {
    const grid = region({ x: 40, y: 700, w: 700, h: 600, kind: 'grid' })
    expect(gallerySrcs(associateImages([], [photoA, grid], none))).toContain('data:region')
  })
})

// Petit gilet à torsades p4 : le titre « TORSADE » est DANS l'image de son diagramme, donc jamais
// « au-dessus » d'elle ; elle partait sous la dernière étape de la page précédente.
describe('associateImages — région qui contient son titre', () => {
  const note = (t) => ({ t, c: [], note: true })
  const secs = [
    { id: 'fin', title: 'FINITIONS', steps: [{ t: 'Coudre les boutons.', c: [] }] },
    { id: 'los', title: 'LOSANGE', steps: [note('= 1 m. jersey envers')] },
    { id: 'tor', title: 'TORSADE', steps: [note('22 38')] },
  ]
  const pages = [
    [{ text: 'Page 1', x: 40, y: 700, size: 10 }],
    [{ text: 'FINITIONS', x: 40, y: 300, size: 12 }, { text: 'Coudre les boutons.', x: 40, y: 280, size: 10 }],
    [{ text: 'LOSANGE', x: 76, y: 623, size: 12 }, { text: 'TORSADE', x: 365, y: 623, size: 12 }],
  ]
  const region = (o) => ({ page: 3, y: 631, h: 335, kind: 'reference', pageW: 794, pageH: 1123, ...o })

  it('va sous la partie dont le titre est en haut de la région', () => {
    const { sections: out } = associateImages(
      secs,
      [region({ src: 'los', x: 76, w: 220 }), region({ src: 'tor', x: 357, w: 148 })],
      pages,
    )
    expect(out[2].steps[0].imgs).toEqual(['tor'])
    expect(out[1].steps[0].imgs).toEqual(['los'])
    expect(out[0].steps[0].imgs).toBeUndefined()
  })

  it('un cadre plus large que la moitié de la page ne compte pas (encadré, tableau)', () => {
    const wide = region({ src: 'cadre', x: 357, w: 500 })
    const before = associateImages(secs, [{ ...wide, kind: undefined }], pages)
    expect(associateImages(secs, [wide], pages)).toEqual(before)
  })
})

// Photo d'étape sous un nom de technique : son texte est dans l'aide-mémoire, plus dans les parties du
// patron. Le format n'admet pas d'image dans une technique, elle va en galerie, jamais sous l'étape
// d'une partie voisine que la remontée ligne à ligne finirait par trouver.
describe('associateImages : photos d’un chapitre de l’aide-mémoire', () => {
  const row = (text, y) => ({ text, size: 9, y, x: 50, parts: [{ x: 50, w: 200, str: text }] })
  const doc = () => [
    [row('Cover', 700)],
    [row('Welcome', 700), row('Take a cup of tea and read the pattern once before you start.', 688)],
    [row('Garter stitch', 700), row('Knit every row of the piece until the end.', 688)],
    [row('Back panel', 700), row('Cast on forty stitches with the thick needles.', 688)],
  ]
  const parts = () => [
    { title: 'Welcome', kind: 'autre', steps: [{ t: 'Take a cup of tea and read the pattern once before you start.' }] },
    { title: 'Back panel', kind: 'corps', steps: [{ t: 'Cast on forty stitches with the thick needles.' }] },
  ]
  const photo = (page) => ({ src: `p${page}`, page, x: 50, y: 600, w: 200, h: 100 })
  it('la photo du chapitre part en galerie, celle de la partie suivante reste à sa place', () => {
    const { sections, gallery } = associateImages(parts(), [photo(3), photo(4)], doc(), {
      chapterStarts: [{ page: 2, y: 700 }],
    })
    expect(sections.map((s) => s.steps[0].imgs)).toEqual([undefined, ['p4']])
    expect(gallery.map((g) => g.src)).toEqual(['p3'])
  })
})

// Relecture du 24/12 : quand le tricot reprend par un rang, sans titre, le chapitre se ferme aussi pour
// les images. La section de repli n'a pas de ligne de titre : sans fin de chapitre explicite, les dessins
// des pages suivantes partaient en galerie jusqu'au prochain titre. Chaîne réelle, page inventée.
describe('associateImages : fin de chapitre sans titre', () => {
  const page = (rows, top = 760) => {
    let y = top
    return rows.map(([text, gap = 12, size = 9]) => ({ text, size, bold: false, x: 50, y: (y -= gap), parts: [{ x: 50, w: 300, text, str: text }] }))
  }
  const doc = (resume = []) => [
    page([['Lake vest', 0, 22], ['A soft vest to wear on cool evenings by the water.', 30]]),
    page([
      ['Back panel', 0, 14], ['Cast on 40 stitches with the thick needles and join them in the round.', 20],
      ['Row 1: slip the first stitch, then knit to the end.'],
    ]),
    page([
      ['What you need', 0, 20], ['Yarn: Soft Wool, 100 metres per 50 grams, held double.', 24], ['Buttons: 5 buttons, 15 mm in diameter', 24], ...resume,
      ['Row 1: knit all the stitches until you reach the end of the row.', 24],
      ['Row 2: purl all the stitches until you reach the end of the row.'],
    ]),
    page([['Row 3: knit two together along the whole of the row.'], ['Row 4: purl back and count the stitches you have left.']]),
  ]
  const image = (src, n, y) => ({ src, page: n, x: 50, y, w: 200, h: 100 })
  const run = (images, resume) => {
    const pages = doc(resume)
    const { reader, chapterStarts, chapterEnds } = buildReaderFromPages(pages.map((p) => p.map((l) => ({ ...l }))), { fileName: 'x.pdf' })
    const { sections, gallery } = associateImages(reader.sections, images, pages, { chapterStarts, chapterEnds })
    const held = sections.flatMap((s) => (s.steps || []).filter((st) => st.imgs).map((st) => [s.title, st.t.slice(0, 5), st.imgs]))
    return { held, gallery: gallery.map((g) => g.src) }
  }
  it('le dessin sous le rang 4, une page plus loin, va au rang 4', () => {
    expect(run([image('dessin', 4, 600)])).toEqual({ held: [['Instructions', 'Row 4', ['dessin']]], gallery: [] })
  })
  it('titre de partie en double, renuméroté par l\'import : le dessin suit quand même son rang', () => {
    expect(run([image('dessin', 4, 580)], [['Back panel', 24], ['Cast on 30 stitches with the thin needles this time around.']]))
      .toEqual({ held: [['Back panel (2)', 'Row 4', ['dessin']]], gallery: [] })
  })
  it('rang sans titre derrière un glossaire du chapitre : le dessin suit son rang', () => {
    expect(run([image('dessin', 4, 580)], [['Abbreviations', 24], ['K = knit'], ['P = purl']]))
      .toEqual({ held: [['Instructions', 'Row 4', ['dessin']]], gallery: [] })
  })
  it('la photo des boutons, avant la reprise, reste en galerie', () => {
    expect(run([image('boutons', 3, 715)])).toEqual({ held: [], gallery: ['boutons'] })
  })
})

// Cas réel, p48 à p75 : « Left side », légende de chaque diagramme, est aussi le titre d'une partie de l'encolure.
// Une image sous cette légende repartait dans l'encolure, puis dans le premier diagramme de même légende.
describe('légende qui reprend le titre d’une section passée', () => {
  const l = (text, y, size = 9) => ({ text, y, size, bold: false, parts: [{ x: 60, text }] })
  const pages = [
    [l('Example Sweater', 760, 24)],
    [l('Left side', 700, 20), l('Pick up 22 sts along the left edge of the neckline.', 680), l('Row 1: knit to the end of the row.', 660)],
    [l('Sleeves', 700, 20), l('Row 1: cast on 40 sts and join in the round.', 680), l('Left side', 600), l('Place the marker at the underarm.', 580)],
    [l('Finishing', 700, 20), l('Weave in all the loose ends.', 680), l('Left side', 600), l('Place the marker at the underarm.', 580)],
  ]
  const image = { src: 'IMG', page: 4, x: 60, y: 570, w: 100, h: 50 }
  const built = () => buildReaderFromPages(pages.map((p) => p.map((x) => ({ ...x }))), { fileName: 'x.pdf' })
  it('l’image reste dans la section en cours', () => {
    const { reader, sectionStarts } = built()
    expect(reader.sections.map((s) => s.title)).toEqual(expect.arrayContaining(['Left side', 'Sleeves', 'Finishing']))
    const { sections } = associateImages(reader.sections, [image], pages, { sectionStarts })
    expect(sections.filter((s) => s.steps.some((st) => st.imgs)).map((s) => s.title)).toEqual(['Finishing'])
  })
  it('entre deux rangs de même texte, celui de la section en cours est choisi', () => {
    const secs = ['Left side', 'Sleeves', 'Finishing'].map((title, i) => ({ id: `s${i}`, title, steps: [{ t: 'Row 1: cast on 40 sts and join.' }] }))
    const twice = [[l('Left side', 700), l('Sleeves', 500)], [l('Finishing', 700), l('Left side', 600), l('Row 1: cast on 40 sts and join.', 580)]]
    const sectionStarts = [{ page: 0, y: 700, id: 's0' }, { page: 0, y: 500, id: 's1' }, { page: 1, y: 700, id: 's2' }]
    const { sections } = associateImages(secs, [{ ...image, page: 2 }], twice, { sectionStarts })
    expect(sections.filter((s) => s.steps.some((st) => st.imgs)).map((s) => s.title)).toEqual(['Finishing'])
  })
  it('une légende lue AVANT sa section, dans une autre, n’est pas ce titre ; un sommaire en tête reste lu', () => {
    const secs = [{ id: 'a', title: 'Cable chart' }, { id: 'b', title: 'Right side' }]
    const lines = [[l('Right side', 700)], [l('Cable chart', 700), l('(right side)', 400)], [l('Right side', 600)]]
    const events = buildTitleEvents(secs, lines, [], [{ page: 1, y: 700, id: 'a' }, { page: 2, y: 600, id: 'b' }])
    expect(events.map((e) => [e.page, e.secIdx])).toEqual([[0, 1], [1, 0], [2, 1]])
  })
  it('deux titres à la même hauteur (deux colonnes) restent deux titres', () => {
    const secs = [{ id: 'a', title: 'Tête' }, { id: 'b', title: 'Corps' }]
    const events = buildTitleEvents(secs, [[l('Tête', 700), l('Corps', 700)]], [], [{ page: 0, y: 700, id: 'a' }, { page: 0, y: 700, id: 'b' }])
    expect(events.map((e) => e.secIdx).sort()).toEqual([0, 1])
  })
  it('un titre répété avant la section suivante reste un titre (section qui continue page suivante)', () => {
    const secs = [{ id: 'a', title: 'Left side' }, { id: 'b', title: 'Sleeves' }]
    const events = buildTitleEvents(secs, [[l('Left side', 700)], [l('Left side', 700), l('Sleeves', 300)]], [],
      [{ page: 0, y: 700, id: 'a' }, { page: 1, y: 300, id: 'b' }])
    expect(events.map((e) => e.secIdx)).toEqual([0, 0, 1])
  })
  it('une grille promue suit la section en cours', () => {
    const { reader, sectionStarts } = built()
    const out = promoteGridSections(reader, [{ ...image, kind: 'grid' }], pages, { sectionStarts })
    const titles = out.sections.map((s) => s.title)
    expect(titles.indexOf('Diagramme 1')).toBe(titles.indexOf('Finishing') + 1)
  })
})
