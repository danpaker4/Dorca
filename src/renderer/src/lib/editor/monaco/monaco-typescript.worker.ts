import { initialize } from 'monaco-editor/esm/vs/common/initialize.js'
import { TypeScriptHighlightWorker } from './typescript-highlight-worker'

self.onmessage = () => {
  initialize(
    (...args: ConstructorParameters<typeof TypeScriptHighlightWorker>) =>
      new TypeScriptHighlightWorker(...args)
  )
}
