import { useMemo, useState } from 'react'

import { Button } from '@/components/Button'
import { Dialog } from '@/components/Dialog'
import { buildHierarchy, defaultHierarchy } from '@/lib/hierarchy'
import { useStore } from '@/store'
import type { HierarchyExport, Project } from '@/types/project'

const UNITS: Array<[number, string]> = [
  [0.001, 'Millimeters'],
  [0.01, 'Centimeters'],
  [0.1, 'Decimeters'],
  [1, 'Meters'],
]

const small = { fontSize: 12, height: 28, minHeight: 28 }
const grid = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
  gap: 'var(--space-2) var(--space-3)',
  alignItems: 'center',
} as const

/** A name that may be left to what is proposed (shown greyed). */
function NameInput({
  value,
  proposed,
  label,
  onChange,
}: {
  value: string
  proposed: string
  label: string
  onChange: (value: string) => void
}) {
  return (
    <input
      className="input"
      aria-label={label}
      style={small}
      value={value}
      placeholder={proposed}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

type Format = 'project' | 'training'

/** Exports a project in one of two ways:
 *  - as a project file (.meshstudio): everything, to keep, hand over or
 *    import again as it was;
 *  - for training: the assembly hierarchy the training pipeline reads
 *    (assembly.json) and the meshes of its pieces. It asks what the board
 *    alone cannot say — the world's unit and the names — and keeps the
 *    answers in the project. */
export function ExportDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [format, setFormat] = useState<Format>('project')
  const exportProject = useStore((s) => s.exportProject)
  const setSettings = useStore((s) => s.setHierarchySettings)
  const exportHierarchy = useStore((s) => s.exportHierarchy)
  const renameNode = useStore((s) => s.renameProjectNode)
  const working = useStore((s) => s.working)
  const [draft, setDraft] = useState<HierarchyExport>(
    () => project.hierarchy ?? defaultHierarchy(project),
  )
  const hierarchy = useMemo(() => buildHierarchy(project, draft), [project, draft])
  const units = UNITS.some(([u]) => u === draft.unit)
    ? UNITS
    : [...UNITS, [draft.unit, `1 unit = ${draft.unit} m`] as [number, string]]
  const nameOf = (id: string) => project.board.nodes.find((n) => n.id === id)?.label ?? ''
  const setName = (map: 'assemblies' | 'children', key: string, value: string) =>
    setDraft((d) => {
      const next = { ...d[map] }
      if (value.trim()) next[key] = value
      else delete next[key]
      return { ...d, [map]: next }
    })

  const doExport = async () => {
    if (format === 'project') {
      await exportProject(project.id)
      onClose()
      return
    }
    setSettings(project.id, draft)
    if (await exportHierarchy(project.id)) onClose()
  }
  const close = () => {
    if (format === 'training') setSettings(project.id, draft)
    onClose()
  }

  return (
    <Dialog
      open
      wide
      title={`Export ${project.name}`}
      onClose={close}
      actions={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={(format === 'training' && !!hierarchy.problems.length) || !!working}
            onClick={() => void doExport()}
          >
            Export
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Format" style={{ display: 'grid', gap: 'var(--space-2)' }}>
        {(
          [
            [
              'project',
              'Project (.meshstudio)',
              'Everything in it — board, assemblies, animations, presentations — to keep, hand over or import again as it is.',
            ],
            [
              'training',
              'For training (assembly.json + meshes)',
              'The assembly hierarchy the training pipeline reads: each chain of assemblies is one assembly, each node of it one stage.',
            ],
          ] as const
        ).map(([value, label, help]) => (
          <label
            key={value}
            style={{
              display: 'flex',
              gap: 'var(--space-2)',
              alignItems: 'flex-start',
              padding: 'var(--space-2) var(--space-3)',
              borderRadius: 'var(--radius-md)',
              border: `1px solid ${format === value ? 'var(--color-accent)' : 'var(--color-divider)'}`,
              cursor: 'pointer',
            }}
          >
            <input
              type="radio"
              name="export-format"
              checked={format === value}
              onChange={() => setFormat(value)}
              style={{ marginTop: 3 }}
            />
            <span>
              <span style={{ color: 'var(--color-neutral-200)', fontWeight: 600 }}>{label}</span>
              <span className="text-muted" style={{ display: 'block', fontSize: 11 }}>
                {help}
              </span>
            </span>
          </label>
        ))}
      </div>

      {format === 'training' && (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <div className="field" style={{ marginTop: 0, maxWidth: 220 }}>
            <label>The world is in</label>
            <select
              className="input"
              style={small}
              value={draft.unit}
              onChange={(e) => setDraft({ ...draft, unit: Number(e.target.value) })}
            >
              {units.map(([u, name]) => (
                <option key={u} value={u}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <p className="text-muted" style={{ fontSize: 11, margin: 'var(--space-2) 0 0' }}>
            Pieces made from the same file are numbered across the whole product, in the order they
            go in (roda_1, roda_2, …): no two pieces share a name.
          </p>

          <label
            style={{
              display: 'flex',
              gap: 'var(--space-2)',
              alignItems: 'flex-start',
              marginTop: 'var(--space-3)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={draft.splitColors}
              onChange={(e) => setDraft({ ...draft, splitColors: e.target.checked })}
              style={{ marginTop: 3 }}
            />
            <span>
              <span style={{ color: 'var(--color-neutral-200)' }}>
                A file in different colors is a different class for each color
              </span>
              <span className="text-muted" style={{ display: 'block', fontSize: 11 }}>
                roda in black and in blue go out as roda_000000 and roda_0000ff. Off: one roda, its
                color variable, so the model will not use color to recognise it. The default color
                counts as a color like any other.
              </span>
            </span>
          </label>
          {hierarchy.parts.length > 0 && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 'var(--space-1) var(--space-3)',
                marginTop: 'var(--space-2)',
                fontSize: 11,
              }}
            >
              {hierarchy.parts.map((part) => (
                <span
                  key={part.name}
                  title={
                    part.variable
                      ? 'Variable color: may change, not a feature of the piece'
                      : `Fixed color ${part.color}: part of what the piece is`
                  }
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <span
                    aria-hidden
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 2,
                      background: part.variable
                        ? 'conic-gradient(#e5484d, #f5d90a, #46a758, #0090ff, #8e4ec6, #e5484d)'
                        : part.color,
                      border: '1px solid var(--color-divider)',
                    }}
                  />
                  <span style={{ color: 'var(--color-neutral-200)' }}>{part.name}</span>
                  <span className="text-muted">{part.variable ? 'variable' : 'fixed'}</span>
                </span>
              ))}
            </div>
          )}

          {hierarchy.assemblies.map((asm) => (
            <section
              key={asm.nodeId}
              style={{
                marginTop: 'var(--space-4)',
                paddingTop: 'var(--space-3)',
                borderTop: '1px solid var(--color-divider)',
              }}
            >
              <div style={grid}>
                <label style={{ fontWeight: 600, color: 'var(--color-neutral-200)' }}>
                  Assembly
                </label>
                <NameInput
                  label="Assembly name"
                  value={draft.assemblies[asm.nodeId] ?? ''}
                  proposed={asm.proposed}
                  onChange={(v) => setName('assemblies', asm.nodeId, v)}
                />
              </div>
              <div className="text-muted" style={{ fontSize: 11, margin: 'var(--space-3) 0 4px' }}>
                Stages — renaming one renames its node on the board
              </div>
              <div style={grid}>
                {asm.sequence.map((ids, k) => {
                  const nodeId = asm.stages[k]
                  return (
                    <StageRow
                      key={nodeId}
                      name={asm.stageNames[k]}
                      label={nameOf(nodeId)}
                      adds={ids.join(', ')}
                      onRename={(label) => renameNode(project.id, nodeId, label)}
                    />
                  )
                })}
              </div>
              <div className="text-muted" style={{ fontSize: 11, margin: 'var(--space-3) 0 4px' }}>
                Pieces
              </div>
              <div style={grid}>
                {asm.children.map((child) => (
                  <ChildRow
                    key={child.key}
                    refName={child.ref}
                    value={draft.children[child.key] ?? ''}
                    proposed={child.proposed}
                    onChange={(v) => setName('children', child.key, v)}
                  />
                ))}
              </div>
            </section>
          ))}

          {hierarchy.problems.length > 0 && (
            <div
              role="alert"
              style={{
                marginTop: 'var(--space-4)',
                padding: 'var(--space-3)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--color-neutral-900)',
                color: 'var(--color-neutral-200)',
                fontSize: 12,
              }}
            >
              <strong>To fix before exporting</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: '1.2em' }}>
                {hierarchy.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}

function StageRow({
  name,
  label,
  adds,
  onRename,
}: {
  name: string
  label: string
  adds: string
  onRename: (label: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft?.trim() && draft.trim() !== label) onRename(draft.trim())
    setDraft(null)
  }
  return (
    <>
      <input
        className="input"
        aria-label="Stage name"
        title={`Exported as ${name}`}
        style={small}
        value={draft ?? label}
        spellCheck={false}
        onFocus={() => setDraft(label)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <span
        className="text-muted"
        title={adds}
        style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
      >
        {name === label ? '' : `${name} · `}+ {adds}
      </span>
    </>
  )
}

function ChildRow({
  refName,
  value,
  proposed,
  onChange,
}: {
  refName: string
  value: string
  proposed: string
  onChange: (value: string) => void
}) {
  return (
    <>
      <NameInput
        label={`Name of this ${refName}`}
        value={value}
        proposed={proposed}
        onChange={onChange}
      />
      <span className="text-muted" style={{ fontSize: 11 }}>
        {refName}
      </span>
    </>
  )
}
