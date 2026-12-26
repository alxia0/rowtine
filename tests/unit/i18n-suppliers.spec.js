// Textes du lot Fournisseurs dans les 4 langues : chaque clé utilisée par le code existe,
// n'est ni vide ni égale à sa clé, et le français n'a aucun tiret cadratin ou demi-cadratin.
// Résolution contre les JSON BRUTS (pas d'instance i18n) : son repli sur l'anglais masquerait
// une clé manquante en allemand ou en espagnol.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import fr from '@/i18n/fr.json'
import en from '@/i18n/en.json'
import de from '@/i18n/de.json'
import es from '@/i18n/es.json'

const LANGUES = [['fr', fr], ['en', en], ['de', de], ['es', es]]
const resoudre = (m, k) => k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), m)

// Clés lues dans le code : t('suppliers.x'), t('supplierSelect.x'), t('expenses.tabX').
function clesDuCode() {
  const racine = path.resolve(__dirname, '../../src')
  const cles = new Set()
  const parcourir = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) parcourir(p)
      else if (/\.(vue|js)$/.test(e.name)) {
        const src = fs.readFileSync(p, 'utf-8')
        for (const m of src.matchAll(/['"`]((?:suppliers|supplierSelect)\.[A-Za-z]+|expenses\.tab[A-Za-z]*|settings\.export\.(?:yarn|tool)\.(?:supplier|shop))['"`]/g)) cles.add(m[1])
      }
    }
  }
  parcourir(racine)
  return [...cles].sort()
}

const CLES = ['settings.export.yarn.supplier', 'expenses.tabExpenses', 'expenses.tabSuppliers', 'expenses.tabsLabel', ...clesDuCode()]

describe('textes du lot Fournisseurs', () => {
  it('le code référence bien des clés (le balayage ne tourne pas à vide)', () => {
    expect(CLES.length).toBeGreaterThan(25)
    expect(CLES).toContain('suppliers.deleteMessage')
  })

  it.each(LANGUES)('toutes les clés existent, non vides, en %s', (locale, messages) => {
    for (const k of new Set(CLES)) {
      const v = resoudre(messages, k)
      expect(typeof v, `${k} en ${locale}`).toBe('string')
      expect(v.trim(), `${k} en ${locale} vide`).not.toBe('')
      expect(v, `${k} en ${locale} = sa clé`).not.toBe(k)
    }
  })

  it('français : ni tiret cadratin ni demi-cadratin dans les textes fournisseurs', () => {
    for (const k of new Set(CLES)) expect(resoudre(fr, k), k).not.toMatch(/[\u2013\u2014]/)
  })
})
