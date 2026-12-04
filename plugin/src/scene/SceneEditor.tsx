import type { EditorClient } from '@exo/plugin-sdk'
import { ExoProtocolError, type FileChangedPayload } from '@exo/plugin-sdk'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { useDocumentHistory } from '../core/history'
import { useShellHistory } from '../core/useShellHistory'
import { cloneJson } from '../core/schema'
import {
  entityById,
  normalizeScenePath,
  parseSceneText,
  reachableScenes,
  sceneFileName,
  sceneToText,
  setEntityTransform,
  validateScene,
  type EntityTransform,
  type SceneDocument,
  type SceneGeneratorNode,
} from '../core/scene'
import type { LoadedWorkspace } from '../core/workspace'
import { loadWorkspace } from '../core/workspace'
import { generatorAssetPaths, loadGeneratorAssets } from '../core/generator-assets'
import type { ParsedGeneratorAsset } from '../core/generator'
import { applySceneCommand, type SceneCommand } from './scene-commands'
import { sceneFromWorkspace, sceneValidationContext } from './scene-workspace'
import { useScenePanelBridge } from './useScenePanelBridge'
import {
  generatorPreviewGroupKey,
  resolveSceneGeneratorInstances,
  type ResolvedGeneratorNode,
} from './generator-instances'
import {
  useGeneratorRuntime,
  type GeneratorRunStatus,
  type HostClientFactory,
} from './generator-runtime'
import { ExoGeneratorCache } from './generator-cache'
import { GeneratorDrawer } from './GeneratorDrawer'
import type { GeneratorScalar } from '../core/generator'
import {
  applyRuntimeEvent,
  validatePayload,
  type BindableEvent,
  type RuntimeAction,
  type RuntimeBinding,
  type RuntimeEventLogEntry,
} from './runtime-harness'
import { RuntimeHarness } from './RuntimeHarness'
import type { SceneViewportProps, TransformMode } from './Viewport'
import './scene.css'

interface Toast {
  kind: 'notice' | 'error'
  message: string
}

export interface SceneEditorProps {
  client: EditorClient
  initialDoc: SceneDocument
  scenePath: string
  levelMode: boolean
  canWrite: boolean
  workspace: LoadedWorkspace
  generatorHostUrl?: string
  generatorFactory?: HostClientFactory
  Viewport?: ComponentType<SceneViewportProps>
}

function errorMessage(error: unknown): string {
  if (error instanceof ExoProtocolError) return `${error.code}: ${error.message}`
  if (error instanceof Error) return error.message
  return String(error)
}

function generatorEntryMatches(
  entry: SceneGeneratorNode,
  assetNode: ResolvedGeneratorNode['node'],
): boolean {
  if (assetNode.name && entry.name === assetNode.name) return true
  return entry.node === assetNode.index
}

export function SceneEditor({
  client,
  initialDoc,
  scenePath,
  levelMode,
  canWrite,
  workspace: initialWorkspace,
  generatorHostUrl,
  generatorFactory,
  Viewport,
}: SceneEditorProps) {
  const history = useDocumentHistory<SceneDocument, string | null>(
    initialDoc,
    initialDoc.root,
    cloneJson,
  )
  const doc = history.doc
  const selection = history.selection
  const setSelection = history.select
  useShellHistory(client, { canWrite, undo: history.undo, redo: history.redo })
  const [savedText, setSavedText] = useState(() => sceneToText(initialDoc))
  const [mode, setMode] = useState<TransformMode>('translate')
  const [snap, setSnap] = useState(false)
  const [workspace, setWorkspace] = useState(initialWorkspace)
  const [generatorAssets, setGeneratorAssets] = useState<
    Record<string, ParsedGeneratorAsset>
  >({})
  const refreshingRef = useRef(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const [external, setExternal] = useState<FileChangedPayload | null>(null)
  const [runtimeOpen, setRuntimeOpen] = useState(false)
  const [generatorOpen, setGeneratorOpen] = useState(false)
  const [exportingKey, setExportingKey] = useState<string | null>(null)
  const [bindings, setBindings] = useState<RuntimeBinding[]>([])
  const [runtimeLog, setRuntimeLog] = useState<RuntimeEventLogEntry[]>([])
  const [runtimeTransforms, setRuntimeTransforms] = useState<Record<string, EntityTransform>>({})
  const [assetLoads, setAssetLoads] = useState<Record<string, number>>({})
  const runtimeSequence = useRef(1)
  const bindingSequence = useRef(1)
  const [pathVersion, setPathVersion] = useState(0)
  const pathRef = useRef(normalizeScenePath(scenePath))
  const pendingSaveRef = useRef<string | null>(null)
  const docRef = useRef(doc)
  const dirtyRef = useRef(false)

  const handleAssetActivity = useCallback((path: string, loading: boolean) => {
    setAssetLoads((current) => {
      const count = current[path] ?? 0
      const next = loading ? count + 1 : Math.max(0, count - 1)
      if (next === count) return current
      const updated = { ...current }
      if (next === 0) delete updated[path]
      else updated[path] = next
      return updated
    })
  }, [])

  const serialized = sceneToText(doc)
  const dirty = serialized !== savedText
  docRef.current = doc
  dirtyRef.current = dirty

  const generatorAssetKey = useMemo(() => {
    const scenes = {
      ...sceneFromWorkspace(workspace),
      [pathRef.current]: doc,
    }
    return generatorAssetPaths(
      reachableScenes(doc, scenes, pathRef.current),
    ).join('\n')
  }, [doc, pathVersion, workspace])

  useEffect(() => {
    let cancelled = false
    const paths = generatorAssetKey ? generatorAssetKey.split('\n') : []
    if (paths.length === 0) {
      setGeneratorAssets({})
      return () => {
        cancelled = true
      }
    }
    void loadGeneratorAssets(client, paths).then((assets) => {
      if (!cancelled) setGeneratorAssets(assets)
    })
    return () => {
      cancelled = true
    }
  }, [client, generatorAssetKey, workspace])

  const context = useMemo(
    () => sceneValidationContext(workspace, doc, pathRef.current, generatorAssets),
    [doc, pathVersion, workspace, generatorAssets],
  )
  const validation = useMemo(
    () => validateScene(doc, context, pathRef.current),
    [context, doc, pathVersion],
  )
  const generatorInstances = useMemo(
    () => resolveSceneGeneratorInstances(doc, context),
    [context, doc],
  )
  const editableGeneratorInstances = useMemo(
    () => generatorInstances.filter((instance) => !instance.nested),
    [generatorInstances],
  )
  const generatorCache = useMemo(() => new ExoGeneratorCache(client), [client])
  const generatorRuntime = useGeneratorRuntime({
    instances: generatorInstances,
    hostUrl: generatorHostUrl,
    factory: generatorFactory,
    ...(generatorCache.available ? { cache: generatorCache } : {}),
  })
  const selectedEntity = selection ? entityById(doc, selection) : undefined
  const generatorStatusList = editableGeneratorInstances
    .map((instance) => generatorRuntime.statuses[instance.key])
    .filter((status): status is GeneratorRunStatus => status !== undefined)
  const generatorErrorCount = generatorStatusList.filter((status) => status.state === 'error').length
  const generatorBusyCount = generatorStatusList.filter(
    (status) => status.state === 'queued' || status.state === 'running',
  ).length
  const generatorPillClass =
    generatorErrorCount > 0 ? 'error' : generatorBusyCount > 0 ? 'warning' : 'success'
  const viewportGeneratorBusyCount = generatorInstances.reduce((count, instance) => {
    const state = generatorRuntime.statuses[instance.key]?.state
    return state === 'queued' || state === 'running' ? count + 1 : count
  }, 0)
  const assetLoadingCount = Object.keys(assetLoads).length
  const assetLoadingLabel =
    assetLoadingCount === 1
      ? 'Loading 1 asset…'
      : `Loading ${assetLoadingCount} assets…`
  const generatorLoadingLabel =
    viewportGeneratorBusyCount === 1
      ? 'Running 1 generator…'
      : `Running ${viewportGeneratorBusyCount} generators…`
  const viewportLoading =
    assetLoadingCount > 0 || viewportGeneratorBusyCount > 0
  const workspaceIssues = workspace.issues
  const errorCount =
    validation.errors + workspaceIssues.filter((issue) => issue.severity === 'error').length
  const warningCount =
    validation.warnings + workspaceIssues.filter((issue) => issue.severity === 'warning').length

  const showError = (error: unknown) => {
    setToast({ kind: 'error', message: errorMessage(error) })
  }
  const showNotice = (message: string) => {
    setToast({ kind: 'notice', message })
  }

  const refreshWorkspace = async () => {
    if (refreshingRef.current) return
    refreshingRef.current = true
    try {
      setWorkspace(await loadWorkspace(client))
      showNotice('Refreshed workspace resources')
    } catch (error) {
      showError(error)
    } finally {
      refreshingRef.current = false
    }
  }

  const commit = (next: SceneDocument) => {
    history.replace(next)
  }

  const setGeneratorValues = (
    instance: ResolvedGeneratorNode,
    values: Record<string, GeneratorScalar>,
  ) => {
    if (!canWrite) return
    const next = cloneJson(docRef.current)
    const entity = next.entities.find((item) => item.id === instance.entityId)
    if (!entity) return
    const existing = entity.generators?.[instance.field]
    const nodes: SceneGeneratorNode[] = existing?.nodes ? [...existing.nodes] : []
    const index = nodes.findIndex((node) => generatorEntryMatches(node, instance.node))
    const entry: SceneGeneratorNode = {
      node: instance.node.index,
      ...(instance.node.name ? { name: instance.node.name } : {}),
      values,
    }
    if (index >= 0) nodes[index] = { ...nodes[index], ...entry }
    else nodes.push(entry)
    entity.generators = {
      ...(entity.generators ?? {}),
      [instance.field]: { ...(existing ?? {}), nodes },
    }
    commit(next)
  }

  const resetGeneratorValues = (instance: ResolvedGeneratorNode) => {
    if (!canWrite) return
    const next = cloneJson(docRef.current)
    const entity = next.entities.find((item) => item.id === instance.entityId)
    const existing = entity?.generators?.[instance.field]
    if (!entity || !existing) return
    const nodes = existing.nodes.filter((node) => !generatorEntryMatches(node, instance.node))
    if (nodes.length === existing.nodes.length) return
    const generators = { ...(entity.generators ?? {}) }
    if (nodes.length > 0) generators[instance.field] = { ...existing, nodes }
    else delete generators[instance.field]
    if (Object.keys(generators).length > 0) entity.generators = generators
    else delete entity.generators
    commit(next)
  }

  const exportGenerator = async (instance: ResolvedGeneratorNode) => {
    const key = generatorPreviewGroupKey(
      instance.scenePath,
      instance.entityId,
      instance.nested,
    )
    const preview = generatorRuntime.previews[key]?.find(
      (item) => item.field === instance.field && item.node === instance.node.index,
    )
    if (!preview) {
      showNotice('Generate this node before exporting it.')
      return
    }
    const name = (instance.node.name ?? `node${instance.node.index}`)
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
    setExportingKey(instance.key)
    try {
      const result = await client.requestNewFile({
        bytes: preview.glb,
        suggestedName: `${instance.entityId}-${name || `node${instance.node.index}`}.glb`,
        directory: '/assets',
      })
      if (result) showNotice(`Exported ${result.path}`)
    } catch (error) {
      showError(error)
    } finally {
      setExportingKey(null)
    }
  }

  useEffect(() => {
    if (!selection) return
    if (!entityById(doc, selection)) setSelection(null)
  }, [doc, selection])

  useEffect(() => {
    // Runtime previews are transient; an authoring edit invalidates them.
    setRuntimeTransforms({})
  }, [doc])

  useEffect(() => {
    client.setDirty(dirty)
  }, [client, dirty])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 5000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const reloadFromDisk = async (force: boolean) => {
    if (!force && dirtyRef.current) {
      setExternal({ kind: 'changed', path: pathRef.current })
      return
    }
    try {
      const content = await client.readFile(pathRef.current, 'utf8')
      const next = parseSceneText(content.text)
      history.reset(next, next.root)
      setSavedText(sceneToText(next))
      setBindings([])
      setRuntimeLog([])
      setRuntimeTransforms({})
      setExternal(null)
      showNotice('Reloaded from disk')
    } catch (error) {
      showError(error)
    }
  }

  useEffect(() => {
    const offSave = client.onSaveRequest(() => {
      const text = sceneToText(docRef.current)
      pendingSaveRef.current = text
      return { text }
    })
    const offResult = client.onSaveResult((result) => {
      if (result.ok) {
        setSavedText(pendingSaveRef.current ?? sceneToText(docRef.current))
        pendingSaveRef.current = null
        setToast({ kind: 'notice', message: 'Saved' })
      } else {
        setToast({
          kind: 'error',
          message: `${result.code}: ${result.message ?? 'The shell could not save the scene.'}`,
        })
      }
    })
    const offChanged = client.onFileChanged((change) => {
      if (change.kind === 'renamed') {
        pathRef.current = normalizeScenePath(change.path)
        setPathVersion((value) => value + 1)
      }
      if (change.kind === 'deleted') {
        setExternal(change)
        return
      }
      if (dirtyRef.current) {
        setExternal(change)
        return
      }
      void reloadFromDisk(false)
    })
    const offError = client.onError((error) => {
      setToast({ kind: 'error', message: `${error.code}: ${error.message ?? 'Shell error'}` })
    })
    const offDispose = client.onDispose(() => {
      // The SDK acknowledges dispose; the frame is closing.
    })
    return () => {
      offSave()
      offResult()
      offChanged()
      offError()
      offDispose()
    }
    // The client is stable for the frame lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client])

  const panelBridge = useScenePanelBridge({
    client,
    doc,
    selection,
    canWrite,
    levelMode,
    scenePath: pathRef.current,
    context,
    validationIssues: validation.issues,
    commit,
    setSelection,
    onUndo: history.undo,
    onRedo: history.redo,
    onSave: () => client.requestSave(),
    onSetMode: setMode,
    onRefreshWorkspace: refreshWorkspace,
    onError: (message) => setToast({ kind: 'error', message }),
  })

  const applyEditorCommand = (command: SceneCommand) => {
    try {
      const result = applySceneCommand(doc, command, context)
      if (result.doc !== doc) commit(result.doc)
      if (result.selection !== undefined) setSelection(result.selection)
    } catch (error) {
      showError(error)
    }
  }

  const emitRuntimeEvent = (event: BindableEvent, payload: Record<string, unknown>) => {
    const issues = validatePayload(
      event.event,
      payload,
      context,
      event.originDefinitionId,
    )
    if (issues.length > 0) {
      showError(issues.join(' '))
      return
    }
    const result = applyRuntimeEvent(
      event,
      bindings,
      payload,
      doc,
      context,
      runtimeTransforms,
      runtimeSequence.current++,
    )
    setRuntimeTransforms(result.transforms)
    setRuntimeLog((entries) => [result.entry, ...entries].slice(0, 100))
  }

  const addRuntimeBinding = (eventKey: string, action: RuntimeAction) => {
    setBindings((current) => [
      ...current,
      { id: `binding-${bindingSequence.current++}`, eventKey, action },
    ])
  }

  const resetRuntime = () => {
    setRuntimeTransforms({})
    setRuntimeLog([])
  }

  const duplicateSelected = () => {
    if (!selectedEntity) return
    applyEditorCommand({ type: 'duplicate-entity', entityId: selectedEntity.id })
  }

  const deleteSelected = () => {
    if (!selectedEntity) return
    if (selectedEntity.id === doc.root) {
      setToast({ kind: 'error', message: 'The scene root cannot be deleted.' })
      return
    }
    applyEditorCommand({ type: 'delete-entity', entityId: selectedEntity.id })
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const editing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        client.requestSave()
        return
      }
      if (
        !editing &&
        canWrite &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'z'
      ) {
        event.preventDefault()
        if (event.shiftKey) history.redo()
        else history.undo()
        return
      }
      if (
        !editing &&
        canWrite &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'y'
      ) {
        event.preventDefault()
        history.redo()
        return
      }
      if (editing || !canWrite) return
      if (event.metaKey || event.ctrlKey) {
        if (event.key.toLowerCase() === 'd') {
          event.preventDefault()
          duplicateSelected()
        }
        return
      }
      if (event.key.toLowerCase() === 'w') setMode('translate')
      if (event.key.toLowerCase() === 'e') setMode('rotate')
      if (event.key.toLowerCase() === 'r') setMode('scale')
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selectedEntity && selectedEntity.id !== doc.root) {
          event.preventDefault()
          deleteSelected()
        }
      }
      if (event.key === 'Escape') {
        setSelection(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // The handlers intentionally track the current document and selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canWrite, selectedEntity, doc, client, history.canUndo, history.canRedo])

  const ViewportComponent = Viewport
  const fileName = sceneFileName(pathRef.current)
  const levelBadge = levelMode ? 'Level' : 'Scene'
  const allEntities = doc.entities

  return (
    <div className="scene-shell">
      <header className="scene-toolbar">
        <div className="scene-identity">
          <div className="scene-mark" aria-hidden="true">T</div>
          <div className="scene-identity-copy">
            <strong>{fileName}</strong>
            <span>
              {doc.id}
              <em className={`scene-kind-badge ${levelMode ? 'level' : ''}`}>{levelBadge}</em>
            </span>
          </div>
        </div>
        <div className="scene-toolbar-group">
          <button
            type="button"
            className={`button tiny ${mode === 'translate' ? 'active' : 'ghost'}`}
            title="Move (W)"
            onClick={() => setMode('translate')}
          >
            Move
          </button>
          <button
            type="button"
            className={`button tiny ${mode === 'rotate' ? 'active' : 'ghost'}`}
            title="Rotate (E)"
            onClick={() => setMode('rotate')}
          >
            Rotate
          </button>
          <button
            type="button"
            className={`button tiny ${mode === 'scale' ? 'active' : 'ghost'}`}
            title="Scale (R)"
            onClick={() => setMode('scale')}
          >
            Scale
          </button>
          <button
            type="button"
            className={`button tiny ${snap ? 'active' : 'ghost'}`}
            title="Snap transforms"
            onClick={() => setSnap((value) => !value)}
          >
            Snap
          </button>
        </div>
        <div className="scene-toolbar-group">
          <button
            type="button"
            className="button tiny ghost"
            disabled={!history.canUndo}
            onClick={history.undo}
            title="Undo (Ctrl/Cmd+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className="button tiny ghost"
            disabled={!history.canRedo}
            onClick={history.redo}
            title="Redo"
          >
            Redo
          </button>
          <button
            type="button"
            className="button tiny ghost"
            disabled={!canWrite || !selectedEntity || selectedEntity.id === doc.root}
            onClick={duplicateSelected}
            title="Duplicate (Ctrl/Cmd+D)"
          >
            Duplicate
          </button>
          <button
            type="button"
            className="button tiny danger"
            disabled={!canWrite || !selectedEntity || selectedEntity.id === doc.root}
            onClick={deleteSelected}
            title="Delete"
          >
            Delete
          </button>
        </div>
        <div className="scene-toolbar-group">
          <button
            type="button"
            className={`button tiny ${generatorOpen ? 'active' : 'ghost'}`}
            aria-expanded={generatorOpen}
            onClick={() => setGeneratorOpen((value) => !value)}
            title="Open generator parameters"
          >
            Generators
            {editableGeneratorInstances.length > 0 && (
              <span className={`scene-pill ${generatorPillClass}`}>
                {editableGeneratorInstances.length}
              </span>
            )}
          </button>
          <button
            type="button"
            className={`button tiny ${runtimeOpen ? 'active' : 'ghost'}`}
            aria-expanded={runtimeOpen}
            onClick={() => setRuntimeOpen((value) => !value)}
            title="Open the event runtime harness"
          >
            Runtime
            {bindings.length > 0 && <span className="scene-pill">{bindings.length}</span>}
          </button>
          <button
            type="button"
            className="button tiny ghost"
            onClick={panelBridge.revealHierarchy}
            title="Show the hierarchy and assets panel"
          >
            Hierarchy
          </button>
          <button
            type="button"
            className="button tiny ghost"
            onClick={panelBridge.revealInspector}
            title="Show the inspector panel"
          >
            Inspector
          </button>
          <button
            type="button"
            className="button tiny ghost"
            onClick={() => panelBridge.revealInspection('validation')}
            title="Show the inspection panel"
          >
            Inspection
            <span className={`scene-pill ${errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : ''}`}>
              {errorCount > 0 ? errorCount : warningCount}
            </span>
          </button>
        </div>
      </header>

      {external && (
        <div className="scene-banner warning" role="status">
          <span>
            {external.kind === 'deleted'
              ? 'The scene file was deleted outside this editor.'
              : 'The scene changed outside this editor.'}
            {dirty ? ' Your unsaved changes are kept.' : ''}
          </span>
          <button type="button" className="link-button" onClick={() => void reloadFromDisk(true)}>
            Reload from disk
          </button>
          <button type="button" className="link-button" onClick={() => setExternal(null)}>
            Dismiss
          </button>
        </div>
      )}
      {toast && (
        <div className={`scene-banner ${toast.kind === 'error' ? 'danger' : 'success'}`} role="status">
          <span>{toast.message}</span>
          <button type="button" className="link-button" onClick={() => setToast(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="scene-body">
        <main className="scene-viewport-wrap">
          {ViewportComponent ? (
            <ViewportComponent
              client={client}
              scene={doc}
              context={context}
              selection={selection}
              onSelect={setSelection}
              onTransform={(id, transform) => commit(setEntityTransform(doc, id, transform))}
              mode={mode}
              snap={snap}
              runtimeTransforms={runtimeTransforms}
              generatorPreviews={generatorRuntime.previews}
              onAssetActivity={handleAssetActivity}
            />
          ) : (
            <div className="scene-viewport-placeholder">
              <p>3D viewport unavailable.</p>
            </div>
          )}
          {viewportLoading && (
            <section
              className="scene-loading-indicator"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <span className="scene-spinner" aria-hidden="true" />
              <span className="scene-loading-copy">
                <strong>
                  {assetLoadingCount > 0 ? assetLoadingLabel : generatorLoadingLabel}
                </strong>
                {assetLoadingCount > 0 && viewportGeneratorBusyCount > 0 && (
                  <span>{generatorLoadingLabel}</span>
                )}
              </span>
            </section>
          )}
          <div className="scene-viewport-hint">
            <span>W move · E rotate · R scale · Esc deselect</span>
            <span>{allEntities.length} entities</span>
          </div>
        </main>
        {runtimeOpen && (
          <RuntimeHarness
            doc={doc}
            context={context}
            levelMode={levelMode}
            bindings={bindings}
            log={runtimeLog}
            onAddBinding={addRuntimeBinding}
            onRemoveBinding={(id) => {
              setBindings((current) => current.filter((binding) => binding.id !== id))
            }}
            onEmit={emitRuntimeEvent}
            onClearLog={() => setRuntimeLog([])}
            onReset={resetRuntime}
            onClose={() => setRuntimeOpen(false)}
          />
        )}
        {generatorOpen && (
          <GeneratorDrawer
            instances={editableGeneratorInstances}
            selection={selection}
            statuses={generatorRuntime.statuses}
            onSetValues={setGeneratorValues}
            onResetValues={resetGeneratorValues}
            onRetry={generatorRuntime.retry}
            onExport={(instance) => void exportGenerator(instance)}
            exportingKey={exportingKey}
            onClose={() => setGeneratorOpen(false)}
          />
        )}
      </div>
    </div>
  )
}
