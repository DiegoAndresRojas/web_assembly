// A small project for the hierarchy tests (export and import).
import { normalizeProject } from './migrations'
import type { Project } from '@/types/project'

export const at = (x: number, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => ({
  pos: { x, y, z },
  rot: { x: rx, y: ry, z: rz },
})
const member = (nodeId: string, pose = at(0), visible = true) => ({
  nodeId,
  visible,
  opacity: 1,
  pose,
})

/** A small truck, drawn in meters and scaled ×100 (the world is in cm):
 *
 *    cab1 (chassis, wheel×2) → cab2 (+ roof)          = the cab
 *    bed1 (bed)                                       = the bed assembly
 *    truck (cab, bed, wheel×2)                        = the truck
 *
 *  Pieces of the same file are numbered in the order they go in. */
export function truck(over: { stages?: Record<string, unknown>; edges?: unknown[] } = {}): Project {
  const piece = (id: string, meshId: string, color = '#ff0000') => ({
    id,
    kind: 'mesh',
    meshId,
    scale: 100,
    color,
  })
  return normalizeProject({
    name: 'Truck',
    meshes: [
      { id: 'm-chassis', name: 'Chassis.stl', ext: 'stl' },
      { id: 'm-wheel', name: 'roda.stl', ext: 'STL' },
      { id: 'm-roof', name: 'Roof Top.stl', ext: 'stl' },
      { id: 'm-bed', name: 'bed.obj', ext: 'obj' },
    ],
    board: {
      nodes: [
        piece('chassis', 'm-chassis'),
        piece('w1', 'm-wheel', '#000000'),
        piece('w2', 'm-wheel', '#000000'),
        piece('roof', 'm-roof'),
        piece('bed', 'm-bed'),
        piece('w3', 'm-wheel', '#000000'),
        piece('w4', 'm-wheel', '#000000'),
        { id: 'cab1', kind: 'assembly', label: 'Cab 1' },
        { id: 'cab2', kind: 'assembly', label: 'Cab' },
        { id: 'bed1', kind: 'assembly', label: 'Bed assembly' },
        { id: 'truck', kind: 'assembly', label: 'Truck' },
        { id: 'anim', kind: 'animation' },
      ],
      edges: over.edges ?? [
        { id: 'e1', from: 'chassis', to: 'cab1' },
        { id: 'e2', from: 'w1', to: 'cab1' },
        { id: 'e3', from: 'w2', to: 'cab1' },
        { id: 'e4', from: 'cab1', to: 'cab2' },
        { id: 'e5', from: 'roof', to: 'cab2' },
        { id: 'e6', from: 'bed', to: 'bed1' },
        { id: 'e7', from: 'cab2', to: 'truck' },
        { id: 'e8', from: 'bed1', to: 'truck' },
        { id: 'e9', from: 'w3', to: 'truck' },
        { id: 'e10', from: 'w4', to: 'truck' },
        { id: 'e11', from: 'truck', to: 'anim' },
      ],
    },
    stages: over.stages ?? {
      cab1: {
        kind: 'assembly',
        members: [
          member('chassis'),
          member('w1', at(-10, 0, 5)), // front left
          member('w2', at(-10, 0, -5)), // front right
        ],
      },
      cab2: {
        kind: 'assembly',
        // the cab as it came, moved 2 cm up; the roof on top
        members: [member('cab1', at(0, 2, 0)), member('roof', at(0, 10, 0))],
      },
      bed1: { kind: 'assembly', members: [member('bed')] },
      truck: {
        kind: 'assembly',
        members: [
          member('cab2', at(-20, 0, 0)),
          member('bed1', at(20, 0, 0, 0, 90, 0)),
          member('w3', at(30, 0, -5)), // rear right
          member('w4', at(30, 0, 5)), // rear left
        ],
      },
    },
  })!
}
