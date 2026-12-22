// @vitest-environment jsdom
// Les caractéristiques (`labels`) d'une laine survivent à la sauvegarde puis à la restauration.
// Aujourd'hui elles suivent seules (objet sérialisé entier) : ce test fait casser bruyamment une
// refactorisation qui listerait les champs un par un.
import { describe, it, expect } from 'vitest'
import { serializeYarns } from '@/backup/serialize'
import { deserializeYarns } from '@/backup/restore'

describe('sauvegarde des caractéristiques', () => {
  it('conserve les labels dans le fichier de sauvegarde', () => {
    const { files } = serializeYarns([{ id: 1, brand: 'Drops', labels: ['vegan', 'rws'] }])
    const data = files.find((f) => f.path === 'laines.json').data
    expect(JSON.parse(data)[0].labels).toEqual(['vegan', 'rws'])
  })

  // Aller-retour complet via `deserializeYarns` de restore.js (celui qu'appelle readBackup) :
  // il RECONSTRUIT chaque laine (migration des réservations), le genre de site qui perd un champ.
  it('conserve les labels après un aller-retour sauvegarde puis restauration', () => {
    const { files } = serializeYarns([{ id: 1, brand: 'Drops', labels: ['vegan', 'rws'] }])
    const data = files.find((f) => f.path === 'laines.json').data
    const restored = deserializeYarns(JSON.parse(data))
    expect(restored[0].labels).toEqual(['vegan', 'rws'])
  })

  // Les échantillons traversent aussi la reconstruction de deserializeYarns (restore.js).
  it('conserve les échantillons après un aller-retour sauvegarde puis restauration', () => {
    const swatches = [{ mode: 'flat', sizeMm: 4, stitches: 22, rows: 30 }]
    const { files } = serializeYarns([{ id: 1, brand: 'Drops', swatches }])
    const data = files.find((f) => f.path === 'laines.json').data
    expect(deserializeYarns(JSON.parse(data))[0].swatches).toEqual(swatches)
  })

  // Favori et note : même garde que les labels, pour qu'une reconstruction champ par champ ne
  // les perde pas à la restauration.
  it('conserve le favori et la note après un aller-retour sauvegarde puis restauration', () => {
    const { files } = serializeYarns([{ id: 1, brand: 'Drops', favorite: true, rating: 4 }])
    const data = files.find((f) => f.path === 'laines.json').data
    expect(deserializeYarns(JSON.parse(data))[0]).toMatchObject({ favorite: true, rating: 4 })
  })

  it('restaure une sauvegarde d’avant sans inventer de favori ni de note', () => {
    const { files } = serializeYarns([{ id: 1, brand: 'Drops' }])
    const data = files.find((f) => f.path === 'laines.json').data
    const restored = deserializeYarns(JSON.parse(data))[0]
    expect(restored.favorite).toBeUndefined()
    expect(restored.rating).toBeUndefined()
  })
})
