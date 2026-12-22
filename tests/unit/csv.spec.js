// Unitaire — export CSV (séparateur « ; », guillemets, échappement).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { toCsv, downloadCsv } from '@/utils/csv'

const cap = vi.hoisted(() => ({ native: false, writeFile: vi.fn(), getUri: vi.fn(), share: vi.fn() }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => cap.native }, registerPlugin: () => ({}) }))
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: cap.writeFile, getUri: cap.getUri },
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
}))
vi.mock('@capacitor/share', () => ({ Share: { share: cap.share } }))

describe('toCsv', () => {
  it('joint les cellules par « ; » et les lignes par CRLF', () => {
    const csv = toCsv(['a', 'b'], [['1', '2'], ['3', '4']])
    expect(csv).toBe('a;b\r\n1;2\r\n3;4')
  })

  it('protège les cellules contenant ; " ou retour ligne', () => {
    const csv = toCsv(['x'], [['a;b'], ['dit "ok"'], ['deux\nlignes']])
    expect(csv).toBe('x\r\n"a;b"\r\n"dit ""ok"""\r\n"deux\nlignes"')
  })

  it('rend les valeurs nulles/indéfinies comme cellules vides', () => {
    expect(toCsv(['a', 'b'], [[null, undefined]])).toBe('a;b\r\n;')
  })

  it('convertit les nombres en chaînes', () => {
    expect(toCsv(['n'], [[42], [0]])).toBe('n\r\n42\r\n0')
  })

  // Protège : une chaîne lue comme formule par le tableur est neutralisée, un nombre négatif reste un nombre.
  it('préfixe d’une apostrophe les chaînes commençant par = + - @ tabulation ou retour chariot', () => {
    expect(toCsv(['x'], [['=1+1'], ['+A1'], ['-2+3'], ['@SUM(A1)'], ['\tx'], ['\rx']])).toBe(
      'x\r\n\'=1+1\r\n\'+A1\r\n\'-2+3\r\n\'@SUM(A1)\r\n\'\tx\r\n"\'\rx"',
    )
    expect(toCsv(['n'], [[-3], [-0.5]])).toBe('n\r\n-3\r\n-0.5')
  })
})

// Sur Android, la WebView ignore un lien « download » : le fichier doit passer par le partage.
describe('downloadCsv sur appareil', () => {
  beforeEach(() => {
    cap.native = true
    cap.writeFile.mockReset().mockResolvedValue({})
    cap.getUri.mockReset().mockResolvedValue({ uri: 'file:///cache/x.csv' })
    cap.share.mockReset().mockResolvedValue({})
  })

  it('écrit le CSV (BOM, UTF-8) en cache puis ouvre le partage', async () => {
    // Android ne dit pas si le partage a abouti : on n'affirme donc rien.
    expect(await downloadCsv('x.csv', 'é;b')).toBe(false)
    expect(cap.writeFile).toHaveBeenCalledWith({ path: 'x.csv', data: '\uFEFFé;b', directory: 'CACHE', encoding: 'utf8' })
    expect(cap.share).toHaveBeenCalledWith({ files: ['file:///cache/x.csv'], title: 'x.csv' })
  })

  it('n’est pas un échec quand le partage est annulé', async () => {
    cap.share.mockRejectedValue(new Error('Share canceled'))
    expect(await downloadCsv('x.csv', 'a')).toBe(false)
  })

  it('laisse remonter un échec d’écriture', async () => {
    cap.writeFile.mockRejectedValue(new Error('disque plein'))
    await expect(downloadCsv('x.csv', 'a')).rejects.toThrow('disque plein')
    expect(cap.share).not.toHaveBeenCalled()
  })
})
