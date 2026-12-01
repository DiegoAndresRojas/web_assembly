// The way back from lib/hierarchy.ts: an assembly hierarchy
// (`assembly.json`, format 1) laid out as a board. Each assembly becomes a
// chain of assembly nodes, one per stage; each piece a mesh node wired into
// the stage it goes in, posed where the hierarchy puts it; a sub-assembly
// is the last node of its own chain, wired into its parent's.
//
// What the hierarchy does not hold is not made up: no keypoint links (the
// poses stand on their own), no animations, and every stage of a chain
// shares the frame of its last one. Exported again, the board gives back
// the same hierarchy, names included (they are kept in project.hierarchy).
import * as THREE from 'three'

import { MESH_H, NODE_W } from './constants'
import { matrixPose } from './rigid'
import { uid } from './utils'
import type { HierarchyExport } from '@/types/project'

/** A mesh file the hierarchy names, once stored (null: not in the file). */
export type StoredFiles = Record<string, { hash: string; bytes: number } | null>

export interface ImportedHierarchy {
  /** For normalizeProject. */
  project: Record<string, unknown>
  /** Pieces whose file did not come with it, by name. */
  missing: string[]
  /** What will not come out the same if it is exported again. */
  notes: string[]
}

type Doc = {
  world_unit_m?: unknown
  project?: unknown
  parts: Record<
    string,
    { path?: unknown; scale_to_meters?: unknown; color?: unknown; color_variable?: unknown }
  >
  assemblies: Record<
    string,
    {
      children?: Array<{ id?: unknown; ref?: unknown; T?: unknown }>
      sequence?: unknown[][]
      stage_names?: unknown[]
    }
  >
}

/** Whether a parsed JSON is an assembly hierarchy this app can read. */
export function isHierarchy(doc: unknown): boolean {
  if (!doc || typeof doc !== 'object') return false
  const d = doc as Record<string, unknown>
  return (
    d.format_version === 1 &&
    d.units === 'meters' &&
    !!d.parts &&
    typeof d.parts === 'object' &&
    !!d.assemblies &&
    typeof d.assemblies === 'object'
  )
}

function toHex(color: unknown): string | null {
  if (!Array.isArray(color) || color.length !== 3) return null
  const byte = (v: unknown) =>
    Math.max(0, Math.min(255, Math.round(Number(v) * 255)))
      .toString(16)
      .padStart(2, '0')
  return '#' + color.map(byte).join('')
}

/** The pose of a 4×4 row-major transform in meters, in world units. */
function poseOf(T: unknown, unit: number) {
  const rows = Array.isArray(T) && T.length === 4 ? (T as number[][]) : null
  if (!rows) return matrixPose(new THREE.Matrix4())
  const m = new THREE.Matrix4().set(
    ...(rows.flat().map(Number) as Parameters<THREE.Matrix4['set']>),
  )
  for (const i of [12, 13, 14]) m.elements[i] /= unit
  return matrixPose(m)
}

/** Room on the board between stages, and between the pieces under one. */
const STAGE_DX = 220
const PIECE_DY = MESH_H + 24
const ROW_GAP = 120

/** Throws when `raw` is not a hierarchy, or one that cannot be laid out. */
export function projectFromHierarchy(
  raw: unknown,
  files: StoredFiles,
  fallbackName: string,
): ImportedHierarchy {
  if (!isHierarchy(raw))
    throw new Error('this is not an assembly hierarchy (assembly.json, format 1)')
  const doc = raw as Doc
  const hinted = Number(doc.world_unit_m)
  const unit = hinted > 0 ? hinted : 1
  const missing: string[] = []
  const notes: string[] = []

  // one mesh per file: parts that differ only in color share theirs
  const meshes: Array<Record<string, unknown>> = []
  const meshOf: Record<string, string> = {}
  const meshOfPath: Record<string, string> = {}
  for (const [name, part] of Object.entries(doc.parts)) {
    const path = typeof part.path === 'string' ? part.path : ''
    const file = files[path] ?? null
    if (!file) missing.push(name)
    if (path && meshOfPath[path]) {
      meshOf[name] = meshOfPath[path]
      continue
    }
    const ext = (path.match(/\.([^./\\]+)$/)?.[1] ?? 'stl').toLowerCase()
    const leaf = path.replaceAll('\\', '/').split('/').pop()
    const id = uid()
    meshOf[name] = id
    if (path) meshOfPath[path] = id
    meshes.push({
      id,
      name: leaf || `${name}.${ext}`,
      ext,
      hash: file?.hash ?? null,
      bytes: file?.bytes ?? 0,
    })
  }

  // sub-assemblies before the assemblies that hold them
  const order: string[] = []
  const state = new Map<string, 'open' | 'done'>()
  const visit = (name: string, path: string[]) => {
    if (state.get(name) === 'done') return
    if (state.get(name) === 'open') {
      throw new Error(`the assemblies hold each other: ${[...path, name].join(' → ')}`)
    }
    state.set(name, 'open')
    for (const child of doc.assemblies[name].children ?? []) {
      const ref = String(child.ref)
      if (ref in doc.assemblies) visit(ref, [...path, name])
    }
    state.set(name, 'done')
    order.push(name)
  }
  for (const name of Object.keys(doc.assemblies)) visit(name, [])

  const nodes: Array<Record<string, unknown>> = []
  const edges: Array<Record<string, unknown>> = []
  const stages: Record<string, { kind: 'assembly'; members: unknown[] }> = {}
  const settings: HierarchyExport = { unit, assemblies: {}, children: {}, splitColors: true }
  const endOf: Record<string, string> = {}
  let rowY = 0
  for (const name of order) {
    const asm = doc.assemblies[name]
    const children = new Map((asm.children ?? []).map((c) => [String(c.id), c]))
    const sequence = (asm.sequence ?? []).map((step) =>
      Array.isArray(step) ? step.map(String) : [],
    )
    if (!sequence.length) throw new Error(`assembly ${name} has no stages`)
    const stageIds = sequence.map(() => uid())
    const endId = stageIds[stageIds.length - 1]
    endOf[name] = endId
    settings.assemblies[endId] = name
    const firstSubs = sequence[0].filter((id) => {
      const ref = String(children.get(id)?.ref)
      return ref in doc.assemblies
    })
    if (firstSubs.length === 1) {
      notes.push(
        `${name} starts from a single sub-assembly: on the board it reads as that assembly's next stages`,
      )
    }
    let tallest = 0
    sequence.forEach((step, k) => {
      const stageId = stageIds[k]
      const x = k * STAGE_DX
      const label = asm.stage_names?.[k]
      nodes.push({
        id: stageId,
        kind: 'assembly',
        x,
        y: rowY,
        label: typeof label === 'string' && label ? label : `${name} ${k + 1}`,
      })
      const members: unknown[] = []
      if (k > 0) {
        // the stage before, where it is: every stage shares the last one's frame
        edges.push({ id: uid(), from: stageIds[k - 1], to: stageId })
        members.push({ nodeId: stageIds[k - 1], visible: true, opacity: 1 })
      }
      let below = 0
      for (const childId of step) {
        const child = children.get(childId)
        if (!child) throw new Error(`assembly ${name}: its sequence names ${childId}, not a child`)
        const ref = String(child.ref)
        const pose = poseOf(child.T, unit)
        let nodeId: string
        if (ref in doc.assemblies) {
          nodeId = endOf[ref]
        } else if (ref in doc.parts) {
          nodeId = uid()
          const part = doc.parts[ref]
          const toMeters = Number(part.scale_to_meters)
          nodes.push({
            id: nodeId,
            kind: 'mesh',
            meshId: meshOf[ref],
            x,
            y: rowY + NODE_W / 2 + 40 + MESH_H / 2 + below * PIECE_DY,
            scale: (toMeters > 0 ? toMeters : 1) / unit,
            // a variable color is the default one on the board
            color: part.color_variable === true ? null : toHex(part.color),
          })
          below++
        } else {
          throw new Error(`assembly ${name}: ${childId} is made of ${ref}, which is not there`)
        }
        edges.push({ id: uid(), from: nodeId, to: stageId })
        members.push({ nodeId, visible: true, opacity: 1, pose })
        settings.children[`${endId}/${nodeId}`] = childId
      }
      tallest = Math.max(tallest, below)
      stages[stageId] = { kind: 'assembly', members }
    })
    rowY += NODE_W + 40 + tallest * PIECE_DY + ROW_GAP
  }

  const name = typeof doc.project === 'string' && doc.project.trim() ? doc.project : fallbackName
  return {
    project: { name, meshes, board: { nodes, edges, frames: [] }, stages, hierarchy: settings },
    missing,
    notes,
  }
}
