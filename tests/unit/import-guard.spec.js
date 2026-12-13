// Unitaire — garde d'exclusion mutuelle import↔synchro MD (cf. import-guard.js).
import { afterEach, describe, expect, it } from 'vitest'
import { beginImport, endImport, isImportRunning } from '@/backup/import-guard'

afterEach(() => {
  // Le compteur est module-level (partagé entre tests) : on ne le laisse jamais
  // levé d'un test à l'autre, même si le test a échoué avant son propre endImport().
  while (isImportRunning()) endImport()
})

describe('import-guard', () => {
  it('faux par défaut, vrai entre beginImport et endImport', () => {
    expect(isImportRunning()).toBe(false)
    beginImport()
    expect(isImportRunning()).toBe(true)
    endImport()
    expect(isImportRunning()).toBe(false)
  })

  it('endImport sans beginImport préalable ne lève pas', () => {
    expect(() => endImport()).not.toThrow()
    expect(isImportRunning()).toBe(false)
    // Le compteur ne descend pas sous zéro : une levée en trop ne mange pas la pose suivante.
    endImport()
    beginImport()
    expect(isImportRunning()).toBe(true)
  })

  it('deux détenteurs qui se chevauchent : la levée du premier ne lève pas la garde du second', () => {
    beginImport() // écran d'import unique
    beginImport() // lot dont l'analyse finit en arrière-plan
    endImport() // le lot se termine
    expect(isImportRunning()).toBe(true)
    endImport() // l'écran se ferme
    expect(isImportRunning()).toBe(false)
  })
})
