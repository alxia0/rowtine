// tests/unit/events-utils.spec.js
import { describe, it, expect, vi, afterEach } from 'vitest'
import { emptyEvent, validateEvent, eventsByDay, eventsOverlapping, projectPeriod, gridDayBounds, EVENT_INVALID } from '@/utils/events'

afterEach(() => {
  vi.useRealTimers()
})

const ev = (over) => ({ id: 1, title: 'Voyage', note: '', startDay: '2026-12-28', endDay: '2027-01-03', ...over })

describe('emptyEvent', () => {
  it('prend le jour donné pour début et fin', () => {
    expect(emptyEvent('2026-12-24')).toEqual({ title: '', note: '', startDay: '2026-12-24', endDay: '2026-12-24' })
  })
  it('sans argument : aujourd\'hui en jour LOCAL', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 22, 23, 30))
    expect(emptyEvent()).toEqual({ title: '', note: '', startDay: '2026-12-22', endDay: '2026-12-22' })
  })
})

describe('validateEvent', () => {
  it('accepte un événement correct, d\'un seul jour compris', () => {
    expect(validateEvent(ev())).toEqual({ ok: true })
    expect(validateEvent(ev({ endDay: '2026-12-28' }))).toEqual({ ok: true })
  })
  it('titre blanc : title', () => {
    expect(validateEvent(ev({ title: '   ' }))).toEqual({ ok: false, reason: EVENT_INVALID.TITLE })
    expect(validateEvent(ev({ title: undefined }))).toEqual({ ok: false, reason: 'title' })
  })
  it('fin avant début : order', () => {
    expect(validateEvent(ev({ startDay: '2026-12-28', endDay: '2026-12-27' }))).toEqual({ ok: false, reason: 'order' })
  })
  it('jour non plausible ou mal formé : day', () => {
    expect(validateEvent(ev({ startDay: '1800-01-01', endDay: '2026-12-27' }))).toEqual({ ok: false, reason: 'day' })
    expect(validateEvent(ev({ endDay: '' }))).toEqual({ ok: false, reason: 'day' })
    expect(validateEvent(ev({ startDay: '9999-01-01', endDay: '9999-01-02' }))).toEqual({ ok: false, reason: 'day' })
    expect(validateEvent(ev({ startDay: 'pas-un-jour' }))).toEqual({ ok: false, reason: 'day' })
  })
})

describe('eventsByDay', () => {
  it('28/12 au 03/01 sur la fenêtre 25/12 au 05/01 : 7 jours, début le 28, fin le 03', () => {
    const table = eventsByDay([ev()], '2026-12-25', '2027-01-05')
    expect(Object.keys(table)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])
    expect(table['2026-12-28'][0]).toMatchObject({ id: 1, title: 'Voyage', isStart: true, isEnd: false })
    expect(table['2026-12-31'][0]).toMatchObject({ isStart: false, isEnd: false })
    expect(table['2027-01-03'][0]).toMatchObject({ isStart: false, isEnd: true })
  })
  it('un jour sans événement est absent de la table', () => {
    const table = eventsByDay([ev()], '2026-12-25', '2027-01-05')
    expect('2026-12-27' in table).toBe(false)
    expect('2027-01-04' in table).toBe(false)
  })
  it('fenêtre qui commence au milieu : le premier jour n\'a PAS isStart', () => {
    const table = eventsByDay([ev()], '2026-12-30', '2027-01-05')
    expect(table['2026-12-30'][0].isStart).toBe(false)
    expect(table['2026-12-30'][0].isEnd).toBe(false)
    expect(table['2027-01-03'][0].isEnd).toBe(true)
  })
  it('fenêtre qui s\'arrête au milieu : pas de isEnd', () => {
    const table = eventsByDay([ev()], '2026-12-25', '2026-12-30')
    expect(Object.values(table).flat().some((e) => e.isEnd)).toBe(false)
  })
  it('un événement d\'un seul jour est début ET fin', () => {
    const table = eventsByDay([ev({ startDay: '2026-12-26', endDay: '2026-12-26' })], '2026-12-25', '2026-12-27')
    expect(table['2026-12-26'][0]).toMatchObject({ isStart: true, isEnd: true })
  })
  it('plusieurs événements le même jour : tous présents', () => {
    const table = eventsByDay([ev({ id: 1 }), ev({ id: 2, title: 'Autre', startDay: '2026-12-29', endDay: '2026-12-29' })], '2026-12-25', '2027-01-05')
    expect(table['2026-12-29'].map((e) => e.id).sort()).toEqual([1, 2])
  })
  it('coût borné par la fenêtre : un événement de 80 ans reste instantané et ne remplit que la fenêtre', () => {
    const table = eventsByDay([ev({ startDay: '1950-01-01', endDay: '2026-12-31' })], '2026-12-25', '2026-12-27')
    expect(Object.keys(table)).toEqual(['2026-12-25', '2026-12-26', '2026-12-27'])
  })
  it('ignore un événement invalide au lieu de planter', () => {
    const table = eventsByDay([ev({ startDay: 'x', endDay: 'y' }), null], '2026-12-25', '2026-12-27')
    expect(table).toEqual({})
  })
  it('fenêtre inversée : table vide', () => {
    expect(eventsByDay([ev()], '2027-01-05', '2026-12-25')).toEqual({})
  })
})

describe('eventsOverlapping', () => {
  const projet = { start: '2026-12-01', end: '2026-12-28' }
  it('bords inclus : la fin de l\'événement touche le début du projet', () => {
    const e = ev({ startDay: '2026-11-20', endDay: '2026-12-01' })
    expect(eventsOverlapping([e], projet.start, projet.end)).toEqual([e])
  })
  it('bords inclus : le début de l\'événement touche la fin du projet', () => {
    const e = ev({ startDay: '2026-12-28', endDay: '2027-01-03' })
    expect(eventsOverlapping([e], projet.start, projet.end)).toEqual([e])
  })
  it('un jour d\'écart : pas de recoupement', () => {
    expect(eventsOverlapping([ev({ startDay: '2026-11-20', endDay: '2026-11-30' })], projet.start, projet.end)).toEqual([])
    expect(eventsOverlapping([ev({ startDay: '2026-12-29', endDay: '2027-01-03' })], projet.start, projet.end)).toEqual([])
  })
  it('un événement qui englobe le projet recoupe', () => {
    const e = ev({ startDay: '2026-11-01', endDay: '2027-01-30' })
    expect(eventsOverlapping([e], projet.start, projet.end)).toEqual([e])
  })
})

describe('projectPeriod', () => {
  it('début déclaré et projet en cours : jusqu\'à aujourd\'hui', () => {
    expect(projectPeriod({ startedAt: '2026-12-20' }, [], '2026-12-22')).toEqual({ startDay: '2026-12-20', endDay: '2026-12-22' })
  })
  it('sans début : premier jour de séance ; fin déclarée prioritaire', () => {
    expect(projectPeriod({ finishedAt: '2026-12-10' }, ['2026-12-05', '2026-12-01'], '2026-12-22')).toEqual({ startDay: '2026-12-01', endDay: '2026-12-10' })
  })
  it('sans début ni séance : null (aucun événement)', () => {
    expect(projectPeriod({}, [], '2026-12-22')).toBe(null)
    expect(projectPeriod({ startedAt: '' }, [null], '2026-12-22')).toBe(null)
  })
})

describe('gridDayBounds', () => {
  const cell = (day) => ({ day })
  it('premier jour de la première colonne, dernier de la dernière', () => {
    const grid = { columns: [{ cells: [cell('2026-12-14'), cell('2026-12-15')] }, { cells: [cell('2026-12-21'), cell('2026-12-27')] }] }
    expect(gridDayBounds(grid)).toEqual({ firstDay: '2026-12-14', lastDay: '2026-12-27' })
  })
  it('grille vide : null', () => {
    expect(gridDayBounds({ columns: [] })).toBe(null)
    expect(gridDayBounds(null)).toBe(null)
  })
})
