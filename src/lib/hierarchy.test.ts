import { describe, expect, it } from 'vitest'

import { buildHierarchy, defaultHierarchy, guessUnit, slug, wholeAssemblies } from './hierarchy'
import { at, truck } from './hierarchy.fixture'
import { normalizeHierarchy, normalizeProject } from './migrations'
import type { HierarchyExport } from '@/types/project'

const settings = (over: Partial<HierarchyExport> = {}): HierarchyExport => ({
  ...defaultHierarchy(truck()),
  ...over,
})

type Doc = {
  parts: Record<string, { path: string; scale_to_meters: number; color: number[] }>
  assemblies: Record<
    string,
    {
      children: Array<{ id: string; ref: string; T: number[][] }>
      sequence: string[][]
      stage_names: string[]
    }
  >
}

describe('hierarchy', () => {
  it('finds the products and the sub-assemblies joined into them', () => {
    expect(new Set(wholeAssemblies(truck()))).toEqual(new Set(['truck', 'cab2', 'bed1']))
  })

  it('guesses the unit from the pieces’ common scale', () => {
    expect(guessUnit(truck())).toBeCloseTo(0.01)
    expect(settings()).toEqual({ unit: 0.01, assemblies: {}, children: {}, splitColors: true })
  })

  it('writes the pieces once each, in meters, with their color', () => {
    const h = buildHierarchy(truck(), settings())
    expect(h.problems).toEqual([])
    const doc = h.document as unknown as Doc
    expect(Object.keys(doc.parts).sort()).toEqual(['bed', 'chassis', 'roda', 'roof_top'])
    expect(doc.parts.roda).toEqual({
      path: 'meshes/roda.stl',
      scale_to_meters: 1,
      color: [0, 0, 0],
      color_variable: false,
      keypoints: null,
    })
    expect(doc.parts.chassis.color).toEqual([1, 0, 0])
    expect(h.document).toMatchObject({ format_version: 1, units: 'meters' })
  })

  it('reads each chain as one assembly with a stage per node', () => {
    const doc = buildHierarchy(truck(), settings()).document as unknown as Doc
    expect(Object.keys(doc.assemblies).sort()).toEqual(['bed_assembly', 'cab', 'truck'])
    const cab = doc.assemblies.cab
    expect(cab.stage_names).toEqual(['cab_1', 'cab'])
    expect(cab.sequence).toEqual([['chassis', 'roda_1', 'roda_2'], ['roof_top']])
    const truckAsm = doc.assemblies.truck
    // numbered across the product: the cab's wheels are roda_1 and roda_2
    expect(truckAsm.sequence).toEqual([['cab', 'bed_assembly', 'roda_3', 'roda_4']])
    expect(truckAsm.children.map((c) => c.ref)).toEqual(['cab', 'bed_assembly', 'roda', 'roda'])
  })

  it('composes the stages before into each child’s transform, in meters', () => {
    const doc = buildHierarchy(truck(), settings()).document as unknown as Doc
    const T = (asm: string, id: string) => doc.assemblies[asm].children.find((c) => c.id === id)!.T
    // a piece of the first stage moves with the cab as later stages place it
    expect(T('cab', 'chassis')[1][3]).toBeCloseTo(0.02)
    expect(T('cab', 'roda_1')[0][3]).toBeCloseTo(-0.1)
    expect(T('cab', 'roda_1')[2][3]).toBeCloseTo(0.05)
    // the piece added last is where its own stage put it
    expect(T('cab', 'roof_top')[1][3]).toBeCloseTo(0.1)
    // a sub-assembly, turned 90° about Y
    const bed = T('truck', 'bed_assembly')
    expect(bed[0][3]).toBeCloseTo(0.2)
    expect(bed[0][2]).toBeCloseTo(1)
    expect(bed[2][0]).toBeCloseTo(-1)
    expect(bed[3]).toEqual([0, 0, 0, 1])
  })

  it('numbers repeated pieces in the order they go in, across stages', () => {
    // a third wheel comes in at the cab's second stage; the truck keeps one
    const project = truck({
      edges: [
        { id: 'e1', from: 'chassis', to: 'cab1' },
        { id: 'e2', from: 'w1', to: 'cab1' },
        { id: 'e3', from: 'w2', to: 'cab1' },
        { id: 'e4', from: 'cab1', to: 'cab2' },
        { id: 'e5', from: 'roof', to: 'cab2' },
        { id: 'e5b', from: 'w3', to: 'cab2' },
        { id: 'e6', from: 'bed', to: 'bed1' },
        { id: 'e7', from: 'cab2', to: 'truck' },
        { id: 'e8', from: 'bed1', to: 'truck' },
        { id: 'e10', from: 'w4', to: 'truck' },
      ],
    })
    const h = buildHierarchy(project, settings())
    expect(h.problems).toEqual([])
    const doc = h.document as unknown as Doc
    expect(doc.assemblies.cab.sequence).toEqual([
      ['chassis', 'roda_1', 'roda_2'],
      ['roof_top', 'roda_3'],
    ])
    // the truck's wheel goes on from the cab's
    expect(doc.assemblies.truck.sequence).toEqual([['cab', 'bed_assembly', 'roda_4']])
    // a file used once in the whole product keeps its plain name
    expect(doc.assemblies.cab.sequence[0][0]).toBe('chassis')
  })

  it('uses the names the author gave', () => {
    const h = buildHierarchy(
      truck(),
      settings({
        assemblies: { truck: 'a3_camion', cab2: 'a1_cabine' },
        children: { 'truck/w3': 'roda_RR', 'truck/w4': 'roda_RL', 'truck/cab2': 'cabine' },
      }),
    )
    expect(h.problems).toEqual([])
    const doc = h.document as unknown as Doc
    expect(Object.keys(doc.assemblies).sort()).toEqual(['a1_cabine', 'a3_camion', 'bed_assembly'])
    expect(doc.assemblies.a3_camion.sequence).toEqual([
      ['cabine', 'bed_assembly', 'roda_RR', 'roda_RL'],
    ])
    expect(doc.assemblies.a3_camion.children[0].ref).toBe('a1_cabine')
    const truckAsm = h.assemblies.find((a) => a.nodeId === 'truck')!
    expect(truckAsm.children.find((c) => c.nodeId === 'w3')).toMatchObject({
      id: 'roda_RR',
      proposed: 'roda_3',
    })
  })

  it('says what keeps it from being exported', () => {
    const bad = (s: Partial<HierarchyExport>) => buildHierarchy(truck(), settings(s)).problems
    expect(bad({ children: { 'truck/w3': 'roda_4' } })).toEqual([
      'Assembly truck: two of its pieces are called roda_4.',
    ])
    // nor two pieces of the product, in different assemblies
    expect(bad({ children: { 'truck/w3': 'roda_1' } })).toEqual([
      'Pieces of cab and of truck are both called roda_1.',
    ])
    expect(bad({ assemblies: { cab2: 'bed_assembly' } })).toEqual([
      'Two assemblies are called bed_assembly.',
    ])
    expect(bad({ assemblies: { truck: 'roda' } })).toEqual([
      'roda is the name of both a piece and an assembly.',
    ])
    expect(bad({ assemblies: { truck: 'my truck' } })[0]).toMatch(/letters, digits/)
    expect(bad({ unit: 0 })[0]).toMatch(/unit/)
  })

  it('refuses what the hierarchy cannot hold', () => {
    const project = truck()
    project.stages.cab2.members.find((m) => m.nodeId === 'roof')!.visible = false
    expect(buildHierarchy(project, settings()).problems[0]).toMatch(/hidden/)

    const unlocked = truck()
    unlocked.stages.truck.partOverrides = { 'cab2/roof': { free: true, pose: at(0) } }
    expect(buildHierarchy(unlocked, settings()).problems[0]).toMatch(/unlocked/)

    const empty = truck()
    empty.board.edges = empty.board.edges.filter((e) => e.from !== 'roof')
    expect(buildHierarchy(empty, settings()).problems[0]).toMatch(/adds no piece/)
  })

  it('keeps the export settings through a save', () => {
    expect(normalizeHierarchy(null)).toBeNull()
    expect(normalizeHierarchy({ unit: -1, forward: '+Y', assemblies: { a: ' x ', b: 3 } })).toEqual(
      { unit: 1, assemblies: { a: 'x' }, children: {}, splitColors: true },
    )
    const saved = normalizeProject({ ...truck(), hierarchy: settings({ unit: 0.001 }) })!
    expect(saved.hierarchy?.unit).toBe(0.001)
    expect(truck().hierarchy).toBeNull()
  })

  it('numbers stages that share a name', () => {
    const project = truck()
    project.board.nodes.find((n) => n.id === 'cab2')!.label = 'Cab 1'
    project.board.nodes.find((n) => n.id === 'bed1')!.label = 'Cab 1'
    const h = buildHierarchy(project, settings({ assemblies: { cab2: 'cab', bed1: 'bed_asm' } }))
    expect(h.problems).toEqual([])
    const names = h.assemblies.flatMap((a) => a.stageNames)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toContain('cab_1_2')
  })

  describe('colors', () => {
    const paint = (colors: Record<string, string | null>) => {
      const project = truck()
      for (const [id, color] of Object.entries(colors)) {
        project.board.nodes.find((n) => n.id === id)!.color = color
      }
      return project
    }
    const partsOf = (project = truck(), over: Partial<HierarchyExport> = {}) => {
      const h = buildHierarchy(project, settings(over))
      expect(h.problems).toEqual([])
      return { h, parts: (h.document as unknown as Doc).parts as Record<string, any> }
    }

    it('makes a class of each color a file comes in', () => {
      const { h, parts } = partsOf(paint({ w3: '#0000FF', w4: '#0000ff' }))
      expect(
        Object.keys(parts)
          .filter((p) => p.startsWith('roda'))
          .sort(),
      ).toEqual(['roda_000000', 'roda_0000ff'])
      expect(parts.roda_0000ff).toMatchObject({ color: [0, 0, 1], color_variable: false })
      // both classes are one file
      expect(parts.roda_000000.path).toBe(parts.roda_0000ff.path)
      const truckAsm = h.assemblies.find((a) => a.name === 'truck')!
      expect(truckAsm.children.filter((c) => c.ref === 'roda_0000ff').map((c) => c.id)).toEqual([
        'roda_0000ff_1',
        'roda_0000ff_2',
      ])
    })

    it('keeps one part per file when asked, its color variable if its pieces differ', () => {
      const { parts } = partsOf(paint({ w3: '#0000ff' }), { splitColors: false })
      expect(Object.keys(parts).filter((p) => p.startsWith('roda'))).toEqual(['roda'])
      expect(parts.roda).toMatchObject({
        color_variable: true,
        color: [0.603922, 0.592157, 0.670588],
      })
    })

    it('takes the default color as a color like any other', () => {
      const { parts } = partsOf(paint({ w1: null, w2: null, w3: null, w4: null }))
      expect(parts.roda).toMatchObject({
        color_variable: false,
        color: [0.603922, 0.592157, 0.670588],
      })
      // beside black pieces of its file, a class of its own
      const mixed = partsOf(paint({ w1: null })).parts
      expect(mixed.roda_9a97ab).toMatchObject({ color_variable: false })
      expect(mixed.roda_000000).toMatchObject({ color_variable: false, color: [0, 0, 0] })
      // one part per file: its color varies
      const one = partsOf(paint({ w1: null }), { splitColors: false }).parts
      expect(one.roda.color_variable).toBe(true)
    })
  })

  it('makes names the pipeline takes', () => {
    expect(slug(' Roof Top! ')).toBe('roof_top')
    expect(slug('ã')).toBe('item')
  })
})
