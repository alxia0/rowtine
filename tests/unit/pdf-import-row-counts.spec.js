import { describe, it, expect } from 'vitest'
import { attachRowCounts } from '@/utils/pdf-import/row-counts'
import { buildReaderFromPages } from '@/utils/pdf-import/assemble'

const line = (y, ...parts) => ({ text: parts.map(([, t]) => t).join(' '), y, size: 8, bold: false, parts: parts.map(([x, text]) => ({ x, text })) })
const left = [
  line(400, [51, '1.)'], [85, 'bc avec 6 ms']), line(390, [51, '2.)'], [85, '*2 ms aug*']),
  line(380, [51, '3.)'], [85, '20 ms, 2 ms aug,']), line(370, [85, '2 ms aug, 20 ms']),
]
const texts = (page) => attachRowCounts([page])[0].map((l) => l.text)

describe('attachRowCounts : comptes de mailles dans une colonne à part', () => {
  it('chaque compte rejoint le rang de même hauteur, y compris collé à la colonne voisine', () => {
    const page = [
      ...left,
      line(420, [227, 'Placer les yeux.']), line(400.2, [205, '(6)']), line(395, [227, 'Couper le fil,']),
      line(390, [201, '(12)']), line(385, [227, 'le passer à travers.']), line(370, [201, '(55)'], [227, '4.)'], [261, '9 ms'], [382, '(9)']),
    ]
    expect(texts(page)).toEqual([
      '1.) bc avec 6 ms (6)', '2.) *2 ms aug* (12)', '3.) 20 ms, 2 ms aug,', '2 ms aug, 20 ms (55)',
      'Placer les yeux.', 'Couper le fil,', 'le passer à travers.', '4.) 9 ms (9)',
    ])
    expect(attachRowCounts([page])[0].at(-1).parts[0]).toEqual({ x: 227, text: '4.)' })
  })
  it('un compte sans rang à sa hauteur, ou dont le rang porte déjà un compte, reste où il est', () => {
    const page = [...left, line(360, [51, '4.) 6 ms (6)']), line(400, [205, '(6)']), line(390, [205, '(12)']), line(380, [205, '(18)']), line(360, [205, '(7)']), line(340, [51, '5.) 3 ms']), line(345, [205, '(8)']), line(320, [201, '(9)']), line(320, [227, 'Coudre.'])]
    expect(texts(page).slice(-6)).toEqual(['4.) 6 ms (6)', '(7)', '5.) 3 ms', '(8)', '(9)', 'Coudre.'])
  })
  it('moins de trois comptes : la page n’est pas touchée', () => {
    const page = [...left, line(400, [205, '(6)']), line(390, [205, '(12)'])]
    expect(attachRowCounts([page])[0]).toBe(page)
  })
  it('« (1) (2) (3) » : des repères de liste, pas des comptes ; la page n’est pas touchée', () => {
    const page = [...left, line(390, [205, '(2)']), line(400, [205, '(1)']), line(380, [205, '(3)']), line(370, [205, '(9)'])]
    expect(attachRowCounts([page])[0]).toBe(page)
    const counts = [...left, line(400, [205, '(1)']), line(390, [205, '(2)']), line(380, [205, '(4)'])]
    expect(texts(counts)[0]).toBe('1.) bc avec 6 ms (1)')
  })
  it('deux comptes à la même hauteur : un seul par rang, l’autre reste où il est', () => {
    const page = [...left, line(400, [205, '(6)']), line(400, [225, '(7)']), line(390, [205, '(12)']), line(370, [205, '(55)'])]
    expect(texts(page)).toEqual(['1.) bc avec 6 ms (6)', '2.) *2 ms aug* (12)', '3.) 20 ms, 2 ms aug,', '2 ms aug, 20 ms (55)', '(7)'])
  })
  it('deux rangs à la même hauteur : le compte rejoint le plus proche à sa gauche', () => {
    const page = [...left, line(400, [130, '1.) 9 ms']), line(400, [205, '(6)']), line(390, [205, '(12)']), line(370, [205, '(55)'])]
    expect(texts(page)).toContain('1.) 9 ms (6)')
    expect(texts([...page].reverse())).toContain('1.) 9 ms (6)')
    expect(texts(page)[0]).toBe('1.) bc avec 6 ms')
  })
  it('dans le patron importé, le compte est sur son rang et pas dans la phrase voisine', () => {
    const page = [
      { ...line(440, [51, 'TÊTE']), size: 12, bold: true }, ...left,
      line(405, [227, 'Couper le fil, le passer à travers']), line(400, [205, '(6)']), line(395, [227, 'les mailles et serrer.']),
      line(390, [205, '(12)']), line(370, [201, '(55)']),
    ]
    const out = JSON.stringify(buildReaderFromPages([page], { fileName: 'x.pdf' }).reader)
    for (const t of ['bc avec 6 ms (6)', '*2 ms aug* (12)', '20 ms (55)', 'à travers les mailles']) expect(out).toContain(t)
  })
  // « 1.) *1 ms, aug, k1 » + « (4) » : « k1 (4) » n'est ni « 1 maille en T1, 4 en T2 », ni une preuve de 2 tailles.
  const counted = (...head) => buildReaderFromPages([[
    ...head,
    { ...line(440, [51, 'TÊTE']), size: 12, bold: true },
    line(400, [51, '1.)'], [85, '2 ms aug, k1']), line(390, [51, '2.)'], [85, '4 ms aug, k1']), line(380, [51, '3.)'], [85, '6 ms aug, k1']),
    line(400, [205, '(4)']), line(390, [205, '(8)']), line(380, [205, '(12)']),
  ]], { fileName: 'x.pdf' }).reader
  const row = (r) => r.sections.flatMap((s) => s.steps).find((s) => s.t.includes('2 ms aug'))
  it('« k1 » suivi du compte « (4) » : pas de tailles inventées', () => {
    const r = counted()
    expect(r.sizeLabels).toEqual(['Taille unique'])
    expect(row(r).t).toBe('1.) 2 ms aug, k1 (4)')
  })
  it('patron à deux tailles : le compte ne devient pas la valeur de la seconde taille', () => {
    const r = counted(line(470, [51, 'Tailles : S (M)']), line(460, [51, 'Monter 20 (24) mailles.']))
    expect(r.sizeLabels).toEqual(['S', 'M'])
    expect(row(r)).toMatchObject({ t: '1.) 2 ms aug, k1 (4)' })
    expect(row(r).c || []).toEqual([])
  })
})
