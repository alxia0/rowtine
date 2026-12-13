import { describe, it, expect, vi, afterEach } from 'vitest'

const pickAndDecodeMock = vi.hoisted(() => vi.fn())
const pickImagesMock = vi.hoisted(() => vi.fn())
const decodeUriMock = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/core', () => ({
  registerPlugin: () => ({
    pickAndDecode: (...args) => pickAndDecodeMock(...args),
    pickImages: (...args) => pickImagesMock(...args),
    decodeUri: (...args) => decodeUriMock(...args),
  }),
  Capacitor: { isNativePlatform: () => true },
}))

import { pickAndDecodeGalleryImage, pickGalleryImageUris, decodeGalleryUri } from '@/native/image-decode'

afterEach(() => {
  vi.clearAllMocks()
})

describe('pickAndDecodeGalleryImage', () => {
  it('renvoie la dataUrl du plugin', async () => {
    pickAndDecodeMock.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,AAAA' })
    await expect(pickAndDecodeGalleryImage()).resolves.toBe('data:image/jpeg;base64,AAAA')
  })

  it('sélecteur annulé (dataUrl null) → null', async () => {
    pickAndDecodeMock.mockResolvedValue({ dataUrl: null })
    await expect(pickAndDecodeGalleryImage()).resolves.toBeNull()
  })

  it('échec de décodage du plugin → propage le rejet', async () => {
    pickAndDecodeMock.mockRejectedValue(new Error('décodage impossible'))
    await expect(pickAndDecodeGalleryImage()).rejects.toThrow('décodage impossible')
  })
})

describe('pickGalleryImageUris', () => {
  it('appelle pickImages avec max et rend les URI', async () => {
    pickImagesMock.mockResolvedValue({ uris: ['content://a', 'content://b'] })
    await expect(pickGalleryImageUris(20)).resolves.toEqual(['content://a', 'content://b'])
    expect(pickImagesMock).toHaveBeenCalledWith({ max: 20 })
  })

  it('liste vide ou absente (annulation) → []', async () => {
    pickImagesMock.mockResolvedValueOnce({ uris: [] })
    await expect(pickGalleryImageUris(5)).resolves.toEqual([])
    pickImagesMock.mockResolvedValueOnce({})
    await expect(pickGalleryImageUris(5)).resolves.toEqual([])
  })

  it('rejet du plugin → propage', async () => {
    pickImagesMock.mockRejectedValue(new Error('UNSUPPORTED_API'))
    await expect(pickGalleryImageUris(5)).rejects.toThrow('UNSUPPORTED_API')
  })
})

describe('decodeGalleryUri', () => {
  it('appelle decodeUri avec uri et rend la dataUrl', async () => {
    decodeUriMock.mockResolvedValue({ dataUrl: 'data:image/jpeg;base64,BBBB' })
    await expect(decodeGalleryUri('content://a')).resolves.toBe('data:image/jpeg;base64,BBBB')
    expect(decodeUriMock).toHaveBeenCalledWith({ uri: 'content://a' })
  })

  it('dataUrl absente → null', async () => {
    decodeUriMock.mockResolvedValue({})
    await expect(decodeGalleryUri('content://a')).resolves.toBeNull()
  })

  it('rejet du plugin → propage', async () => {
    decodeUriMock.mockRejectedValue(new Error('décodage impossible : x'))
    await expect(decodeGalleryUri('content://a')).rejects.toThrow('décodage impossible')
  })
})
