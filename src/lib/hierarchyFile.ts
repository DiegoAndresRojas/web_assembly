// The assembly hierarchy (lib/hierarchy.ts) as one file for the training
// pipeline: a ZIP holding `assembly.json` and, under `meshes/`, the file
// of each piece as it was uploaded. Unzipped anywhere, assembly.json finds
// its meshes next to it. Such a ZIP can also be brought back in as a
// project (lib/hierarchyImport.ts).
import { buildHierarchy, type Hierarchy } from '@/lib/hierarchy'
import { projectFromHierarchy, type StoredFiles } from '@/lib/hierarchyImport'
import { meshBytes, putFile } from '@/lib/meshFiles'
import { normalizeProject } from '@/lib/migrations'
import { buildZip, type ZipEntry, type ZipFile } from '@/lib/zip'
import type { HierarchyExport, Project } from '@/types/project'

export const HIERARCHY_MANIFEST = 'assembly.json'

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
  const written = new Set<string>()
  for (const part of hierarchy.parts) {
    // (parts that differ only in color share one file)
    if (written.has(part.path)) continue
    written.add(part.path)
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

export interface UnpackedHierarchy {
  project: Project
  /** Pieces whose file did not come with it, by name. */
  missing: string[]
  /** What will not come out the same if it is exported again. */
  notes: string[]
}

/** The `assembly.json` of a ZIP's entries — at its root, or in the one
 *  folder it was zipped in; null when there is none. */
export function hierarchyManifest(entries: ZipFile[]): ZipFile | null {
  const found = entries
    .filter((e) => e.name === HIERARCHY_MANIFEST || e.name.endsWith('/' + HIERARCHY_MANIFEST))
    .sort((a, b) => a.name.split('/').length - b.name.split('/').length)
  return found[0] ?? null
}

/** Brings an exported hierarchy back as a project, storing the mesh files
 *  it carries. A piece's file is looked for where assembly.json says, and
 *  else by its file name anywhere in the ZIP. */
export async function unpackHierarchy(
  entries: ZipFile[],
  manifest: ZipFile,
  fileName: string,
): Promise<UnpackedHierarchy> {
  let doc: unknown
  try {
    doc = JSON.parse(new TextDecoder().decode(await manifest.read()))
  } catch {
    throw new Error('its assembly.json cannot be read')
  }
  const base = manifest.name.slice(0, manifest.name.length - HIERARCHY_MANIFEST.length)
  const files: StoredFiles = {}
  const parts = (doc as { parts?: Record<string, { path?: unknown }> })?.parts ?? {}
  for (const part of Object.values(parts)) {
    if (typeof part?.path !== 'string' || part.path in files) continue
    const path = part.path.replaceAll('\\', '/')
    const leaf = path.split('/').pop()!
    const entry =
      entries.find((e) => e.name === base + path.replace(/^\.\//, '')) ??
      entries.find((e) => e.name.split('/').pop() === leaf)
    if (!entry) {
      files[part.path] = null
      continue
    }
    const data = await entry.read()
    files[part.path] = { hash: await putFile(data), bytes: data.byteLength }
  }
  const name = fileName.replace(/\.zip$/i, '').replace(/\.hierarchy$/i, '') || 'Project'
  const imported = projectFromHierarchy(doc, files, name)
  const project = normalizeProject(imported.project)
  if (!project) throw new Error('its assembly.json cannot be laid out as a project')
  return { project, missing: imported.missing, notes: imported.notes }
}
