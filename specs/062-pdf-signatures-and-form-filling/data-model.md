# Data model

- Private collection • version, revision and bounded entries. Each entry contains a Unicode name, description, dimensions and RGBA bytes. Only an explicit library command changes a revision.
- Signature • independent page stamp with its own ID, description, bounds, appearance and figure association. Draft to applied to saved follows ordinary mark history.
- Form • terminal field with label, kind, constraints, current value and available choices. Resolve identifiers only against the inspected revision. A group change updates all associated widgets in the same undo step.
