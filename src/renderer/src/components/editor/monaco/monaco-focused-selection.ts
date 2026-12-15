import type { editor } from 'monaco-editor'

/** Monaco selections live in its text model, not the DOM selection API that app shortcuts read. */
export function readFocusedMonacoSelection(
  editorInstance: editor.IStandaloneCodeEditor
): string | null {
  if (!editorInstance.hasTextFocus()) {
    return null
  }
  const model = editorInstance.getModel()
  const selection = editorInstance.getSelection()
  if (!model || !selection || selection.isEmpty()) {
    return null
  }
  return model.getValueInRange(selection)
}
