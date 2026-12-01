import { describe, expect, it } from 'vitest'

import { buildHierarchy, defaultHierarchy } from './hierarchy'
import { truck } from './hierarchy.fixture'
import { isHierarchy, projectFromHierarchy, type StoredFiles } from './hierarchyImport'
import { normalizeProject } from './migrations'

/** The truck exported, with every mesh file "stored". */
function exported(project = truck(), splitColors = true) {
  const settings = {
    ...defaultHierarchy(project),
    assemblies: { truck: 'a3_camion' },
    splitColors,
  }
  const h = buildHierarchy(project, settings)
  const files: StoredFiles = {}
  for (const part of h.parts) files[part.path] = { hash: 'h-' + part.name, bytes: 10 }
  return { doc: JSON.parse(JSON.stringify(h.document)) as Record<string, unknown>, files }
}

const strip = (doc: Record<string, unknown>) => ({ ...doc, project: undefined })

describe('hierarchy import', () => {
  it('brings a variable color back as the default one', () => {
    const project = truck()
    project.board.nodes.find((n) => n.id === 'w3')!.color = '#0000ff'
    const { doc, files } = exported(project, false)
    expect((doc.parts as Record<string, any>).roda.color_variable).toBe(true)
    const imported = normalizeProject(projectFromHierarchy(doc, files, 'file').project)!
    const wheel = imported.meshes.find((m) => m.name === 'roda.stl')!
    const wheels = imported.board.nodes.filter((n) => n.meshId === wheel.id)
    expect(wheels.every((n) => n.color === null)).toBe(true)
  })

  it('brings back classes by color and variable colors', () => {
    const project = truck()
    const color = (id: string, c: string | null) =>
      (project.board.nodes.find((n) => n.id === id)!.color = c)
    color('w1', null)
    color('w3', '#0000ff')
    const { doc, files } = exported(project)
    const imported = normalizeProject(projectFromHierarchy(doc, files, 'file').project)!
    // one mesh for the three classes of wheel
    expect(imported.meshes.filter((m) => m.name === 'roda.stl')).toHaveLength(1)
    const wheels = imported.board.nodes.filter(
      (n) => n.meshId === imported.meshes.find((m) => m.name === 'roda.stl')!.id,
    )
    expect(wheels.map((n) => n.color).sort()).toEqual(['#000000', '#000000', '#0000ff', '#9a97ab'])
    const again = buildHierarchy(imported, imported.hierarchy!)
    expect((again.document as Record<string, unknown>).parts).toEqual(doc.parts)
  })

  it('knows a hierarchy when it sees one', () => {
    expect(isHierarchy(exported().doc)).toBe(true)
    expect(isHierarchy({ format: 'meshstudio-project' })).toBe(false)
    expect(() => projectFromHierarchy({}, {}, 'x')).toThrow(/not an assembly hierarchy/)
  })

  it('gives back the same hierarchy when exported again', () => {
    const { doc, files } = exported()
    const imported = projectFromHierarchy(doc, files, 'file')
    expect(imported.missing).toEqual([])
    expect(imported.notes).toEqual([])
    const project = normalizeProject(imported.project)!
    expect(project.name).toBe('Truck')
    const again = buildHierarchy(project, project.hierarchy!)
    expect(again.problems).toEqual([])
    const a = strip(again.document) as Record<string, any>
    const b = strip(doc) as Record<string, any>
    expect(a.parts).toEqual(b.parts)
    expect(Object.keys(a.assemblies).sort()).toEqual(Object.keys(b.assemblies).sort())
    for (const name of Object.keys(b.assemblies)) {
      const [x, y] = [a.assemblies[name], b.assemblies[name]]
      expect(x.sequence).toEqual(y.sequence)
      expect(x.stage_names).toEqual(y.stage_names)
      const T = new Map(x.children.map((c: any) => [c.id, c]))
      for (const child of y.children) {
        const got = T.get(child.id) as any
        expect(got.ref).toBe(child.ref)
        got.T.flat().forEach((v: number, i: number) => expect(v).toBeCloseTo(child.T.flat()[i], 9))
      }
    }
  })

  it('lays the board out as chains, with the files it was given', () => {
    const { doc, files } = exported()
    delete files['meshes/roof_top.stl']
    const imported = projectFromHierarchy(doc, files, 'file')
    expect(imported.missing).toEqual(['roof_top'])
    const project = normalizeProject(imported.project)!
    const kinds = project.board.nodes.map((n) => n.kind)
    expect(kinds.filter((k) => k === 'assembly')).toHaveLength(4) // cab ×2, bed, truck
    expect(kinds.filter((k) => k === 'mesh')).toHaveLength(7)
    const wheel = project.meshes.find((m) => m.name === 'roda.stl')!
    expect(wheel.hash).toBe('h-roda')
    const wheels = project.board.nodes.filter((n) => n.meshId === wheel.id)
    expect(wheels.every((n) => n.scale === 100 && n.color === '#000000')).toBe(true)
    expect(project.hierarchy?.unit).toBe(0.01)
  })

  it('refuses what it cannot lay out', () => {
    const { doc, files } = exported()
    const asm = doc.assemblies as Record<string, any>
    asm.cab.children.push({ id: 'loop', ref: 'a3_camion', T: null })
    asm.cab.sequence[1].push('loop')
    expect(() => projectFromHierarchy(doc, files, 'x')).toThrow(/hold each other/)
  })

  it('says when a stage would not come back the same', () => {
    const { doc, files } = exported()
    const asm = doc.assemblies as Record<string, any>
    asm.wrapper = {
      children: [{ id: 'cab', ref: 'cab', T: null }],
      sequence: [['cab']],
      stage_names: ['w'],
    }
    expect(projectFromHierarchy(doc, files, 'x').notes[0]).toMatch(/wrapper starts from a single/)
  })
})
