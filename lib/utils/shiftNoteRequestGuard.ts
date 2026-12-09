export interface ShiftNoteRequestToken {
  readonly epoch: number
  readonly sequence: number
  readonly kind: 'load' | 'mutation'
  readonly editorRevision: number
}

// One guard belongs to one mounted shift/account editor. A new mount of the
// same shift has a different lifetime: A -> B -> A cannot revive A's old work.
export function createShiftNoteRequestGuard() {
  let active = false
  let epoch = 0
  let loadSequence = 0
  let mutationSequence = 0
  let editorRevision = 0
  let mutationPending = false
  const current = (token: ShiftNoteRequestToken) => active && token.epoch === epoch
    && token.sequence === (token.kind === 'load' ? loadSequence : mutationSequence)

  return {
    activate() { active = true; epoch++ },
    dispose() { active = false; epoch++; mutationPending = false },
    editorChanged() { editorRevision++ },
    beginLoad(): ShiftNoteRequestToken | null {
      if (!active || mutationPending) return null
      return { epoch, sequence: ++loadSequence, kind: 'load', editorRevision }
    },
    beginMutation(): ShiftNoteRequestToken | null {
      if (!active || mutationPending) return null
      mutationPending = true
      loadSequence++
      return { epoch, sequence: ++mutationSequence, kind: 'mutation', editorRevision }
    },
    isCurrent: current,
    isEditorCurrent(token: ShiftNoteRequestToken) {
      return current(token) && token.editorRevision === editorRevision
    },
    finishMutation(token: ShiftNoteRequestToken) {
      if (token.kind === 'mutation' && current(token)) mutationPending = false
    },
  }
}
