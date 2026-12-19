import type { editor } from 'monaco-editor'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useMonacoGitBlame } from '../blame/use-monaco-git-blame'
import { MonacoGitBlame } from '../git-blame/MonacoGitBlame'
import { MonacoGitChanges } from '../git-inline/MonacoGitChanges'

export function MonacoFileGitDecorations({
  editor,
  fileId,
  relativePath,
  passiveMirror,
  autoHeight,
  readOnly
}: {
  editor: editor.IStandaloneCodeEditor | null
  fileId: string
  relativePath: string
  passiveMirror: boolean
  autoHeight: boolean
  readOnly: boolean
}): React.JSX.Element {
  const inlineBlameEnabled = useAppStoreKey(
    'settings',
    (settings) => settings?.editorInlineBlame === true
  )
  const enabled = !passiveMirror && !autoHeight
  useMonacoGitBlame({
    mountedEditor: editor,
    fileId,
    passiveMirror,
    inlineEnabled: inlineBlameEnabled
  })

  return (
    <>
      <MonacoGitChanges
        source={editor}
        fileId={fileId}
        relativePath={relativePath}
        enabled={enabled && !readOnly}
      />
      <MonacoGitBlame
        source={editor}
        fileId={fileId}
        relativePath={relativePath}
        enabled={enabled && !inlineBlameEnabled}
      />
    </>
  )
}
