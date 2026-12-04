import type { EditorClient } from '@exo/plugin-sdk'
import { connectBrowserPlugin } from '@exo/plugin-sdk/browser'
import { followTheme } from '@exo/plugin-sdk/theme'
import '@exo/plugin-sdk/theme.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { normalizeScenePath, parseSceneText, type SceneDocument } from '../core/scene'
import { loadWorkspace } from '../core/workspace'
import { renderBootError, renderBootLoading } from './boot-screen'
import { SceneEditor } from './SceneEditor'
import { SceneViewport } from './Viewport'
import './scene.css'

function showBootError(root: HTMLElement, message: string, path?: string): void {
  renderBootError(root, {
    title: 'Could not open this scene',
    message,
    ...(path ? { path } : {}),
    hint: 'Fix the file in a text editor, then reopen it. Tenon never silently rewrites an invalid scene.',
  })
}

async function readScene(editor: EditorClient): Promise<SceneDocument> {
  const content = await editor.readFile(editor.file.path, 'utf8')
  return parseSceneText(content.text)
}

async function main(): Promise<void> {
  const rootElement = document.getElementById('root')
  if (!rootElement) throw new Error('Missing #root.')

  renderBootLoading(rootElement, {
    title: 'Opening scene',
    message: 'Connecting to the Exo shell…',
    hint: 'This can take a moment on a large workspace.',
  })

  const connection = await connectBrowserPlugin()
  if (connection.mode !== 'editor') {
    throw new Error('The Tenon scene editor must be mounted in editor mode.')
  }

  const editor = connection.editor
  await followTheme(editor)

  editor.onError((error) => {
    console.error('TENON_SCENE_SHELL_ERROR', error)
  })

  renderBootLoading(rootElement, {
    title: 'Opening scene',
    message: 'Reading the scene document…',
    path: editor.file.path,
    hint: 'This can take a moment on a large workspace.',
  })

  let initialDoc: SceneDocument
  try {
    initialDoc = await readScene(editor)
  } catch (error) {
    showBootError(
      rootElement,
      error instanceof Error ? error.message : String(error),
      editor.file.path,
    )
    return
  }

  const canWrite =
    editor.capabilities.write &&
    editor.initialization.permissions.includes('workspace:write')
  const scenePath = normalizeScenePath(editor.file.path)
  const levelMode = scenePath.startsWith('/levels/')

  renderBootLoading(rootElement, {
    title: 'Loading workspace resources',
    message: 'Reading the project, schemas, scenes, and assets…',
    path: scenePath,
    hint: 'This can take a moment on a large workspace.',
  })

  const workspace = await loadWorkspace(editor)

  rootElement.innerHTML = ''
  createRoot(rootElement).render(
    <StrictMode>
      <SceneEditor
        client={editor}
        initialDoc={initialDoc}
        scenePath={scenePath}
        levelMode={levelMode}
        canWrite={canWrite}
        workspace={workspace}
        Viewport={SceneViewport}
      />
    </StrictMode>,
  )
}

main().catch((error: unknown) => {
  const root = document.getElementById('root')
  if (root) {
    renderBootError(root, {
      title: 'Could not open this scene',
      message: error instanceof Error ? error.message : String(error),
      hint: 'Reload the scene from the Exo shell. Tenon never silently rewrites a scene.',
    })
  }
  console.error('TENON_SCENE_BOOT_ERROR', error)
})
