// Événements du calendrier (voyage, déménagement...) — module PUR, zéro accès base.
// Un événement couvre des JOURS ('AAAA-MM-JJ', heure LOCALE, jamais toISOString) de `startDay`
// à `endDay` inclus ; il ne touche jamais `activeDays` ni les sessions. Les jours se comparent
// de chaîne à chaîne (exact par construction, insensible au fuseau).
import { isPlausibleDay, MAX_WINDOW_WEEKS } from '@/utils/stats-grid'
import { ymdLocal, addDays } from '@/utils/time-periods'
import { localDayToDate } from '@/utils/date-format'

// Codes de refus (pas des phrases) : la vue les traduit.
export const EVENT_INVALID = { TITLE: 'title', ORDER: 'order', DAY: 'day' }

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

// Vrai pour un vrai jour du calendrier, dans la plage plausible (pas '2026-02-31').
function isValidDay(day) {
  if (typeof day !== 'string' || !DAY_RE.test(day) || !isPlausibleDay(day)) return false
  return ymdLocal(localDayToDate(day)) === day
}

export function emptyEvent(day) {
  const d = day || ymdLocal(new Date())
  return { title: '', note: '', startDay: d, endDay: d }
}

export function validateEvent(e) {
  if (!String(e?.title ?? '').trim()) return { ok: false, reason: EVENT_INVALID.TITLE }
  if (!isValidDay(e?.startDay) || !isValidDay(e?.endDay)) return { ok: false, reason: EVENT_INVALID.DAY }
  if (e.endDay < e.startDay) return { ok: false, reason: EVENT_INVALID.ORDER }
  return { ok: true }
}

// { [jour]: [{ id, title, note, startDay, endDay, isStart, isEnd }] } pour chaque jour de la
// fenêtre [firstDay, lastDay] couvert par au moins un événement. On parcourt les jours de la
// FENÊTRE (plafonnée comme les autres grilles), jamais ceux de l'événement : un événement de
// plusieurs années ne coûte rien de plus. `isStart` / `isEnd` valent seulement si le jour est
// réellement le début / la fin : un événement commencé avant la fenêtre n'a pas de `isStart`
// sur son premier jour visible.
export function eventsByDay(events, firstDay, lastDay) {
  const out = {}
  if (!isValidDay(firstDay) || !isValidDay(lastDay) || firstDay > lastDay) return out
  const list = (events || []).filter((e) => e && validateEvent(e).ok)
  if (!list.length) return out
  const floor = ymdLocal(addDays(localDayToDate(lastDay), -MAX_WINDOW_WEEKS * 7 + 1))
  let day = firstDay < floor ? floor : firstDay
  for (let guard = 0; day <= lastDay && guard <= MAX_WINDOW_WEEKS * 7; guard++) {
    for (const e of list) {
      if (e.startDay <= day && day <= e.endDay) {
        ;(out[day] ||= []).push({
          id: e.id,
          title: e.title,
          note: e.note ?? '',
          startDay: e.startDay,
          endDay: e.endDay,
          isStart: day === e.startDay,
          isEnd: day === e.endDay,
        })
      }
    }
    day = ymdLocal(addDays(localDayToDate(day), 1))
  }
  return out
}

// Événements qui recoupent [startDay, endDay], bords INCLUS des deux côtés. Un projet en cours
// passe aujourd'hui (fourni par l'appelant) comme `endDay`.
export function eventsOverlapping(events, startDay, endDay) {
  return (events || []).filter((e) => e && e.startDay <= endDay && e.endDay >= startDay)
}

// Période d'un projet pour les événements de sa carte : de `startedAt` (ou, à défaut, du premier
// jour de séance) à `finishedAt` (ou, à défaut, `today`, jour local fourni par l'appelant).
// `null` si le projet n'a ni date de début ni séance : aucun événement n'est alors affiché (on ne
// sait pas depuis quand il vit). `sessionDays` : jours 'AAAA-MM-JJ' des séances du projet.
export function projectPeriod(project, sessionDays, today) {
  const dayOf = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : null)
  const first = [...(sessionDays || [])].filter(Boolean).sort()[0] || null
  const startDay = dayOf(project?.startedAt) || first
  if (!startDay) return null
  return { startDay, endDay: dayOf(project?.finishedAt) || today }
}

// Premier et dernier jour AFFICHÉS par une grille de StatsHeatmap (colonnes de 7 jours), pris dans
// la grille elle-même pour ne jamais diverger de ce qu'elle dessine. `null` si la grille est vide.
export function gridDayBounds(grid) {
  const cols = grid?.columns || []
  const first = cols[0]?.cells?.[0]?.day
  const lastCells = cols[cols.length - 1]?.cells || []
  const last = lastCells[lastCells.length - 1]?.day
  return first && last ? { firstDay: first, lastDay: last } : null
}
