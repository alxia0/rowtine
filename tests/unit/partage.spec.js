// @vitest-environment jsdom
// Unitaire — enregistrer le badge et les photos d'un projet dans `Partage/` (intent du
// 29/11/2026), et la migration des `.nomedia` qui rend ce dossier visible à la galerie
// sans y rendre les photos de la sauvegarde (gallery-visibility.js).
import { describe, it, expect, beforeEach } from 'vitest'
import { MemoryBackupStorage } from '@/backup/memory-storage'
import { writeToPartage, partageBadgeName, partagePhotoName, PARTAGE_DIR } from '@/backup/partage'
import { hideBackupPhotosFromGallery } from '@/backup/gallery-visibility'
import { hash8 } from '@/backup/naming'
import { hasBackup, readBackup } from '@/backup/restore'
import { backupAll } from '@/backup/orchestrator'
import { PROBES, decideBase } from '@/backup/folder-base'

const JPG = 'data:image/jpeg;base64,/9j/AAAA'
const JPG2 = 'data:image/jpeg;base64,/9j/BBBB'
const PNG = 'data:image/png;base64,iVBORw=='

// Journal ordonné des écritures, suppressions et renommages.
function spyOps(s) {
  const ops = []
  for (const name of ['writeFile', 'remove', 'rename', 'mkdir']) {
    const fn = s[name].bind(s)
    s[name] = async (...args) => {
      ops.push([name, args[0], name === 'rename' ? args[1] : undefined])
      return fn(...args)
    }
  }
  return ops
}

describe('noms des images de Partage/', () => {
  it('badge-<slug>.jpg ; photo : <slug>-photo-<empreinte du contenu>.jpg', () => {
    expect(partageBadgeName('Pull Torsadé', JPG)).toBe('badge-pull-torsade.jpg')
    expect(partagePhotoName('Pull Torsadé', JPG)).toBe(`pull-torsade-photo-${hash8('/9j/AAAA')}.jpg`)
  })

  it('même image = même nom (pas de doublon), image différente = autre nom (jamais écrasée)', () => {
    expect(partagePhotoName('Pull', JPG)).toBe(partagePhotoName('Pull', JPG))
    expect(partagePhotoName('Pull', JPG2)).not.toBe(partagePhotoName('Pull', JPG))
  })

  it("l'extension suit le type réel de l'image (une photo PNG reste un .png)", () => {
    expect(partagePhotoName('Châle', PNG)).toMatch(/^chale-photo-[0-9a-f]{8}\.png$/)
  })

  it('une image illisible est refusée', () => {
    expect(() => partageBadgeName('X', 'pas une image')).toThrow()
    expect(() => partagePhotoName('X', 'pas une image')).toThrow()
  })
})

// Scénario de perte du 30/11 (revue) : la photo 2 est enregistrée, puis supprimée de l'appli ;
// l'ancienne photo 3 prend le rang 2. Avec un nom au rang, l'enregistrer écrasait la seule
// copie de l'autre image. Avec un nom au contenu, les deux fichiers restent.
describe('deux images différentes au même rang ne s’écrasent pas', () => {
  it('enregistrer, supprimer de l’appli, réenregistrer la suivante : les deux restent dans Partage/', async () => {
    const storage = new MemoryBackupStorage()
    let photos = [JPG, JPG2, PNG]
    await writeToPartage(storage, [{ name: partagePhotoName('Pull', photos[1]), dataUrl: photos[1] }])
    photos = [JPG, PNG] // la photo 2 est supprimée de l'appli, PNG prend son rang
    await writeToPartage(storage, [{ name: partagePhotoName('Pull', photos[1]), dataUrl: photos[1] }])
    const names = (await storage.readdir(PARTAGE_DIR)).map((e) => e.name)
    expect(names).toHaveLength(2)
    expect(await storage.readFile(`${PARTAGE_DIR}/${partagePhotoName('Pull', JPG2)}`, { encoding: 'base64' })).toBe('/9j/BBBB')
  })
})

describe('writeToPartage', () => {
  let storage
  beforeEach(() => {
    storage = new MemoryBackupStorage()
  })

  it('écrit les octets de chaque image dans Partage/, sans .nomedia', async () => {
    const res = await writeToPartage(storage, [
      { name: 'badge-pull.jpg', dataUrl: JPG },
      { name: 'pull-photo-2.png', dataUrl: PNG },
    ])
    expect(res).toEqual({ written: 2 })
    expect(await storage.readFile('Partage/badge-pull.jpg', { encoding: 'base64' })).toBe('/9j/AAAA')
    expect(await storage.readFile('Partage/pull-photo-2.png', { encoding: 'base64' })).toBe('iVBORw==')
    expect((await storage.readdir(PARTAGE_DIR)).map((e) => e.name).sort()).toEqual(['badge-pull.jpg', 'pull-photo-2.png'])
  })

  it('un badge réenregistré écrase le précédent : pas de doublon', async () => {
    await writeToPartage(storage, [{ name: partageBadgeName('Pull', JPG), dataUrl: JPG }])
    await writeToPartage(storage, [{ name: partageBadgeName('Pull', JPG2), dataUrl: JPG2 }])
    expect((await storage.readdir(PARTAGE_DIR)).map((e) => e.name)).toEqual(['badge-pull.jpg'])
    expect(await storage.readFile('Partage/badge-pull.jpg', { encoding: 'base64' })).toBe('/9j/BBBB')
  })

  it('progression : un appel par image, dans l’ordre', async () => {
    const seen = []
    await writeToPartage(storage, [1, 2, 3].map((n) => ({ name: `p-${n}.jpg`, dataUrl: JPG })), {
      onProgress: (p) => seen.push(p),
    })
    expect(seen).toEqual([
      { done: 1, total: 3 },
      { done: 2, total: 3 },
      { done: 3, total: 3 },
    ])
  })

  it('une image illisible dans la sélection : rien n’est écrit', async () => {
    await expect(
      writeToPartage(storage, [
        { name: 'a.jpg', dataUrl: JPG },
        { name: 'b.jpg', dataUrl: 'data:,texte' },
      ]),
    ).rejects.toThrow()
    expect(await storage.exists(PARTAGE_DIR)).toBe(false)
  })

  it('installation 1.5.1 : la migration passe AVANT l’enregistrement, jamais une image sous le .nomedia racine', async () => {
    await storage.writeFile('Projets/pull [7]/projet.json', '{}')
    await storage.mkdir('Patrons')
    await storage.writeFile('.nomedia', '')
    const ops = spyOps(storage)
    await writeToPartage(storage, [{ name: 'badge-pull.jpg', dataUrl: JPG }])
    const rootRemoval = ops.findIndex(([op, p]) => op === 'remove' && p === '.nomedia')
    const image = ops.findIndex(([op, p]) => op === 'writeFile' && p === 'Partage/badge-pull.jpg')
    const markers = ['Projets/.nomedia', 'Patrons/.nomedia'].map((m) => ops.findIndex(([op, p]) => op === 'writeFile' && p === m))
    for (const m of markers) {
      expect(m).toBeGreaterThanOrEqual(0)
      expect(m).toBeLessThan(rootRemoval)
    }
    expect(image).toBeGreaterThan(rootRemoval)
    expect(await storage.exists('.nomedia')).toBe(false)
  })

  it('retrait du .nomedia racine impossible : rien n’est enregistré dans Partage/', async () => {
    await storage.writeFile('.nomedia', '')
    storage.remove = async () => {
      throw new Error('suppression impossible : .nomedia')
    }
    await expect(writeToPartage(storage, [{ name: 'badge-pull.jpg', dataUrl: JPG }])).rejects.toThrow('suppression impossible')
    expect(await storage.exists(PARTAGE_DIR)).toBe(false)
  })

  it('dossier encore vide (aucune sauvegarde) : ne crée aucun dossier de données, hasBackup reste faux', async () => {
    await writeToPartage(storage, [{ name: 'badge-pull.jpg', dataUrl: JPG }])
    expect((await storage.readdir('')).map((e) => e.name)).toEqual([PARTAGE_DIR])
    expect(await hasBackup(storage)).toBe(false)
  })
})

describe('hideBackupPhotosFromGallery (migration 1.5.1 → 1.5.2)', () => {
  let storage
  beforeEach(() => {
    storage = new MemoryBackupStorage()
  })

  it('pose un .nomedia dans chaque dossier de photos EXISTANT, n’en crée aucun', async () => {
    await storage.mkdir('Projets')
    await storage.mkdir('Outils')
    await hideBackupPhotosFromGallery(storage)
    expect(await storage.exists('Projets/.nomedia')).toBe(true)
    expect(await storage.exists('Outils/.nomedia')).toBe(true)
    expect(await storage.exists('Patrons')).toBe(false)
    expect(await storage.exists('Laines')).toBe(false)
  })

  it('range dans Laines/ les photos de laine restées à la racine, Laines/ marqué avant la première', async () => {
    await storage.writeFile('laine-photo-aaaa1111.jpg', '/9j/', { encoding: 'base64' })
    await storage.writeFile('laine-photo-bbbb2222.jpg.part', '/9j/', { encoding: 'base64' })
    await storage.writeFile('.nomedia', '')
    const ops = spyOps(storage)
    const res = await hideBackupPhotosFromGallery(storage)
    expect(res).toEqual({ legacyFailed: [] })
    const marker = ops.findIndex(([op, p]) => op === 'writeFile' && p === 'Laines/.nomedia')
    const copy = ops.findIndex(([op, p]) => op === 'writeFile' && p === 'Laines/laine-photo-aaaa1111.jpg')
    const sourceGone = ops.findIndex(([op, p]) => op === 'remove' && p === 'laine-photo-aaaa1111.jpg')
    const rootRemoval = ops.findIndex(([op, p]) => op === 'remove' && p === '.nomedia')
    expect(marker).toBeGreaterThanOrEqual(0)
    expect(copy).toBeGreaterThan(marker)
    expect(sourceGone).toBeGreaterThan(copy)
    expect(rootRemoval).toBeGreaterThan(sourceGone)
    expect(await storage.exists('laine-photo-aaaa1111.jpg')).toBe(false)
    expect(await storage.readFile('Laines/laine-photo-aaaa1111.jpg', { encoding: 'base64' })).toBe('/9j/')
    // Un résidu d'écriture n'est pas une photo : il reste où il est.
    expect(await storage.exists('laine-photo-bbbb2222.jpg.part')).toBe(true)
  })

  it('copie identique déjà dans Laines/ : la source part sans réécriture', async () => {
    await storage.writeFile('laine-photo-aaaa1111.jpg', '/9j/', { encoding: 'base64' })
    await storage.writeFile('Laines/laine-photo-aaaa1111.jpg', '/9j/', { encoding: 'base64' })
    const ops = spyOps(storage)
    await hideBackupPhotosFromGallery(storage)
    expect(ops.some(([op, p]) => op === 'writeFile' && p === 'Laines/laine-photo-aaaa1111.jpg')).toBe(false)
    expect(await storage.exists('laine-photo-aaaa1111.jpg')).toBe(false)
  })

  // Destination tronquée laissée par une exécution interrompue (fichier vide, ou début du
  // fichier seulement) : elle n'est PAS prise pour la copie, elle est réécrite, et la source
  // ne part qu'après une réécriture vérifiée.
  for (const [cas, truncated] of [
    ['vide', ''],
    ['coupée', '/9j/'],
  ]) {
    it(`destination ${cas} déjà présente : réécrite avec la source, source effacée seulement après`, async () => {
      await storage.writeFile('laine-photo-aaaa1111.jpg', '/9j/AAAA', { encoding: 'base64' })
      await storage.writeFile('Laines/laine-photo-aaaa1111.jpg', truncated, { encoding: 'base64' })
      const ops = spyOps(storage)
      const res = await hideBackupPhotosFromGallery(storage)
      expect(res.legacyFailed).toEqual([])
      expect(await storage.readFile('Laines/laine-photo-aaaa1111.jpg', { encoding: 'base64' })).toBe('/9j/AAAA')
      const rewrite = ops.findIndex(([op, p]) => op === 'writeFile' && p === 'Laines/laine-photo-aaaa1111.jpg')
      const sourceGone = ops.findIndex(([op, p]) => op === 'remove' && p === 'laine-photo-aaaa1111.jpg')
      expect(rewrite).toBeGreaterThanOrEqual(0)
      expect(sourceGone).toBeGreaterThan(rewrite)
      expect(await storage.exists('laine-photo-aaaa1111.jpg')).toBe(false)
    })
  }

  it('copie tronquée : la source reste à la racine, intacte', async () => {
    await storage.writeFile('laine-photo-aaaa1111.jpg', '/9j/AAAA', { encoding: 'base64' })
    const write = storage.writeFile.bind(storage)
    storage.writeFile = (path, data, opts) =>
      path.startsWith('Laines/laine-photo-') ? write(path, '/9j/', opts) : write(path, data, opts)
    const res = await hideBackupPhotosFromGallery(storage)
    expect(res.legacyFailed).toEqual(['laine-photo-aaaa1111.jpg'])
    expect(await storage.readFile('laine-photo-aaaa1111.jpg', { encoding: 'base64' })).toBe('/9j/AAAA')
  })

  it('un échec sur une photo n’arrête ni les autres, ni la sauvegarde ; la racine perd quand même son .nomedia', async () => {
    await storage.writeFile('laine-photo-aaaa1111.jpg', '/9j/', { encoding: 'base64' })
    await storage.writeFile('laine-photo-cccc3333.jpg', '/9j/', { encoding: 'base64' })
    await storage.writeFile('.nomedia', '')
    const read = storage.readFile.bind(storage)
    storage.readFile = async (path, opts) => {
      if (path === 'laine-photo-aaaa1111.jpg') throw new Error('lecture impossible')
      return read(path, opts)
    }
    const stats = await backupAll(storage, { projects: [], libraryPatterns: [], yarns: [], keepIds: { projects: [], patterns: [] } })
    expect(stats.written).toBeGreaterThan(0)
    expect(await storage.exists('laine-photo-aaaa1111.jpg')).toBe(true)
    expect(await storage.exists('laine-photo-cccc3333.jpg')).toBe(false)
    // (`Laines/laine-photo-cccc3333.jpg`, que plus aucune laine ne référence ici, part ensuite
    // avec le ménage des orphelines de la même sauvegarde : comportement voulu.)
    expect(await storage.exists('.nomedia')).toBe(false)
  })

  it('la photo de laine rangée se restaure toujours', async () => {
    const yarns = [{ id: 1, name: 'Mérinos', photo: JPG }]
    const snap = { projects: [], libraryPatterns: [], yarns, keepIds: { projects: [], patterns: [] } }
    await backupAll(storage, snap)
    // Simule une sauvegarde d'avant le 21/08 : la photo à la racine, pas dans Laines/.
    const name = (await storage.readdir('Laines')).find((e) => e.name.startsWith('laine-photo-')).name
    await storage.rename(`Laines/${name}`, name)
    await storage.remove('Laines')
    await storage.writeFile('.nomedia', '')
    await hideBackupPhotosFromGallery(storage)
    expect(await storage.exists(`Laines/${name}`)).toBe(true)
    const restored = await readBackup(storage)
    expect(restored.yarns[0].photo).toBe(JPG)
  })
})

describe('Partage/ n’est pas une donnée de la sauvegarde', () => {
  it('ne fait pas partie des sondes de désignation du dossier', () => {
    expect(PROBES).not.toContain(PARTAGE_DIR)
  })

  it('un dossier choisi qui ne contient que Partage/ n’est pas adopté comme dossier de données', () => {
    // probeHits ne contient que des sondes : Partage/ n'y figure jamais, la décision
    // retombe sur le sous-dossier « Rowtine ».
    expect(decideBase({ name: 'Documents', rowtineChildExists: false, probeHits: [] })).toBe('Rowtine')
  })

  it('la restauration ignore Partage/ : même résultat avec ou sans', async () => {
    const snap = {
      projects: [{ id: 7, name: 'Pull', photos: [JPG], sections: [], counters: [], sessions: [], diagrams: [], instancePattern: null }],
      libraryPatterns: [],
      yarns: [],
      keepIds: { projects: [7], patterns: [] },
    }
    const without = new MemoryBackupStorage()
    await backupAll(without, snap)
    const withPartage = new MemoryBackupStorage()
    await backupAll(withPartage, snap)
    await writeToPartage(withPartage, [
      { name: partageBadgeName('Pull', JPG2), dataUrl: JPG2 },
      { name: partagePhotoName('Pull', JPG), dataUrl: JPG },
    ])
    const a = await readBackup(without)
    const b = await readBackup(withPartage)
    expect(b).toEqual(a)
    expect(b.errors).toBeUndefined()
  })
})
