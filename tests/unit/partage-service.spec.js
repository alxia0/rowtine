// @vitest-environment jsdom
// Unitaire — `saveToPartage` (backup-service.js) : choix du stockage, accès perdu traité
// comme pour la sauvegarde, erreurs rendues sans exception, file partagée avec les
// sauvegardes. Le natif est mocké : seul l'appareil dira si la galerie indexe l'image.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryBackupStorage } from '@/backup/memory-storage'

const isNativePlatform = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: (...a) => isNativePlatform(...a) } }))

const hasFolder = vi.hoisted(() => vi.fn())
vi.mock('@/backup/saf-folder', () => ({ hasFolder: (...a) => hasFolder(...a) }))

// Le stockage SAF est remplacé par un stockage en mémoire, partagé avec le test.
const mem = vi.hoisted(() => ({ current: null }))
vi.mock('@/backup/saf-storage', () => ({
  SafBackupStorage: class {
    constructor() {
      return mem.current
    }
  },
}))

const isSyncRunning = vi.hoisted(() => vi.fn(() => false))
const whenSyncIdle = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/backup/patron-md-sync', () => ({ isSyncRunning: () => isSyncRunning(), whenSyncIdle: () => whenSyncIdle() }))

const backupAll = vi.hoisted(() => vi.fn())
vi.mock('@/backup/orchestrator', () => ({ backupAll: (...a) => backupAll(...a) }))
vi.mock('@/backup/collect', () => ({ collectBackupData: async () => ({}) }))
const isBackupPaused = vi.hoisted(() => vi.fn(async () => false))
vi.mock('@/backup/backup-pause', () => ({ isBackupPaused: (...a) => isBackupPaused(...a) }))
vi.mock('@/backup/restore', () => ({ hasBackup: async () => true }))
vi.mock('@/backup/backup-decision', () => ({ recordBackupDecision: async () => true }))
const writeManifest = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@/backup/backup-manifest', () => ({ writeManifest: (...a) => writeManifest(...a) }))

const { saveToPartage, runBackup } = await import('@/backup/backup-service')
const { isAutoBackupSuppressed } = await import('@/backup/auto-backup')

const JPG = 'data:image/jpeg;base64,/9j/AAAA'

beforeEach(() => {
  vi.clearAllMocks()
  mem.current = new MemoryBackupStorage()
  isNativePlatform.mockReturnValue(true)
  hasFolder.mockResolvedValue(true)
  isSyncRunning.mockImplementation(() => false)
  whenSyncIdle.mockImplementation(async () => {})
  isBackupPaused.mockImplementation(async () => false)
  writeManifest.mockImplementation(async () => true)
})

// Promesse réglée à la main : `gate.open()` la libère.
function gate() {
  let open
  const promise = new Promise((r) => (open = r))
  return { promise, open }
}

// Suit l'état d'une promesse sans l'attendre.
function track(promise) {
  const state = { settled: false, value: undefined }
  promise.then((v) => {
    state.settled = true
    state.value = v
  })
  return state
}

describe('saveToPartage', () => {
  it('écrit dans Partage/ du dossier désigné et rend le nombre d’images', async () => {
    const res = await saveToPartage([{ name: 'badge-pull.jpg', dataUrl: JPG }])
    expect(res).toEqual({ ok: true, written: 1 })
    expect(await mem.current.exists('Partage/badge-pull.jpg')).toBe(true)
  })

  it('accès au dossier perdu : skipped permission, rien écrit', async () => {
    hasFolder.mockResolvedValue(false)
    const res = await saveToPartage([{ name: 'badge-pull.jpg', dataUrl: JPG }])
    expect(res).toEqual({ ok: false, skipped: 'permission' })
    expect(await mem.current.exists('Partage')).toBe(false)
  })

  it('web (pas de pont SAF) : skipped web', async () => {
    isNativePlatform.mockReturnValue(false)
    expect(await saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])).toEqual({ ok: false, skipped: 'web' })
  })

  it('une erreur d’écriture est rendue, jamais levée', async () => {
    mem.current.writeFile = async () => {
      throw new Error('écriture impossible : Partage/a.jpg')
    }
    const res = await saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])
    expect(res).toEqual({ ok: false, error: 'écriture impossible : Partage/a.jpg' })
  })

  it('attend la sauvegarde en cours : jamais en même temps dans le dossier', async () => {
    let releaseBackup
    const events = []
    backupAll.mockImplementation(async () => {
      events.push('backup:start')
      await new Promise((r) => (releaseBackup = r))
      events.push('backup:end')
    })
    const mkdir = mem.current.mkdir.bind(mem.current)
    mem.current.mkdir = async (p) => {
      if (p === 'Partage') events.push('partage')
      return mkdir(p)
    }
    const backup = runBackup()
    const partage = saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])
    await vi.waitFor(() => expect(events).toContain('backup:start'))
    await new Promise((r) => setTimeout(r, 20))
    expect(events).toEqual(['backup:start'])
    releaseBackup()
    await backup
    await partage
    expect(events).toEqual(['backup:start', 'backup:end', 'partage'])
  })

  // Défaut vu sur le Huawei (02/12) : une sauvegarde complète dure plusieurs minutes (tous les
  // patron.json réécrits un à un), et l'enregistrement attendait la FIN de la file : bouton
  // grisé, aucun message, `Partage/` absent pendant 5 minutes. Il doit passer entre deux
  // opérations de la sauvegarde, sans jamais s'y mêler.
  it('pendant une sauvegarde : passe entre deux opérations du dossier, sans attendre la fin', async () => {
    const events = []
    let releaseBackup
    backupAll.mockImplementation(async (storage) => {
      events.push('backup:start')
      await storage.exists('Projets')
      await new Promise((r) => (releaseBackup = r))
      events.push('backup:op2')
      await storage.exists('Patrons')
      events.push('backup:suite') // la sauvegarde n'est pas finie : d'autres écritures suivraient
      await new Promise((r) => setTimeout(r, 20))
      events.push('backup:end')
    })
    const mkdir = mem.current.mkdir.bind(mem.current)
    mem.current.mkdir = async (p) => {
      if (p === 'Partage') events.push('partage')
      return mkdir(p)
    }
    const backup = runBackup()
    await vi.waitFor(() => expect(releaseBackup).toBeDefined())
    const partage = saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])
    releaseBackup()
    const res = await partage
    expect(res).toEqual({ ok: true, written: 1 })
    expect(events).not.toContain('backup:end')
    await backup
    expect(events).toEqual(['backup:start', 'backup:op2', 'partage', 'backup:suite', 'backup:end'])
    expect(await mem.current.exists('Partage/a.jpg')).toBe(true)
  })

  it('une sauvegarde qui n’ouvre plus le dossier rend quand même la main à l’enregistrement en attente', async () => {
    let releaseBackup
    backupAll.mockImplementation(async () => {
      await new Promise((r) => (releaseBackup = r))
    })
    const backup = runBackup()
    await vi.waitFor(() => expect(releaseBackup).toBeDefined())
    const partage = saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])
    releaseBackup()
    expect(await partage).toEqual({ ok: true, written: 1 })
    await backup
  })

  // A1 : l'enregistrement en attente à la fin de l'écriture du dossier part AVANT le second bloc
  // sous suppression (date, fiche d'identité). Sinon il tournait DANS la suppression, et toute
  // modification de la base faite pendant ce temps n'était jamais programmée pour la sauvegarde.
  it('un enregistrement en attente à la fin de l’écriture part hors suppression, avant la fiche', async () => {
    const events = []
    const hold = gate()
    let holding = false
    backupAll.mockImplementation(async () => {
      holding = true
      await hold.promise
    })
    writeManifest.mockImplementation(async (storage) => {
      events.push('manifest')
      await storage.exists('rowtine-sauvegarde.json')
      return true
    })
    const mkdir = mem.current.mkdir.bind(mem.current)
    mem.current.mkdir = async (p) => {
      if (p === 'Partage') events.push(isAutoBackupSuppressed() ? 'partage:suppression' : 'partage')
      return mkdir(p)
    }
    const backup = runBackup()
    await vi.waitFor(() => expect(holding).toBe(true))
    const partage = saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])
    hold.open()
    expect(await backup).toEqual({ ok: true })
    expect(await partage).toEqual({ ok: true, written: 1 })
    expect(events).toEqual(['partage', 'manifest'])
    // La fiche reçoit le stockage nu : ses écritures ne prêtent plus la main sous suppression.
    expect(writeManifest.mock.calls[0][0]).toBe(mem.current)
  })

  // A2 : une sauvegarde EN FILE (pas encore démarrée) ne doit pas non plus faire attendre un
  // second enregistrement jusqu'à sa fin (symptôme d'origine des 5 minutes).
  it('sauvegarde en file derrière un enregistrement : le second enregistrement n’attend pas sa fin', async () => {
    const p1Gate = gate()
    let p1Writing = false
    const writeFile = mem.current.writeFile.bind(mem.current)
    mem.current.writeFile = async (path, ...rest) => {
      if (path === 'Partage/p1.jpg') {
        p1Writing = true
        await p1Gate.promise
      }
      return writeFile(path, ...rest)
    }
    const hold = gate()
    let backupHolding = false
    backupAll.mockImplementation(async (storage) => {
      await storage.exists('Projets')
      backupHolding = true
      await hold.promise
    })
    const p1 = saveToPartage([{ name: 'p1.jpg', dataUrl: JPG }])
    await vi.waitFor(() => expect(p1Writing).toBe(true))
    const backup = runBackup()
    const p2 = track(saveToPartage([{ name: 'p2.jpg', dataUrl: JPG }]))
    p1Gate.open()
    expect(await p1).toEqual({ ok: true, written: 1 })
    await vi.waitFor(() => expect(p2.settled).toBe(true))
    expect(p2.value).toEqual({ ok: true, written: 1 })
    expect(backupHolding).toBe(true) // la sauvegarde n'est pas finie
    hold.open()
    expect(await backup).toEqual({ ok: true })
  })

  it('sauvegarde en file qui sort tôt (dossier restaurable) : l’enregistrement en attente part quand même', async () => {
    isBackupPaused.mockImplementation(async () => true)
    const p1Gate = gate()
    let p1Writing = false
    const writeFile = mem.current.writeFile.bind(mem.current)
    mem.current.writeFile = async (path, ...rest) => {
      if (path === 'Partage/p1.jpg') {
        p1Writing = true
        await p1Gate.promise
      }
      return writeFile(path, ...rest)
    }
    const p1 = saveToPartage([{ name: 'p1.jpg', dataUrl: JPG }])
    await vi.waitFor(() => expect(p1Writing).toBe(true))
    const backup = runBackup()
    const p2 = saveToPartage([{ name: 'p2.jpg', dataUrl: JPG }])
    p1Gate.open()
    expect(await p1).toEqual({ ok: true, written: 1 })
    expect(await backup).toEqual({ ok: false, skipped: 'restorable' })
    expect(await p2).toEqual({ ok: true, written: 1 })
  })

  // A6 : un enregistrement mis en attente pendant que la sauvegarde attend la fin d'une synchro,
  // puis sortie anticipée de la sauvegarde : il doit s'exécuter et se résoudre.
  it.each([
    ['restorable', () => isBackupPaused.mockImplementation(async () => true)],
    // Accès perdu pour la sauvegarde seulement (premier appel) : l'enregistrement, lui, le retrouve.
    ['permission', () => hasFolder.mockResolvedValueOnce(true).mockResolvedValueOnce(false)],
  ])('en attente pendant la synchro puis sortie anticipée (%s) : l’enregistrement part', async (skipped, arrange) => {
    arrange()
    const syncIdle = gate()
    isSyncRunning.mockImplementation(() => true)
    whenSyncIdle.mockImplementation(() => syncIdle.promise)
    const backup = runBackup()
    await vi.waitFor(() => expect(whenSyncIdle).toHaveBeenCalled())
    const partage = saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])
    syncIdle.open()
    expect(await backup).toEqual({ ok: false, skipped })
    expect(await partage).toEqual({ ok: true, written: 1 })
  })

  it('l’écriture de la sauvegarde échoue pendant qu’un enregistrement attend : il part quand même', async () => {
    const hold = gate()
    let holding = false
    backupAll.mockImplementation(async () => {
      holding = true
      await hold.promise
      throw new Error('écriture impossible : laines.json')
    })
    const backup = runBackup()
    await vi.waitFor(() => expect(holding).toBe(true))
    const partage = saveToPartage([{ name: 'a.jpg', dataUrl: JPG }])
    hold.open()
    expect(await backup).toEqual({ ok: false, error: 'écriture impossible : laines.json' })
    expect(await partage).toEqual({ ok: true, written: 1 })
  })

  // A4 : un enregistrement demandé à l'instant où la sauvegarde se termine (entre le dernier
  // contrôle de la file et la retombée du drapeau) ne doit pas rester en attente pour toujours.
  it('un enregistrement demandé dans l’instant final de la sauvegarde part quand même', async () => {
    isBackupPaused.mockImplementation(async () => true)
    for (let hops = 0; hops < 8; hops++) {
      const syncIdle = gate()
      isSyncRunning.mockImplementation(() => true)
      whenSyncIdle.mockImplementation(() => syncIdle.promise)
      const backup = runBackup()
      await vi.waitFor(() => expect(whenSyncIdle).toHaveBeenCalled())
      whenSyncIdle.mockClear()
      let late
      const first = saveToPartage([{ name: `a${hops}.jpg`, dataUrl: JPG }])
      let chain = first
      for (let i = 0; i < hops; i++) chain = chain.then((v) => v)
      const lateAsked = chain.then(() => {
        late = track(saveToPartage([{ name: `b${hops}.jpg`, dataUrl: JPG }]))
      })
      syncIdle.open()
      await backup
      await lateAsked
      await vi.waitFor(() => expect(late.settled, `${hops} microtâche(s)`).toBe(true), { timeout: 300 })
      expect(late.value).toEqual({ ok: true, written: 1 })
    }
  })
})
