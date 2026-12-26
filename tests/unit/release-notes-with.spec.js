import { describe, it, expect } from 'vitest'
import { resolveReleaseNotes } from '@/content/release-notes'

describe('journal des nouveautés : reprise d’une version', () => {
  it.each(['fr', 'en', 'de', 'es'])('%s : la 1.6.1 reprend la 1.6.0', (lang) => {
    const { notes } = resolveReleaseNotes(lang)
    expect(notes.find((e) => e.version === '1.6.1').with).toBe('1.6.0')
    expect(notes.find((e) => e.version === '1.6.0').notes.length).toBeGreaterThan(1)
  })
})
