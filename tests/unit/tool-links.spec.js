// Unitaire — liens outil <-> projet : fonctions pures (orphelins ignorés, « en cours », tri de la feuille).
import { describe, it, expect } from 'vitest'
import { linkedTools, projectsUsingTool, inUseProjectName, pickerOrder, pruneToolIds, kitPicksOf, kitTakenSizes, kitCableUse, pruneKitPicks, kitTakenLive, kitPickerSizes, kitPickerCables, linkedKitPicks, parkedOf, parkEntries, parkedEntries, relinkPatch, toolState } from '@/utils/tool-links'
import { cablesOf, cableSort } from '@/utils/tool-list'
import { TOOL_STATUSES, TOOL_STATE_ICONS } from '@/constants/tools'
import { hasIcon } from '@/utils/icons'

// État montré d'un outil (pictogrammes du 18/11), règle commune à la liste et à la fiche.
describe('toolState', () => {
  const kit = { id: 9, type: 'interchangeable', kitSizes: [3.5, 4, 5], status: 'available' }
  const take = (...sizes) => sizes.map((sizeMm) => ({ sizeMm, projectName: `P${sizeMm}` }))
  it('un statut enregistré autre que disponible prime sur tout projet en cours', () => {
    for (const s of TOOL_STATUSES.filter((x) => x !== 'available')) {
      expect(toolState({ ...kit, status: s }, { inUseBy: 'Bonnet', kitTaken: take(4) })).toEqual({ kind: s, inUseBy: null, taken: [] })
    }
  })
  it('libre sans projet en cours ; pris dès qu’un projet en cours le lie, même sans nom', () => {
    const circ = { type: 'circular', sizeMm: 4, status: 'available' }
    expect(toolState(circ).kind).toBe('available')
    expect(toolState(circ, { inUseBy: 'Bonnet' })).toEqual({ kind: 'taken', inUseBy: 'Bonnet', taken: [] })
    expect(toolState(circ, { inUseBy: '' }).kind).toBe('taken')
  })
  it('kit : en partie pris si une partie des tailles est prise, pris si toutes, une taille prise deux fois compte une fois', () => {
    expect(toolState(kit, { kitTaken: take(4) }).kind).toBe('partial')
    expect(toolState(kit, { kitTaken: [...take(4, 5), ...take(4)] }).kind).toBe('partial')
    expect(toolState(kit, { kitTaken: take(3.5, 4, 5) }).kind).toBe('taken')
    expect(toolState(kit, { kitTaken: [] }).kind).toBe('available')
  })
  it('kit lié en entier (lien d’avant) : pris en entier', () => {
    expect(toolState(kit, { inUseBy: 'Châle', kitTaken: take(4) }).kind).toBe('taken')
  })
  it('ligne d’une seule taille : libre ou prise selon CETTE taille, jamais à moitié', () => {
    expect(toolState(kit, { kitTaken: take(4), onlyMm: 4 })).toEqual({ kind: 'taken', inUseBy: null, taken: take(4) })
    expect(toolState(kit, { kitTaken: take(4), onlyMm: 5 }).kind).toBe('available')
  })
  it('chaque état à pictogramme pointe une icône du registre ; perdu et abîmé n’en ont pas', () => {
    for (const s of TOOL_STATUSES) {
      if (s === 'lost' || s === 'damaged') expect(TOOL_STATE_ICONS[s], s).toBeUndefined()
      else expect(hasIcon(TOOL_STATE_ICONS[s]?.icon), s).toBe(true)
    }
    for (const k of ['taken', 'partial']) expect(hasIcon(TOOL_STATE_ICONS[k].icon)).toBe(true)
  })
})

const circ4 = { id: 1, type: 'circular', sizeMm: 4 }
const circ5 = { id: 2, type: 'circular', sizeMm: 5 }
const kit = { id: 3, type: 'interchangeable', kitSizes: [3.5, 4, 4.5] }
const tools = [circ4, circ5, kit]

describe('linkedTools', () => {
  it('filtre les ids orphelins et garde l’ordre de toolIds', () => {
    expect(linkedTools({ toolIds: [3, 99, 1] }, tools)).toEqual([kit, circ4])
  })
  it('un projet sans toolIds se lit comme vide', () => {
    expect(linkedTools({}, tools)).toEqual([])
  })
})

describe('projectsUsingTool / inUseProjectName', () => {
  const projects = [
    { id: 1, status: 'done', toolIds: [1], name: 'Fini' },
    { id: 2, status: 'pause', toolIds: [1], name: 'En pause' },
    { id: 3, status: 'wip', toolIds: [2], name: 'Bonnet' },
    { id: 4, status: 'wip' },
    { id: 5, status: 'wip', toolIds: [2, 3], name: 'Écharpe' },
    { id: 6, status: 'wip', toolIds: [6], name: '  ' },
  ]
  it('liste les projets qui portent l’outil', () => {
    expect(projectsUsingTool(1, projects).map((p) => p.id)).toEqual([1, 2])
    expect(projectsUsingTool(7, projects)).toEqual([])
  })
  it('« en cours » seulement pour un projet wip', () => {
    expect(inUseProjectName(1, projects)).toBe(null)
    expect(inUseProjectName(7, projects)).toBe(null)
  })
  it('nomme le premier projet wip dans l’ordre de la liste', () => {
    expect(inUseProjectName(2, projects)).toBe('Bonnet')
    expect(inUseProjectName(3, projects)).toBe('Écharpe')
  })
  it('un projet wip sans nom rend une chaîne vide, pas null', () => {
    expect(inUseProjectName(6, projects)).toBe('')
  })
})

describe('pickerOrder', () => {
  const hook4 = { id: 4, type: 'standard', sizeMm: 4 }
  const circ375 = { id: 5, type: 'circular', sizeMm: 3.75 }
  it('met en tête les outils (kits compris) aux tailles demandées', () => {
    const { matching, others } = pickerOrder(tools, [4], 'knitting')
    expect(matching).toEqual([circ4, kit])
    expect(others).toEqual([circ5])
  })
  it('sans taille demandée, tout est dans others', () => {
    expect(pickerOrder(tools, [], 'knitting')).toEqual({ matching: [], others: tools })
  })
  it('projet tricot 4 mm : un crochet 4 mm va dans others', () => {
    const { matching, others } = pickerOrder([circ4, hook4], [4], 'knitting')
    expect(matching).toEqual([circ4])
    expect(others).toEqual([hook4])
  })
  it('projet crochet 4 mm : une circulaire 4 mm va dans others', () => {
    const { matching, others } = pickerOrder([circ4, hook4], [4], 'crochet')
    expect(matching).toEqual([hook4])
    expect(others).toEqual([circ4])
  })
  it('un kit qui contient la taille est en tête en tricot', () => {
    expect(pickerOrder([kit], [4], 'knitting').matching).toEqual([kit])
  })
  it('un kit de crochets est en tête d\'un projet crochet à l\'une de ses tailles, et non d\'un projet tricot', () => {
    const hookKit = { id: 8, type: 'hookKit', kitSizes: [4, 5] }
    const needleKit = { id: 3, type: 'interchangeable', kitSizes: [4] }
    expect(pickerOrder([hookKit, needleKit], [4], 'crochet')).toEqual({ matching: [hookKit], others: [needleKit] })
    expect(pickerOrder([hookKit, needleKit], [4], 'knitting')).toEqual({ matching: [needleKit], others: [hookKit] })
  })
  it('3,75 correspond à une demande « 3.75 » au centième', () => {
    expect(pickerOrder([circ375], ['3.75'], 'knitting').matching).toEqual([circ375])
    expect(pickerOrder([circ375], [3.7500000001], 'knitting').matching).toEqual([circ375])
  })
})

describe('pruneToolIds', () => {
  it('garde les ids présents, sans doublon', () => {
    expect(pruneToolIds([1, 1, 99], [{ id: 1 }])).toEqual([1])
  })
  it('convertit en nombres les ids reçus en chaîne (valeur de case à cocher)', () => {
    expect(pruneToolIds(['2', 1, '1', '99'], [{ id: 1 }, { id: 2 }])).toEqual([2, 1])
  })
  it('tolère une valeur absente', () => {
    expect(pruneToolIds(undefined, [{ id: 1 }])).toEqual([])
  })
})

describe('prises de kit', () => {
  const zing = { id: 3, type: 'interchangeable', kitSizes: [4, 5], kitCables: [80, 80, 100] }
  const projects = [
    { id: 1, status: 'wip', name: 'Bonnet', kitPicks: [{ toolId: 3, sizeMm: 4, cableCm: 80 }] },
    { id: 2, status: 'done', name: 'Fini', kitPicks: [{ toolId: 3, sizeMm: 5, cableCm: 100 }] },
    { id: 3, status: 'wip', name: ' Pull ', kitPicks: [{ toolId: 3, sizeMm: 5, cableCm: null }, { toolId: 9, sizeMm: 3, cableCm: null }] },
    { id: 4, status: 'wip' },
    { id: 5, status: 'pause', name: 'Repos', kitPicks: [{ toolId: 3, sizeMm: 4, cableCm: 80 }] },
  ]
  it('kitPicksOf : champ absent ou invalide se lit comme vide', () => {
    expect(kitPicksOf({})).toEqual([])
    expect(kitPicksOf({ kitPicks: 'x' })).toEqual([])
    expect(kitPicksOf(projects[0])).toHaveLength(1)
  })
  it('kitTakenSizes ignore un projet non en cours et trie par taille', () => {
    expect(kitTakenSizes(3, projects)).toEqual([{ sizeMm: 4, projectName: 'Bonnet' }, { sizeMm: 5, projectName: 'Pull' }])
    expect(kitTakenSizes(3, [projects[1]])).toEqual([])
  })
  it('kitCableUse compte les exemplaires et les projets en cours qui les prennent', () => {
    expect(kitCableUse(zing, projects)).toEqual([
      { cm: 80, join: null, count: 2, taken: ['Bonnet'] },
      { cm: 100, join: null, count: 1, taken: [] },
    ])
    expect(kitCableUse({ id: 3 }, projects)).toEqual([])
  })
  // Protège la distinction 80 S / 80 L dans le décompte « pris ».
  it('kitCableUse : un 80 S et un 80 L ne se confondent pas', () => {
    const kitJoins = { id: 3, type: 'interchangeable', kitSizes: [4, 5], kitCables: [{ cm: 80, join: 's' }, { cm: 80, join: 's' }, { cm: 80, join: 'l' }] }
    const pris = [{ id: 1, status: 'wip', name: 'Bonnet', kitPicks: [{ toolId: 3, sizeMm: 4, cableCm: 80, cableJoin: 's' }] }]
    expect(kitCableUse(kitJoins, pris)).toEqual([
      { cm: 80, join: 's', count: 2, taken: ['Bonnet'] },
      { cm: 80, join: 'l', count: 1, taken: [] },
    ])
    const prisL = [{ id: 2, status: 'wip', name: 'Pull', kitPicks: [{ toolId: 3, sizeMm: 5, cableCm: 80, cableJoin: 'l' }] }]
    expect(kitCableUse(kitJoins, prisL).map((c) => c.taken)).toEqual([[], ['Pull']])
  })
  it('kitCableUse : une prise ancienne sans diamètre compte sur l’unique 80 S du kit', () => {
    const kitS = { id: 3, type: 'interchangeable', kitSizes: [4], kitCables: [{ cm: 80, join: 's' }] }
    const ancien = [{ id: 1, status: 'wip', name: 'Bonnet', kitPicks: [{ toolId: 3, sizeMm: 4, cableCm: 80 }] }]
    expect(kitCableUse(kitS, ancien)).toEqual([{ cm: 80, join: 's', count: 1, taken: ['Bonnet'] }])
  })
  it('pruneKitPicks retire kit absent, taille ou câble absents du kit, doublons', () => {
    const picks = [
      { toolId: 3, sizeMm: 4, cableCm: 80 },
      { toolId: 3, sizeMm: '4', cableCm: 80 },
      { toolId: 3, sizeMm: 6, cableCm: null },
      { toolId: 3, sizeMm: 5, cableCm: 60 },
      { toolId: 3, sizeMm: 5 },
      { toolId: 99, sizeMm: 4, cableCm: null },
      { toolId: 3, sizeMm: 'x', cableCm: null },
    ]
    expect(pruneKitPicks(picks, [zing])).toEqual([
      { toolId: 3, sizeMm: 4, cableCm: 80, cableJoin: null },
      { toolId: 3, sizeMm: 5, cableCm: null, cableJoin: null },
    ])
    expect(pruneKitPicks(undefined, [zing])).toEqual([])
  })
  it('pruneKitPicks : câble retiré du kit, la taille reste prise sans câble', () => {
    const sansCable = { ...zing, kitCables: [] }
    expect(pruneKitPicks([{ toolId: 3, sizeMm: 4, cableCm: 80 }], [sansCable])).toEqual([{ toolId: 3, sizeMm: 4, cableCm: null, cableJoin: null }])
    const projet = { id: 1, status: 'wip', name: 'Bonnet', kitPicks: [{ toolId: 3, sizeMm: 4, cableCm: 80 }] }
    expect(kitTakenLive(sansCable, [projet])).toEqual([{ sizeMm: 4, projectName: 'Bonnet' }])
  })
  // Protège le rattachement d'une prise ancienne et la comparaison longueur ET diamètre.
  it('pruneKitPicks : longueur et diamètre comparés ensemble, prise ancienne rattachée si un seul diamètre', () => {
    const kitS = { id: 3, kitSizes: [4], kitCables: [{ cm: 80, join: 's' }] }
    const kitSL = { id: 3, kitSizes: [4], kitCables: [{ cm: 80, join: 's' }, { cm: 80, join: 'l' }] }
    const pick = (cableJoin) => [{ toolId: 3, sizeMm: 4, cableCm: 80, ...(cableJoin === undefined ? {} : { cableJoin }) }]
    expect(pruneKitPicks(pick('s'), [kitS])).toEqual([{ toolId: 3, sizeMm: 4, cableCm: 80, cableJoin: 's' }])
    expect(pruneKitPicks(pick('l'), [kitS])).toEqual([{ toolId: 3, sizeMm: 4, cableCm: null, cableJoin: null }])
    expect(pruneKitPicks(pick(null), [kitS])).toEqual([{ toolId: 3, sizeMm: 4, cableCm: 80, cableJoin: 's' }])
    expect(pruneKitPicks(pick(), [kitS])).toEqual([{ toolId: 3, sizeMm: 4, cableCm: 80, cableJoin: 's' }])
    expect(pruneKitPicks(pick(null), [kitSL])).toEqual([{ toolId: 3, sizeMm: 4, cableCm: null, cableJoin: null }])
    expect(pruneKitPicks(pick('l'), [kitSL])).toEqual([{ toolId: 3, sizeMm: 4, cableCm: 80, cableJoin: 'l' }])
    expect(pruneKitPicks([...pick('s'), ...pick('l')], [kitSL])).toHaveLength(2)
  })
  it('kitCableUse ignore une prise dont la taille n’est plus dans le kit', () => {
    const stale = [{ id: 7, status: 'wip', name: 'Vieux', kitPicks: [{ toolId: 3, sizeMm: 6, cableCm: 100 }] }]
    expect(kitCableUse(zing, stale).find((c) => c.cm === 100).taken).toEqual([])
  })
  it('kitTakenLive : tailles prises encore présentes dans le kit', () => {
    const stale = [...projects, { id: 7, status: 'wip', name: 'Vieux', kitPicks: [{ toolId: 3, sizeMm: 6, cableCm: null }] }]
    expect(kitTakenLive(zing, stale)).toEqual([{ sizeMm: 4, projectName: 'Bonnet' }, { sizeMm: 5, projectName: 'Pull' }])
  })
  it('kitPickerSizes : tailles du projet d’abord, prises des autres projets en cours seulement', () => {
    expect(kitPickerSizes(zing, ['5'], projects, 1)).toEqual([
      { sizeMm: 5, takenBy: ['Pull'] },
      { sizeMm: 4, takenBy: [] },
    ])
    expect(kitPickerSizes(zing, [], projects, 3)).toEqual([
      { sizeMm: 4, takenBy: ['Bonnet'] },
      { sizeMm: 5, takenBy: [] },
    ])
  })
  it('kitPickerCables : « pris » seulement quand les autres projets en tiennent tous les exemplaires', () => {
    const two = [...projects, { id: 8, status: 'wip', name: 'Châle', kitPicks: [{ toolId: 3, sizeMm: 5, cableCm: 80 }] }]
    expect(kitPickerCables(zing, projects, 3)).toEqual([
      { cm: 80, join: null, value: '80|', takenBy: [] },
      { cm: 100, join: null, value: '100|', takenBy: [] },
    ])
    expect(kitPickerCables(zing, two, 3)).toEqual([
      { cm: 80, join: null, value: '80|', takenBy: ['Bonnet', 'Châle'] },
      { cm: 100, join: null, value: '100|', takenBy: [] },
    ])
    expect(kitPickerCables(zing, two, 1)[0]).toEqual({ cm: 80, join: null, value: '80|', takenBy: [] })
  })
  it('linkedKitPicks : prises du projet avec leur kit, celles d’un kit absent ou périmées ignorées', () => {
    const project = { kitPicks: [{ toolId: 3, sizeMm: 4, cableCm: 80 }, { toolId: 3, sizeMm: 6, cableCm: null }, { toolId: 9, sizeMm: 4, cableCm: null }] }
    expect(linkedKitPicks(project, [zing])).toEqual([{ tool: zing, sizeMm: 4, cableCm: 80, cableJoin: null }])
    expect(linkedKitPicks({}, [zing])).toEqual([])
  })
  it('une prise dont le câble n’est plus dans le kit occupe encore la taille', () => {
    const stale = [{ id: 7, status: 'wip', name: 'Vieux', kitPicks: [{ toolId: 3, sizeMm: 4, cableCm: 60 }] }]
    expect(kitTakenLive(zing, stale)).toEqual([{ sizeMm: 4, projectName: 'Vieux' }])
    expect(kitPickerSizes(zing, [], stale, 1)).toEqual([{ sizeMm: 4, takenBy: ['Vieux'] }, { sizeMm: 5, takenBy: [] }])
  })
})

// Prises de câble seul (sizeMm null) : un câble pris sans occuper de taille.
describe('prises de câble seul', () => {
  // Jeu validé d'abord : deux câbles 80 S, un 80 L, un 100 sans diamètre.
  const kit = { id: 7, type: 'interchangeable', kitSizes: [4, 5], kitCables: [{ cm: 80, join: 's' }, { cm: 80, join: 's' }, { cm: 80, join: 'l' }, 100] }
  const cableOnly = (cm, join) => ({ toolId: 7, sizeMm: null, cableCm: cm, cableJoin: join })
  it('jeu de données : 80 S x2, 80 L, 100 sans diamètre', () => {
    expect(cablesOf(kit)).toEqual([{ cm: 80, join: 'l' }, { cm: 80, join: 's' }, { cm: 80, join: 's' }, { cm: 100, join: null }].sort(cableSort))
    expect(cablesOf(kit)).toHaveLength(4)
  })
  it('pruneKitPicks garde une prise sans taille avec câble valable, sizeMm reste null (pas 0)', () => {
    const out = pruneKitPicks([cableOnly(80, 's')], [kit])
    expect(out).toEqual([cableOnly(80, 's')])
    expect(out[0].sizeMm).toBeNull()
    expect(pruneKitPicks([{ toolId: 7, cableCm: 80, cableJoin: 'l' }], [kit])).toEqual([cableOnly(80, 'l')])
  })
  it('pruneKitPicks refuse une prise sans taille et sans câble, ou avec câble absent du kit', () => {
    expect(pruneKitPicks([cableOnly(null, null)], [kit])).toEqual([])
    expect(pruneKitPicks([cableOnly(120, 's')], [kit])).toEqual([])
    expect(pruneKitPicks([cableOnly(100, 'l')], [kit])).toEqual([])
    expect(pruneKitPicks([{ toolId: 7, sizeMm: undefined, cableCm: undefined }], [kit])).toEqual([])
  })
  it('pruneKitPicks rattache un ancien diamètre absent comme pour une prise avec taille', () => {
    // 100 n'existe qu'avec join null : une prise ancienne sans diamètre se rattache, un 100 'l' est refusé.
    expect(pruneKitPicks([cableOnly(100, null)], [kit])).toEqual([cableOnly(100, null)])
    // 80 existe en s et l : sans diamètre, ambigu, donc refusée (aucune taille à garder).
    expect(pruneKitPicks([cableOnly(80, null)], [kit])).toEqual([])
    const onlyS = { ...kit, kitCables: [{ cm: 80, join: 's' }] }
    expect(pruneKitPicks([cableOnly(80, null)], [onlyS])).toEqual([cableOnly(80, 's')])
  })
  it('pruneKitPicks : une prise câble seul par couple, mais taille+câble et câble seul coexistent', () => {
    const out = pruneKitPicks([cableOnly(80, 's'), cableOnly(80, 's'), cableOnly(80, 'l'), { toolId: 7, sizeMm: 4, cableCm: 80, cableJoin: 's' }], [kit])
    expect(out).toHaveLength(3)
  })
  it('anciennes prises (sans cableJoin, avec taille) inchangées', () => {
    expect(pruneKitPicks([{ toolId: 7, sizeMm: 4, cableCm: 100 }, { toolId: 7, sizeMm: 5, cableCm: null }, { toolId: 7, sizeMm: 9, cableCm: null }], [kit])).toEqual([
      { toolId: 7, sizeMm: 4, cableCm: 100, cableJoin: null },
      { toolId: 7, sizeMm: 5, cableCm: null, cableJoin: null },
    ])
  })
  it('kitTakenSizes et kitTakenLive ignorent les prises sans taille, et ne produisent ni NaN ni null', () => {
    const projects = [{ id: 1, status: 'wip', name: 'A', kitPicks: [cableOnly(80, 's'), { toolId: 7, sizeMm: 5, cableCm: null }] }]
    expect(kitTakenSizes(7, projects)).toEqual([{ sizeMm: 5, projectName: 'A' }])
    expect(kitTakenLive(kit, projects)).toEqual([{ sizeMm: 5, projectName: 'A' }])
    const only = [{ id: 1, status: 'wip', name: 'A', kitPicks: [cableOnly(80, 's')] }]
    expect(kitTakenSizes(7, only)).toEqual([])
    expect(kitTakenLive(kit, only)).toEqual([])
    expect(toolState(kit, { kitTaken: kitTakenLive(kit, only) }).kind).toBe('available')
  })
  it('kitCableUse compte une prise sans taille, et taille+câble de même câble comme deux exemplaires', () => {
    const projects = [
      { id: 1, status: 'wip', name: 'A', kitPicks: [cableOnly(80, 's')] },
      { id: 2, status: 'wip', name: 'B', kitPicks: [{ toolId: 7, sizeMm: 4, cableCm: 80, cableJoin: 's' }, cableOnly(80, 's')] },
    ]
    const row = kitCableUse(kit, projects).find((r) => r.cm === 80 && r.join === 's')
    expect(row.count).toBe(2)
    expect(row.taken).toEqual(['A', 'B', 'B'])
    expect(kitCableUse(kit, projects).find((r) => r.cm === 80 && r.join === 'l').taken).toEqual([])
  })
  it('linkedKitPicks rend la prise avec sizeMm null', () => {
    const out = linkedKitPicks({ kitPicks: [cableOnly(80, 'l')] }, [kit])
    expect(out).toEqual([{ tool: kit, sizeMm: null, cableCm: 80, cableJoin: 'l' }])
  })
  it('parkEntries : clé distincte par diamètre, taille nulle conservée', () => {
    const out = parkEntries({ id: 1, kitPicks: [cableOnly(80, 's'), cableOnly(80, 'l')] }, [kit])
    expect(out.map((e) => e.key)).toEqual(['kit:7|null|80|s', 'kit:7|null|80|l'])
    expect(out[0]).toMatchObject({ sizeMm: null, cableCm: 80, cableJoin: 's' })
  })
  it('parkedEntries : câble seul libre ou pris selon les exemplaires, sans confondre avec une taille', () => {
    const me = { id: 10, status: 'pause', parkedTools: { toolIds: [], kitPicks: [cableOnly(80, 'l')] } }
    const taker = { id: 11, status: 'wip', name: 'Autre', kitPicks: [{ toolId: 7, sizeMm: 4, cableCm: null }] }
    expect(parkedEntries(me, [kit], [me, taker])[0]).toMatchObject({ free: true, takenBy: [] })
    const holder = { id: 12, status: 'wip', name: 'Tient', kitPicks: [cableOnly(80, 'l')] }
    expect(parkedEntries(me, [kit], [me, holder])[0]).toMatchObject({ free: false, takenBy: ['Tient'] })
  })
  it('relinkPatch : deux câbles seuls différents ne s’écrasent pas, la taille 4 reste distincte', () => {
    const me = { id: 10, toolIds: [], kitPicks: [{ toolId: 7, sizeMm: 4, cableCm: null, cableJoin: null }], parkedTools: { toolIds: [], kitPicks: [cableOnly(80, 's'), cableOnly(80, 'l')] } }
    const out = relinkPatch(me, [kit], ['kit:7|null|80|s', 'kit:7|null|80|l'])
    expect(out.kitPicks).toEqual([{ toolId: 7, sizeMm: 4, cableCm: null, cableJoin: null }, cableOnly(80, 's'), cableOnly(80, 'l')])
  })
})

describe('liens mis de côté', () => {
  const circ = { id: 1, type: 'circular', sizeMm: 4 }
  const kitP = { id: 2, type: 'interchangeable', kitSizes: [4, 5], kitCables: [60, 80, 80] }
  const stock = [circ, kitP]
  const keys = (list) => list.map((e) => e.key)

  describe('parkedOf', () => {
    it('champ absent, null ou mal formé : deux tableaux vides', () => {
      const empty = { toolIds: [], kitPicks: [] }
      expect(parkedOf({})).toEqual(empty)
      expect(parkedOf({ parkedTools: null })).toEqual(empty)
      expect(parkedOf({ parkedTools: 'x' })).toEqual(empty)
      expect(parkedOf({ parkedTools: { toolIds: [1] } })).toEqual({ toolIds: [1], kitPicks: [] })
    })
  })

  describe('parkEntries', () => {
    it('rend les liens valides, l’outil absent du stock est ignoré', () => {
      const project = { id: 1, toolIds: [1, 99], kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: 60 }] }
      const out = parkEntries(project, stock)
      expect(keys(out)).toEqual(['tool:1', 'kit:2|4|60'])
      expect(out[0]).toMatchObject({ kind: 'tool', tool: circ, free: true, takenBy: [] })
      expect(out[1]).toMatchObject({ kind: 'kit', tool: kitP, sizeMm: 4, cableCm: 60, free: true, takenBy: [] })
    })
  })

  describe('parkedEntries', () => {
    const mine = (parked) => ({ id: 10, status: 'pause', parkedTools: parked })
    it('outil entier : pris par un autre projet wip, libre si l’autre est en pause', () => {
      const project = mine({ toolIds: [1], kitPicks: [] })
      const wip = { id: 11, status: 'wip', name: 'Bonnet', toolIds: [1] }
      const pause = { id: 12, status: 'pause', name: 'Écharpe', toolIds: [1] }
      expect(parkedEntries(project, stock, [project, wip])[0]).toMatchObject({ key: 'tool:1', free: false, takenBy: ['Bonnet'] })
      expect(parkedEntries(project, stock, [project, pause])[0]).toMatchObject({ free: true, takenBy: [] })
    })
    it('outil pris par plusieurs wip : tous les noms, pas la pause', () => {
      const project = mine({ toolIds: [1], kitPicks: [] })
      const a = { id: 11, status: 'wip', name: 'Bonnet', toolIds: [1] }
      const b = { id: 12, status: 'wip', name: 'Écharpe', toolIds: [1] }
      const pause = { id: 13, status: 'pause', name: 'Pull', toolIds: [1] }
      expect(parkedEntries(project, stock, [project, a, pause, b])[0]).toMatchObject({ free: false, takenBy: ['Bonnet', 'Écharpe'] })
    })
    it('le projet lui-même n’est pas un « autre »', () => {
      const project = { ...mine({ toolIds: [1], kitPicks: [] }), status: 'wip', name: 'Moi', toolIds: [1] }
      expect(parkedEntries(project, stock, [project])[0].free).toBe(true)
    })
    it('taille de kit prise par un autre wip', () => {
      const project = mine({ toolIds: [], kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: null }, { toolId: 2, sizeMm: 5, cableCm: null }] })
      const other = { id: 11, status: 'wip', name: 'Bonnet', kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: null }] }
      const out = parkedEntries(project, stock, [project, other])
      expect(out[0]).toMatchObject({ key: 'kit:2|4|null', free: false, takenBy: ['Bonnet'] })
      expect(out[1]).toMatchObject({ key: 'kit:2|5|null', free: true, takenBy: [] })
    })
    it('câble en deux exemplaires : libre tant qu’un reste, pris quand les deux le sont', () => {
      const project = mine({ toolIds: [], kitPicks: [{ toolId: 2, sizeMm: 5, cableCm: 80 }] })
      const a = { id: 11, status: 'wip', name: 'A', kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: 80 }] }
      const b = { id: 12, status: 'wip', name: 'B', kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: 80 }] }
      expect(parkedEntries(project, stock, [project, a])[0]).toMatchObject({ free: true, takenBy: [] })
      const both = parkedEntries(project, stock, [project, a, b])[0]
      expect(both.free).toBe(false)
      expect(both.takenBy).toEqual(['A', 'B'])
    })
    it('outil supprimé ou taille retirée du kit : entrée absente', () => {
      const project = mine({ toolIds: [1, 99], kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: null }, { toolId: 2, sizeMm: 5, cableCm: null }] })
      const shrunk = { ...kitP, kitSizes: [5] }
      expect(keys(parkedEntries(project, [circ, shrunk], [project]))).toEqual(['tool:1', 'kit:2|5|null'])
      expect(keys(parkedEntries(project, [], [project]))).toEqual([])
    })
  })

  describe('relinkPatch', () => {
    const project = { id: 10, toolIds: [3], kitPicks: [], parkedTools: { toolIds: [1], kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: 60 }] } }
    const all = [...stock, { id: 3, type: 'circular', sizeMm: 3 }]
    it('ajoute les entrées choisies aux liens actuels et vide parkedTools', () => {
      expect(relinkPatch(project, all, ['tool:1'])).toEqual({ toolIds: [3, 1], kitPicks: [], parkedTools: null })
    })
    it('relie une prise de kit choisie', () => {
      const out = relinkPatch(project, all, ['kit:2|4|60'])
      expect(out.toolIds).toEqual([3])
      expect(out.kitPicks).toEqual([{ toolId: 2, sizeMm: 4, cableCm: 60, cableJoin: null }])
    })
    it('un lien actuel vers un outil absent du stock (corbeille) survit', () => {
      const trashed = { ...project, toolIds: [3, 77], kitPicks: [{ toolId: 88, sizeMm: 4, cableCm: null }] }
      const out = relinkPatch(trashed, all, ['tool:1'])
      expect(out.toolIds).toEqual([3, 77, 1])
      expect(out.kitPicks).toEqual([{ toolId: 88, sizeMm: 4, cableCm: null }])
    })
    it('clé inconnue ignorée, parkedTools toujours null', () => {
      const out = relinkPatch(project, all, ['tool:42', 'bidon'])
      expect(out).toEqual({ toolIds: [3], kitPicks: [], parkedTools: null })
    })
    it('une prise par taille de kit : la prise ACTUELLE gagne sur la mise de côté', () => {
      const p = { id: 10, toolIds: [], kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: 60 }], parkedTools: { toolIds: [], kitPicks: [{ toolId: 2, sizeMm: 4, cableCm: 80 }] } }
      const out = relinkPatch(p, all, ['kit:2|4|80'])
      expect(out.kitPicks).toEqual([{ toolId: 2, sizeMm: 4, cableCm: 60 }])
    })
    it('clé déjà présente : pas de doublon', () => {
      const linked = { ...project, toolIds: [3, 1] }
      expect(relinkPatch(linked, all, ['tool:1']).toolIds).toEqual([3, 1])
    })
  })
})
