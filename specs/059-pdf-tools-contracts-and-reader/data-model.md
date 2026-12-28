# PDF session and edit model • 2026-12-28

US1 defines a future edit protocol. US2 and US3 rely only on its source and view invariants. The unit of isolation is one local tab, revision and operation generation. See [boundary contract](contracts/pdf-tools.md).

## Typed vocabulary

```ts
type Id<Tag extends string> = string & { readonly kind: Tag };
type Page = Id<'page'>;
type Mark = Id<'annotation'>;
type Asset = Id<'asset'>;
type Source = Id<'source'>;
type Point = readonly [number, number];
type Box = readonly [number, number, number, number];
type Alt =
  { kind: 'unset' | 'decorative' } | { kind: 'description'; text: string };
type Content =
  | { kind: 'text' | 'note'; text: string }
  | { kind: 'highlight'; quads: [Point, Point, Point, Point][] }
  | { kind: 'ink'; strokes: Point[][] }
  | {
      kind: 'signature';
      mode: 'typed' | 'drawn' | 'image';
      asset: Asset;
      description: string;
    }
  | { kind: 'image'; asset: Asset; alt: Alt };
type Edit =
  | { op: 'arrange'; pages: Page[] }
  | { op: 'insert'; source: Source; pages: Page[]; before: Page | null }
  | { op: 'put'; id: Mark; page: Page; box: Box; content: Content }
  | { op: 'delete'; id: Mark }
  | { op: 'fill'; field: Id<'field'>; value: string | boolean | string[] };
type Action =
  | Edit
  | { op: 'undo' | 'redo' | 'save' | 'saveAs' }
  | { op: 'exportPages'; pages: Page[] };
```

## Invariants

- Assign opaque immutable IDs at import using source namespace plus original object identity and occurrence. Allocate fresh IDs for copied objects and inserted pages, including duplicate imports. Keep the mapping through history, recovery and reopen via verified serialized object references and annotation identifiers. Never address a page by its current display index. Transform finite unrotated crop-box coordinates into display space only for rendering and hit testing.
- Arrange supplies the complete ordered surviving subset, nonempty and unique. Remap links, named destinations, outlines, labels, widgets, structure parents and mark anchors by ID. Clone shared resources once per import graph. Explicitly resolve removed destinations and field-name conflicts before commit or refuse without mutation. Undo restores the prior graph. Export projects a separate graph with identical checks.
- Validate each command against the tab, base revision and capabilities. One accepted transaction creates one immutable history node. Keep current and last committed IDs distinct from the monotonically increasing operation generation. Dirty iff the IDs differ. Undo and redo move the cursor. A new branch drops redo. Saving commits only the snapshotted node. Later edits remain dirty. Cancellation and export never move the committed ID.
- The session owns volatile view state, password, source lease, worker and operation generation. Only source revision changes invalidate the facts and attachment directory. Drop stale replies by owner, generation and revision. Release leases, bytes, handles and password references at disposal.
