// The assembly hierarchy (lib/hierarchy.ts) as one file for the training
// pipeline: a ZIP holding `assembly.json` and, under `meshes/`, the file
// of each piece as it was uploaded. Unzipped anywhere, assembly.json finds
// its meshes next to it.
import { buildHierarchy, type Hierarchy } from '@/lib/hierarchy'
import { meshBytes } from '@/lib/meshFiles'
import { buildZip, type ZipEntry } from '@/lib/zip'
import type { HierarchyExport, Project } from '@/types/project'

export function hierarchyFileName(project: Project): string {
  const base = project.name
    .trim()
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return (base || 'project') + '.hierarchy.zip'
}

export interface PackedHierarchy {
  blob: Blob
  hierarchy: Hierarchy
}

/** Throws with the hierarchy's problems when it cannot be exported. */
export async function packHierarchy(
  project: Project,
  settings: HierarchyExport,
): Promise<PackedHierarchy> {
  const hierarchy = buildHierarchy(project, settings)
  if (hierarchy.problems.length) throw new Error(hierarchy.problems.join(' '))
  const entries: ZipEntry[] = [
    {
      name: 'assembly.json',
      blob: new Blob([JSON.stringify(hierarchy.document, null, 2) + '\n'], {
        type: 'application/json',
      }),
    },
  ]
  for (const part of hierarchy.parts) {
    const mesh = project.meshes.find((m) => m.id === part.meshId)!
    let data: ArrayBuffer
    try {
      data = await meshBytes(mesh)
    } catch {
      throw new Error(`the file of ${mesh.name} is not in this browser`)
    }
    entries.push({ name: part.path, blob: new Blob([data]) })
  }
  return { blob: await buildZip(entries), hierarchy }
}
