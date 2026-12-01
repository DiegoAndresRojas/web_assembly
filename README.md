# Mesh Studio — app

See the [repository README](../README.md) for the product, roadmap and
working agreements.

## Layout

| Path             | Contents                                                          |
| ---------------- | ----------------------------------------------------------------- |
| `src/types/`     | The persisted project model.                                      |
| `src/lib/`       | Pure logic: board graph, timeline evaluation, migrations.         |
| `src/lib/three/` | The imperative three.js session, mesh loading, snapping, export.  |
| `src/store/`     | Zustand store, split into slices.                                 |
| `src/hooks/`     | Glue between the store and the three.js session.                  |
| `src/views/`     | Screens: projects, board, world (3D) and its timeline.            |
| `src/components/`| Shared UI components.                                             |
| `src/styles/`    | Design tokens and shared classes.                                 |

Tests live next to the code they cover (`*.test.ts`) and run with
`npm test`.

## Export and import

**Export** (on each project card) asks for a format:

- **Project (.meshstudio):** everything in the project, to keep, share or import again as it is.
- **For training:** downloads `<project>.hierarchy.zip`, which holds:

  - `assembly.json`: the assembly hierarchy the training pipeline reads (format 1, in meters).
  - `meshes/`: the file of each piece.

The hierarchy comes from the board:

- Each chain of assemblies, read from its last node, becomes one assembly, and each node in it becomes a stage.
- A node that takes in two or more assemblies joins them as sub-assemblies.

- Pieces made from the same file are numbered across the whole product, in
  the order they go in: a sub-assembly's `roda_1` … `roda_4`, then the next
  one's `roda_5` … No two pieces share a name.
- Every piece keeps its color, the default one too. With **A file in
  different colors is a different class for each color** on (the default),
  `roda` in black and in blue goes out as two parts, `roda_000000` and
  `roda_0000ff`, sharing the file.
- Off, it is one part with a **variable color**: it goes out with
  `color_variable: true`, so the model must not use color to recognise it.

The dialog asks for the world unit and the names. It keeps these answers in
the project.

**Import** takes either format and tells them apart by their contents. A
hierarchy is laid out as a board (`src/lib/hierarchyImport.ts`):

- one chain of nodes per assembly;
- each piece posed where the hierarchy puts it.

It has no animations or keypoint links, but exported again it gives the same
hierarchy. The logic lives in `src/lib/hierarchy.ts`.
