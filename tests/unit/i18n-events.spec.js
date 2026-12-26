// Textes du lot Événements du calendrier dans les 4 langues : chaque clé utilisée par le code
// existe, n'est ni vide ni égale à sa clé, le français n'a aucun tiret cadratin ou demi-cadratin,
// et les messages à pluriel donnent la bonne forme pour 0, 1 et n.
// Résolution contre les JSON BRUTS (pas l'instance i18n de l'app) : son repli sur l'anglais
// masquerait une clé manquante en allemand ou en espagnol.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createI18n } from 'vue-i18n'
import fr from '@/i18n/fr.json'
import en from '@/i18n/en.json'
import de from '@/i18n/de.json'
import es from '@/i18n/es.json'

const LANGUES = [['fr', fr], ['en', en], ['de', de], ['es', es]]
const resoudre = (m, k) => k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), m)

// Clés lues dans le code : t('events.x'), t('stats.heatmap.x'), et celles bâties par gabarit
// (`events.errors.${reason}`, `stats.heatmap.level${n}`), qui n'ont pas de forme littérale.
function clesDuCode() {
  const racine = path.resolve(__dirname, '../../src')
  const cles = new Set()
  const parcourir = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name !== 'i18n' && e.name !== 'generated') parcourir(p)
      } else if (/\.(vue|js)$/.test(e.name)) {
        const src = fs.readFileSync(p, 'utf-8')
        for (const m of src.matchAll(/['"`]((?:events\.[A-Za-z]+|stats\.heatmap\.[A-Za-z]+))['"`]/g)) cles.add(m[1])
      }
    }
  }
  parcourir(racine)
  return [...cles].sort()
}

// Raisons d'erreur de validateEvent (src/utils/events.js) : une clé `events.errors.<raison>` chacune.
const ERREURS = ['events.errors.title', 'events.errors.order', 'events.errors.day']
const NOUVELLES_GRILLE = ['eventsCount', 'cellWithEvents', 'eventsLabel', 'eventPeriod', 'eventAdd'].map((k) => `stats.heatmap.${k}`)
const CLES = [...new Set([...clesDuCode(), ...ERREURS])].sort()

describe('textes du lot Événements', () => {
  it('le code référence bien des clés (le balayage ne tourne pas à vide)', () => {
    expect(CLES.length).toBeGreaterThan(20)
    for (const k of ['events.addTitle', 'events.confirmMessage', 'events.listLabel', 'stats.heatmap.eventAdd',
      'stats.heatmap.eventsCount', 'stats.heatmap.cellWithEvents', 'stats.heatmap.eventPeriod', 'stats.heatmap.eventsLabel']) {
      expect(CLES, k).toContain(k)
    }
  })

  it.each(LANGUES)('toutes les clés existent, non vides, en %s', (locale, messages) => {
    for (const k of CLES) {
      const v = resoudre(messages, k)
      expect(typeof v, `${k} en ${locale}`).toBe('string')
      expect(v.trim(), `${k} en ${locale} vide`).not.toBe('')
      expect(v, `${k} en ${locale} = sa clé`).not.toBe(k)
    }
  })

  it('les 4 langues portent exactement les mêmes clés events.*', () => {
    const feuilles = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? feuilles(v, `${pre}${k}.`) : [`${pre}${k}`]))
    const attendu = feuilles(fr.events).sort()
    for (const [locale, m] of LANGUES) expect(feuilles(m.events).sort(), locale).toEqual(attendu)
  })

  it('français : ni tiret cadratin ni demi-cadratin dans les textes NOUVEAUX d\'événements', () => {
    // Les anciennes clés de la grille (cell, projectLine...) portent déjà un tiret : hors périmètre.
    const nouvelles = CLES.filter((k) => k.startsWith('events.') || NOUVELLES_GRILLE.includes(k))
    expect(nouvelles.length).toBeGreaterThan(15)
    for (const k of nouvelles) expect(resoudre(fr, k), k).not.toMatch(/[\u2013\u2014]/)
  })

  it('les paramètres {year}, {title}, {n} sont conservés dans chaque langue', () => {
    const attendus = { 'events.errors.day': '{year}', 'events.confirmMessage': '{title}', 'stats.heatmap.eventsCount': '{n}', 'stats.heatmap.cellWithEvents': '{events}', 'stats.heatmap.eventPeriod': '{start}' }
    for (const [locale, m] of LANGUES) for (const [k, p] of Object.entries(attendus)) expect(resoudre(m, k), `${k} en ${locale}`).toContain(p)
  })
})

describe('pluriel du nombre d\'événements', () => {
  const i18n = (locale) => createI18n({ legacy: false, locale, messages: { fr, en, de, es } }).global
  // 0, 1 et n : en anglais, allemand et espagnol « 0 » prend le pluriel ; en français, le singulier.
  const ATTENDU = {
    fr: ['0 événement', '1 événement', '3 événements'],
    en: ['0 events', '1 event', '3 events'],
    es: ['0 eventos', '1 evento', '3 eventos'],
    de: ['0 Ereignisse', '1 Ereignis', '3 Ereignisse'],
  }
  it.each(Object.entries(ATTENDU))('stats.heatmap.eventsCount en %s', (locale, [zero, un, trois]) => {
    const { t } = i18n(locale)
    expect(t('stats.heatmap.eventsCount', { n: 0 }, 0)).toBe(zero)
    expect(t('stats.heatmap.eventsCount', { n: 1 }, 1)).toBe(un)
    expect(t('stats.heatmap.eventsCount', { n: 3 }, 3)).toBe(trois)
  })
})
