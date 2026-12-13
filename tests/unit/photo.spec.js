// @vitest-environment jsdom
// Décision produit du 04/09/2026, option (a) : pickImage() ne passe PLUS par le prompt
// natif CameraSource.Prompt du plugin @capacitor/camera. Cause racine (mesurée sur le
// Huawei le 04/09) : sur le chemin galerie, LegacyCameraFlow.java (v8.2.2) ré-encode TOUT
// en JPEG côté natif SANS remplissage — un PNG transparent devient un JPEG opaque fond
// noir AVANT d'atteindre la webview (octets identiques avec et sans fillRect en aval :
// l'alpha est cuite dans les pixels). Le geste « galerie » passe donc par un input
// fichier (le sélecteur système livre les octets D'ORIGINE), le geste « appareil photo »
// reste au plugin natif (photos opaques, pas de problème d'alpha). Les anciens tests de
// localisation des promptLabel* sont caducs : la feuille de choix est désormais MAISON
// (PhotoSourceSheet.vue, libellés vue-i18n couverts par photo-source-sheet.spec.js) et
// le plugin est appelé SANS aucun promptLabel*. Le seam e2e (VITE_E2E/__E2E_PHOTO__)
// reste EN TÊTE de pickImage, inchangé — non testable ici (VITE_E2E undefined en test),
// vérifié à la relecture.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'

const getPhotoMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAAA' }),
)
vi.mock('@capacitor/camera', () => ({
  Camera: { getPhoto: (...args) => getPhotoMock(...args) },
  CameraResultType: { DataUrl: 'dataUrl' },
  CameraSource: { Camera: 'CAMERA' },
}))
// Store photo-source mocké : la feuille maison (askSource → 'gallery' | 'camera' | null)
// est couverte en isolation par photo-source-store.spec.js et photo-source-sheet.spec.js.
const askSourceMock = vi.hoisted(() => vi.fn())
vi.mock('@/stores/photo-source', () => ({
  usePhotoSourceStore: () => ({ askSource: (...args) => askSourceMock(...args) }),
}))
// resizeDataUrl réel non nécessaire ici : on vérifie les arguments de l'appel, pas le
// pipeline de redimensionnement (déjà couvert par tests/unit/image-resize.spec.js).
const resizeDataUrlMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue('data:image/jpeg;base64,RESIZED'),
)
vi.mock('@/utils/image-resize', () => ({ resizeDataUrl: (...args) => resizeDataUrlMock(...args) }))

const isNativeMock = vi.hoisted(() => vi.fn(() => false))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: (...args) => isNativeMock(...args) },
}))
const pickAndDecodeGalleryImageMock = vi.hoisted(() => vi.fn())
const pickGalleryImageUrisMock = vi.hoisted(() => vi.fn())
const decodeGalleryUriMock = vi.hoisted(() => vi.fn())
vi.mock('@/native/image-decode', () => ({
  pickAndDecodeGalleryImage: (...args) => pickAndDecodeGalleryImageMock(...args),
  pickGalleryImageUris: (...args) => pickGalleryImageUrisMock(...args),
  decodeGalleryUri: (...args) => decodeGalleryUriMock(...args),
}))
const snackbarShowMock = vi.hoisted(() => vi.fn())
vi.mock('@/stores/snackbar', () => ({
  useSnackbarStore: () => ({ show: (...args) => snackbarShowMock(...args) }),
}))
vi.mock('@/i18n', () => ({ default: { global: { t: (key) => key } } }))

import { fileToDataUrl, pickImage, pickPhotosForGallery } from '@/utils/photo'

// Stub de l'input fichier, au motif du stub canvas d'image-resize.spec.js : createElement
// espionné ne remplace QUE l'input — le rendu Vue (et tout autre createElement) continue
// de créer ses vrais éléments. Le faux input capture les écouteurs change/cancel posés
// par pickImage ; le test les déclenche avec un `files` factice.
const realCreateElement = document.createElement.bind(document)

function stubFileInput(files) {
  const listeners = {}
  const fake = {
    type: '',
    accept: '',
    files,
    click: vi.fn(),
    addEventListener: (ev, fn) => {
      listeners[ev] = fn
    },
  }
  vi.spyOn(document, 'createElement').mockImplementation((tag, ...rest) =>
    tag === 'input' ? fake : realCreateElement(tag, ...rest),
  )
  return { fake, listeners }
}

// FileReader stubé : readAsDataURL résout en microtask avec une data URL factice —
// jsdom ne lit pas les vrais octets (et le fichier du test n'en a pas).
class FakeFileReader {
  readAsDataURL(_file) {
    this.result = 'data:image/png;base64,ORIG'
    queueMicrotask(() => this.onload?.())
  }
}

beforeEach(() => {
  getPhotoMock.mockClear().mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAAA' })
  resizeDataUrlMock.mockClear().mockResolvedValue('data:image/jpeg;base64,RESIZED')
  askSourceMock.mockReset()
  isNativeMock.mockReset().mockReturnValue(false)
  pickAndDecodeGalleryImageMock.mockReset()
  pickGalleryImageUrisMock.mockReset()
  decodeGalleryUriMock.mockReset()
  snackbarShowMock.mockClear()
  vi.stubGlobal('FileReader', FakeFileReader)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('pickImage — chemin « appareil photo » (plugin natif, sans prompt natif)', () => {
  it("askSource → 'camera' : getPhoto en source Camera, AUCUN promptLabel*, puis resizeDataUrl", async () => {
    askSourceMock.mockResolvedValue('camera')

    const result = await pickImage()

    expect(askSourceMock).toHaveBeenCalledTimes(1)
    expect(getPhotoMock).toHaveBeenCalledTimes(1)
    const opts = getPhotoMock.mock.calls[0][0]
    expect(opts.source).toBe('CAMERA') // CameraSource.Camera du mock
    expect(opts.allowEditing).toBe(false)
    expect(opts.resultType).toBe('dataUrl')
    expect(opts.quality).toBe(80)
    expect(opts.width).toBe(1600)
    // La feuille maison remplace le prompt natif : plus AUCUN libellé à passer au plugin.
    expect('promptLabelHeader' in opts).toBe(false)
    expect('promptLabelPhoto' in opts).toBe(false)
    expect('promptLabelPicture' in opts).toBe(false)
    expect('promptLabelCancel' in opts).toBe(false)
    expect(resizeDataUrlMock).toHaveBeenCalledWith('data:image/jpeg;base64,AAAA', 1280, 0.8)
    expect(result).toBe('data:image/jpeg;base64,RESIZED')
  })

  it('échec/annulation du plugin → null (le try/catch tient toujours)', async () => {
    askSourceMock.mockResolvedValue('camera')
    getPhotoMock.mockRejectedValueOnce(new Error('cancelled'))
    await expect(pickImage()).resolves.toBeNull()
  })

  it('photo sans dataUrl → null', async () => {
    askSourceMock.mockResolvedValue('camera')
    getPhotoMock.mockResolvedValueOnce({})
    await expect(pickImage()).resolves.toBeNull()
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
  })
})

describe('pickImage — annulation à la feuille maison', () => {
  it('askSource → null : renvoie null sans toucher au plugin ni au redimensionneur', async () => {
    askSourceMock.mockResolvedValue(null)

    await expect(pickImage()).resolves.toBeNull()

    expect(getPhotoMock).not.toHaveBeenCalled()
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
  })
})

describe('pickImage — chemin « galerie » (input fichier, octets d’origine)', () => {
  it('crée un input file accept image/*, le clique ; change+File → lecture puis resizeDataUrl(…, 1280, 0.8)', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { fake, listeners } = stubFileInput([{ name: 'croquis.png', type: 'image/png' }])

    const promise = pickImage()
    await flushPromises() // laisse askSource résoudre, l'input se créer et se cliquer

    expect(fake.type).toBe('file')
    expect(fake.accept).toBe('image/*')
    expect(fake.click).toHaveBeenCalledTimes(1)
    expect(getPhotoMock).not.toHaveBeenCalled() // la galerie ne passe PAS par le plugin

    listeners.change()
    await expect(promise).resolves.toBe('data:image/jpeg;base64,RESIZED')
    // Le dataUrl LIT le fichier d'origine (FileReader stubé), puis borne/aplatit :
    expect(resizeDataUrlMock).toHaveBeenCalledWith('data:image/png;base64,ORIG', 1280, 0.8)
  })

  it('cancel du sélecteur système → null, aucun redimensionnement', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { listeners } = stubFileInput([])

    const promise = pickImage()
    await flushPromises()

    listeners.cancel()
    await expect(promise).resolves.toBeNull()
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
  })

  it('change sans fichier → null (garde files vide)', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { listeners } = stubFileInput([])

    const promise = pickImage()
    await flushPromises()

    listeners.change()
    await expect(promise).resolves.toBeNull()
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
  })

  it('échec de lecture du fichier → null (try/catch global du chemin galerie)', async () => {
    askSourceMock.mockResolvedValue('gallery')
    class FailingReader {
      readAsDataURL(_file) {
        queueMicrotask(() => this.onerror?.())
      }
    }
    vi.stubGlobal('FileReader', FailingReader)
    const { listeners } = stubFileInput([{ name: 'corrompu.png', type: 'image/png' }])

    const promise = pickImage()
    await flushPromises()

    listeners.change()
    await expect(promise).resolves.toBeNull()
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
  })
})

describe('pickImage — chemin « galerie » : fichier HEIC/HEIF non supporté', () => {
  it('type MIME image/heic → message affiché, ni lecture ni resizeDataUrl, résout null', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { listeners } = stubFileInput([{ name: 'photo.heic', type: 'image/heic' }])

    const promise = pickImage()
    await flushPromises()

    listeners.change()
    const result = await promise

    expect(result).toBeNull()
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
    expect(snackbarShowMock).toHaveBeenCalledWith('photo.heicNotSupported')
  })

  it('type MIME image/heif → message affiché', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { listeners } = stubFileInput([{ name: 'photo.heif', type: 'image/heif' }])

    const promise = pickImage()
    await flushPromises()

    listeners.change()
    await expect(promise).resolves.toBeNull()
    expect(snackbarShowMock).toHaveBeenCalledWith('photo.heicNotSupported')
  })

  it('type MIME vide mais extension .heic (sélecteur qui ne renseigne pas le type) → message affiché', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { listeners } = stubFileInput([{ name: 'IMG_1234.HEIC', type: '' }])

    const promise = pickImage()
    await flushPromises()

    listeners.change()
    await expect(promise).resolves.toBeNull()
    expect(snackbarShowMock).toHaveBeenCalledWith('photo.heicNotSupported')
  })

  it('photo JPEG normale → aucun message, chemin inchangé', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { listeners } = stubFileInput([{ name: 'photo.jpg', type: 'image/jpeg' }])

    const promise = pickImage()
    await flushPromises()

    listeners.change()
    await expect(promise).resolves.toBe('data:image/jpeg;base64,RESIZED')
    expect(snackbarShowMock).not.toHaveBeenCalled()
  })
})

describe('pickImage — chemin « galerie » sur plateforme native (décodage OS)', () => {
  it('plateforme native : décodage direct, sans input fichier ni resizeDataUrl', async () => {
    askSourceMock.mockResolvedValue('gallery')
    isNativeMock.mockReturnValue(true)
    pickAndDecodeGalleryImageMock.mockResolvedValue('data:image/jpeg;base64,NATIF')

    await expect(pickImage()).resolves.toBe('data:image/jpeg;base64,NATIF')

    expect(pickAndDecodeGalleryImageMock).toHaveBeenCalledTimes(1)
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
    expect(snackbarShowMock).not.toHaveBeenCalled()
  })

  it('sélecteur natif annulé → null, aucun message', async () => {
    askSourceMock.mockResolvedValue('gallery')
    isNativeMock.mockReturnValue(true)
    pickAndDecodeGalleryImageMock.mockResolvedValue(null)

    await expect(pickImage()).resolves.toBeNull()
    expect(snackbarShowMock).not.toHaveBeenCalled()
  })

  it('échec de décodage natif → null ET message affiché (au lieu d’un cadre vide silencieux)', async () => {
    askSourceMock.mockResolvedValue('gallery')
    isNativeMock.mockReturnValue(true)
    pickAndDecodeGalleryImageMock.mockRejectedValue(new Error('décodage impossible'))

    await expect(pickImage()).resolves.toBeNull()
    expect(snackbarShowMock).toHaveBeenCalledWith('photo.importFailed')
  })

  it('rejet UNSUPPORTED_API (Android 7/8) → repli sur le chemin web, sans message', async () => {
    askSourceMock.mockResolvedValue('gallery')
    isNativeMock.mockReturnValue(true)
    // Le plugin rejette AVANT d'ouvrir le moindre sélecteur : sur ces appareils
    // ImageDecoder n'existe pas, l'input fichier reprend la main (JPEG/PNG).
    const err = new Error('décodage indisponible sous Android 9 (API 25)')
    err.code = 'UNSUPPORTED_API'
    pickAndDecodeGalleryImageMock.mockRejectedValue(err)
    const { fake, listeners } = stubFileInput([{ name: 'croquis.png', type: 'image/png' }])

    const promise = pickImage()
    await flushPromises()

    expect(fake.click).toHaveBeenCalledTimes(1)
    listeners.change()
    await expect(promise).resolves.toBe('data:image/jpeg;base64,RESIZED')
    expect(snackbarShowMock).not.toHaveBeenCalled()
  })
})

describe('pickImage, 4e choix optionnel (extra)', () => {
  it('relaie extraLabel à askSource() et renvoie "extra" sans toucher au plugin ni au redimensionneur', async () => {
    askSourceMock.mockResolvedValue('extra')

    const result = await pickImage('Depuis le PDF du patron')

    expect(askSourceMock).toHaveBeenCalledWith('Depuis le PDF du patron')
    expect(result).toBe('extra')
    expect(getPhotoMock).not.toHaveBeenCalled()
    expect(resizeDataUrlMock).not.toHaveBeenCalled()
  })

  it('sans argument, askSource() est appelé avec null par défaut (comportement existant)', async () => {
    askSourceMock.mockResolvedValue(null)
    await pickImage()
    expect(askSourceMock).toHaveBeenCalledWith(null)
  })
})

describe('fileToDataUrl — lecture du File en data URL (seam DOM du chemin galerie)', () => {
  it('résout avec reader.result après readAsDataURL(file)', async () => {
    const file = { name: 'croquis.png', type: 'image/png' }
    await expect(fileToDataUrl(file)).resolves.toBe('data:image/png;base64,ORIG')
  })
})

describe('pickPhotosForGallery', () => {
  const nativeGallery = () => {
    askSourceMock.mockResolvedValue('gallery')
    isNativeMock.mockReturnValue(true)
  }

  it('natif : 3 URI, 3 décodages → 3 photos dans l’ordre, progression 0/3 d’emblée puis 1/3, 2/3, 3/3', async () => {
    nativeGallery()
    pickGalleryImageUrisMock.mockResolvedValue(['u1', 'u2', 'u3'])
    decodeGalleryUriMock.mockImplementation(async (u) => `data:${u}`)
    const onProgress = vi.fn()

    const res = await pickPhotosForGallery(null, { onProgress })

    expect(res).toEqual({ photos: ['data:u1', 'data:u2', 'data:u3'], failed: 0, truncated: 0 })
    expect(onProgress.mock.calls.map((c) => c[0])).toEqual([
      // Avant le premier décodage : la progression s'affiche tout de suite, pas au bout d'une photo.
      { done: 0, total: 3 },
      { done: 1, total: 3 },
      { done: 2, total: 3 },
      { done: 3, total: 3 },
    ])
  })

  it('feuille fermée → null, aucun sélecteur', async () => {
    askSourceMock.mockResolvedValue(null)
    await expect(pickPhotosForGallery(null)).resolves.toBeNull()
    expect(pickGalleryImageUrisMock).not.toHaveBeenCalled()
  })

  it('sélecteur natif annulé (liste vide) → null', async () => {
    nativeGallery()
    pickGalleryImageUrisMock.mockResolvedValue([])
    await expect(pickPhotosForGallery(null)).resolves.toBeNull()
    expect(decodeGalleryUriMock).not.toHaveBeenCalled()
  })

  it('la 2e photo rejette → 2 photos dans l’ordre, failed 1', async () => {
    nativeGallery()
    pickGalleryImageUrisMock.mockResolvedValue(['u1', 'u2', 'u3'])
    decodeGalleryUriMock.mockImplementation(async (u) => {
      if (u === 'u2') throw new Error('illisible')
      return `data:${u}`
    })
    const onProgress = vi.fn()

    const res = await pickPhotosForGallery(null, { onProgress })

    expect(res).toEqual({ photos: ['data:u1', 'data:u3'], failed: 1, truncated: 0 })
    expect(onProgress).toHaveBeenCalledTimes(4)
  })

  it('25 URI → 20 décodées seulement, truncated 5', async () => {
    nativeGallery()
    pickGalleryImageUrisMock.mockResolvedValue(Array.from({ length: 25 }, (_, i) => `u${i}`))
    decodeGalleryUriMock.mockImplementation(async (u) => `data:${u}`)

    const res = await pickPhotosForGallery(null)

    expect(pickGalleryImageUrisMock).toHaveBeenCalledWith(20)
    expect(decodeGalleryUriMock).toHaveBeenCalledTimes(20)
    expect(res.photos).toHaveLength(20)
    expect(res.truncated).toBe(5)
    expect(res.failed).toBe(0)
  })

  it('appareil photo : une photo puis cropFn(photo)', async () => {
    askSourceMock.mockResolvedValue('camera')
    const cropFn = vi.fn().mockResolvedValue('data:image/jpeg;base64,CROPPED')

    const res = await pickPhotosForGallery(cropFn)

    expect(cropFn).toHaveBeenCalledWith('data:image/jpeg;base64,RESIZED')
    expect(res).toEqual({ photos: ['data:image/jpeg;base64,CROPPED'], failed: 0, truncated: 0 })
    expect(pickGalleryImageUrisMock).not.toHaveBeenCalled()
  })

  it('appareil photo : recadrage annulé → null', async () => {
    askSourceMock.mockResolvedValue('camera')
    const cropFn = vi.fn().mockResolvedValue(null)
    await expect(pickPhotosForGallery(cropFn)).resolves.toBeNull()
  })

  it('web : input multiple, chaque fichier via resizeDataUrl, HEIC compté dans failed', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { fake, listeners } = stubFileInput([
      { name: 'a.jpg', type: 'image/jpeg' },
      { name: 'b.heic', type: 'image/heic' },
      { name: 'c.png', type: 'image/png' },
    ])
    const onProgress = vi.fn()

    const promise = pickPhotosForGallery(null, { onProgress })
    await flushPromises()
    expect(fake.multiple).toBe(true)
    expect(fake.click).toHaveBeenCalledTimes(1)
    listeners.change()
    const res = await promise

    expect(res).toEqual({
      photos: ['data:image/jpeg;base64,RESIZED', 'data:image/jpeg;base64,RESIZED'],
      failed: 1,
      truncated: 0,
    })
    expect(resizeDataUrlMock).toHaveBeenCalledTimes(2)
    expect(resizeDataUrlMock).toHaveBeenCalledWith('data:image/png;base64,ORIG', 1280, 0.8)
    expect(onProgress.mock.calls.map((c) => c[0])).toEqual([
      { done: 0, total: 3 },
      { done: 1, total: 3 },
      { done: 2, total: 3 },
      { done: 3, total: 3 },
    ])
  })

  it('web : sélecteur annulé → null', async () => {
    askSourceMock.mockResolvedValue('gallery')
    const { listeners } = stubFileInput([])
    const promise = pickPhotosForGallery(null)
    await flushPromises()
    listeners.cancel()
    await expect(promise).resolves.toBeNull()
  })

  it('natif : échec du sélecteur (autre qu’UNSUPPORTED_API) → null ET message, comme pickImage', async () => {
    nativeGallery()
    pickGalleryImageUrisMock.mockRejectedValue(new Error('sélecteur indisponible'))
    await expect(pickPhotosForGallery(null)).resolves.toBeNull()
    expect(snackbarShowMock).toHaveBeenCalledWith('photo.importFailed')
    expect(decodeGalleryUriMock).not.toHaveBeenCalled()
  })

  it('natif : sélecteur annulé (liste vide) → aucun message', async () => {
    nativeGallery()
    pickGalleryImageUrisMock.mockResolvedValue([])
    await expect(pickPhotosForGallery(null)).resolves.toBeNull()
    expect(snackbarShowMock).not.toHaveBeenCalled()
  })

  // Android 7 et 8 : seul chemin possible, le pont natif rejette avant d'ouvrir un sélecteur.
  it('natif : rejet UNSUPPORTED_API (Android 7/8) → repli sur l’input fichier, les photos reviennent, sans message', async () => {
    nativeGallery()
    const err = new Error('décodage indisponible sous Android 9 (API 25)')
    err.code = 'UNSUPPORTED_API'
    pickGalleryImageUrisMock.mockRejectedValue(err)
    const { fake, listeners } = stubFileInput([
      { name: 'a.jpg', type: 'image/jpeg' },
      { name: 'b.png', type: 'image/png' },
    ])
    const onProgress = vi.fn()

    const promise = pickPhotosForGallery(null, { onProgress })
    await flushPromises()
    expect(fake.multiple).toBe(true)
    expect(fake.click).toHaveBeenCalledTimes(1)
    listeners.change()
    const res = await promise

    expect(res).toEqual({
      photos: ['data:image/jpeg;base64,RESIZED', 'data:image/jpeg;base64,RESIZED'],
      failed: 0,
      truncated: 0,
    })
    expect(decodeGalleryUriMock).not.toHaveBeenCalled()
    expect(snackbarShowMock).not.toHaveBeenCalled()
    expect(onProgress).toHaveBeenLastCalledWith({ done: 2, total: 2 })
  })
})

// WebView Chromium avant 113 (Android 7 et 8 non mis à jour) : pas d'événement `cancel` sur
// l'input fichier. Sans repli, annuler laissait la promesse pendante et le bouton « Ajouter une
// photo » désactivé. Repli : la fenêtre reprend le focus au retour du sélecteur ; sans fichier
// une seconde plus tard, c'est une annulation.
describe('pickPhotosForGallery, web : annulation sans événement cancel', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    askSourceMock.mockResolvedValue('gallery')
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function track(promise) {
    const state = { settled: false, value: undefined }
    promise.then((v) => {
      state.settled = true
      state.value = v
    })
    return state
  }

  it('la fenêtre reprend le focus et aucun fichier n’arrive : null au bout d’une seconde', async () => {
    stubFileInput([])
    const res = track(pickPhotosForGallery(null))
    await flushPromises()
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(900)
    expect(res.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(res.settled).toBe(true)
    expect(res.value).toBeNull()
  })

  it('chemin normal : le fichier arrive après le retour du focus, avant le délai → les photos reviennent', async () => {
    const { listeners } = stubFileInput([{ name: 'a.jpg', type: 'image/jpeg' }])
    const promise = pickPhotosForGallery(null)
    await flushPromises()
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(300)
    listeners.change()
    await vi.advanceTimersByTimeAsync(2000)
    await expect(promise).resolves.toEqual({ photos: ['data:image/jpeg;base64,RESIZED'], failed: 0, truncated: 0 })
  })

  // Autre signal possible du sélecteur ouvert puis refermé : la page passe cachée puis visible.
  it('la page redevient visible (sans focus de la fenêtre) et aucun fichier n’arrive : null au bout d’une seconde', async () => {
    let visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    stubFileInput([])
    const res = track(pickPhotosForGallery(null))
    await flushPromises()
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(res.settled).toBe(false)
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(1100)
    expect(res.settled).toBe(true)
    expect(res.value).toBeNull()
  })

  it('un focus sans perte de focus préalable (sélecteur pas encore ouvert) ne vaut pas annulation', async () => {
    stubFileInput([])
    const res = track(pickPhotosForGallery(null))
    await flushPromises()
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(res.settled).toBe(false)
  })

  it('une fois le choix fait, les écouteurs de la fenêtre et de la page sont retirés', async () => {
    const { listeners } = stubFileInput([{ name: 'a.jpg', type: 'image/jpeg' }])
    const remove = vi.spyOn(window, 'removeEventListener')
    const removeDoc = vi.spyOn(document, 'removeEventListener')
    const promise = pickPhotosForGallery(null)
    await flushPromises()
    listeners.change()
    await promise
    const removed = remove.mock.calls.map((c) => c[0])
    expect(removed).toContain('focus')
    expect(removed).toContain('blur')
    expect(removeDoc.mock.calls.map((c) => c[0])).toContain('visibilitychange')
  })
})

