// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import type { EditorClient } from '@exo/plugin-sdk'
import type { ValuePair } from '@tenon/protocol'
import { hashText } from '../core/project'
import { makeGeneratorGlb, sampleGeneratorPayload } from '../core/generator.fixtures'
import type { SchemaBundle } from '../core/schema'
import type { SceneDocument } from '../core/scene'
import type { LoadedWorkspace } from '../core/workspace'
import { SceneEditor } from './SceneEditor'
import type { SceneCommand } from './scene-commands'
import type { HostClientFactory } from './generator-runtime'
import type { SceneViewportProps } from './Viewport'

function gameSchema(): SchemaBundle {
  return {
    id: 'com.example.game',
    version: '1.0.0',
    namespace: 'game',
    definitions: {
      'game:train': { fields: { speed: { type: 'float', default: 0 } } },
      'game:engine': { fields: { power: { type: 'float', default: 1 } } },
      'game:button': {
        fields: { label: { type: 'string', default: 'Press' } },
        events: {
          pressed: {},
          held: { payload: { seconds: { type: 'float', default: 0.5 } } },
        },
      },
    },
  }
}

function trainScene(): SceneDocument {
  return {
    id: 'scene_train',
    requires: ['basic3d@1.0.0', 'game@1.0.0'],
    root: 'root',
    entities: [
      { id: 'root', type: 'game:train', transform: { position: [0, 1, 0] } },
      { id: 'engine', type: 'game:engine', parent: 'root' },
      { id: 'button_anchor', type: 'basic3d:node', parent: 'root' },
      { id: 'start_button', type: 'game:button', parent: 'root' },
    ],
    promotes: {
      power: { entity: 'engine', field: 'power' },
      onButtonPressed: { entity: 'start_button', event: 'pressed' },
      onButtonHeld: { entity: 'start_button', event: 'held' },
    },
    slots: { button_0: { entity: 'button_anchor' } },
  }
}

function levelScene(): SceneDocument {
  return {
    id: 'scene_level',
    requires: ['basic3d@1.0.0', 'game@1.0.0'],
    root: 'root',
    entities: [
      { id: 'root', type: 'basic3d:node' },
      {
        id: 'train_1',
        scene: '/scenes/train.scene.json',
        parent: 'root',
        transform: { position: [3, 0, 0] },
        props: { power: 2 },
      },
      { id: 'button_1', type: 'game:button', parent: 'train_1', slot: 'button_0' },
      {
        id: 'door_1',
        type: 'basic3d:node',
        parent: 'root',
        transform: { position: [-0.6, 0, -2] },
      },
      {
        id: 'door_panel',
        type: 'basic3d:mesh',
        parent: 'door_1',
        transform: { position: [0.6, 0.75, 0], scale: [1.2, 1.5, 0.12] },
        props: { mesh: '/assets/cube.glb' },
      },
    ],
  }
}

function workspace(train = trainScene()): LoadedWorkspace {
  const schema = gameSchema()
  const schemaText = JSON.stringify(schema)
  const sceneText = JSON.stringify(train)
  return {
    manifest: { imports: { game: 'schemas/game.schema.json' } },
    manifestText: '{}',
    manifestError: null,
    schemaPackages: [
      {
        path: '/schemas/game.schema.json',
        source: 'local',
        text: schemaText,
        hash: hashText(schemaText),
        bundle: schema,
      },
    ],
    scenePackages: [
      {
        path: '/scenes/train.scene.json',
        text: sceneText,
        hash: hashText(sceneText),
        scene: train,
      },
    ],
    assets: ['/assets/cube.glb'],
    assetsKnown: true,
    issues: [],
  }
}

function sceneWithRing(): SceneDocument {
  const doc = levelScene()
  doc.entities.push({
    id: 'ring',
    type: 'basic3d:mesh',
    parent: 'root',
    props: { mesh: '/assets/ring.glb' },
    generators: {
      mesh: {
        nodes: [
          {
            node: 0,
            name: 'ring',
            values: sampleGeneratorPayload().parameters.values,
          },
        ],
      },
    },
  })
  return doc
}

function workspaceWithRing(train = trainScene()): LoadedWorkspace {
  const ws = workspace(train)
  ws.assets = ['/assets/cube.glb', '/assets/ring.glb']
  return ws
}

function mockClient() {
  const saveHandlers: Array<() => { text: string }> = []
  const dirty: boolean[] = []
  const undoListeners = new Set<() => void>()
  const redoListeners = new Set<() => void>()
  const localHandlers = new Set<
    (event: { topic: string; seq: number; from: string; payload: unknown }) => void
  >()
  const requestPanel = vi.fn(async (panel: string) => ({ panel, open: true }))
  const requestSave = vi.fn()
  const requestNewFile = vi.fn(async () => ({ path: '/assets/exported-box.glb', version: 'v1' }))
  const client = {
    file: { path: '/levels/level01.scene.json' },
    instanceId: 'editor-1',
    capabilities: { write: true, directoryListing: true, requestPanel: true },
    initialization: { permissions: ['workspace:write', 'events:subscribe'] },
    setDirty: (value: boolean) => dirty.push(value),
    onSaveRequest: (handler: () => { text: string }) => {
      saveHandlers.push(handler)
      return () => undefined
    },
    onSaveResult: () => () => undefined,
    onUndoRequest: (listener: () => void) => {
      undoListeners.add(listener)
      return () => {
        undoListeners.delete(listener)
      }
    },
    onRedoRequest: (listener: () => void) => {
      redoListeners.add(listener)
      return () => {
        redoListeners.delete(listener)
      }
    },
    onFileChanged: () => () => undefined,
    onDispose: () => () => undefined,
    onError: () => () => undefined,
    requestSave,
    requestPanel,
    requestNewFile,
    openFile: vi.fn(async () => ({ ok: true })),
    publishLocal: vi.fn(async (topic: string) => ({ topic, seq: 1 })),
    subscribeLocal: vi.fn(async (topic: string) => ({ topic, seq: 1 })),
    subscribe: vi.fn(async (topic: string) => ({ topic, seq: 1 })),
    unsubscribe: vi.fn(),
    onLocalEvent: (_topic: string, handler: (event: {
      topic: string
      seq: number
      from: string
      payload: unknown
    }) => void) => {
      localHandlers.add(handler)
      return () => {
        localHandlers.delete(handler)
      }
    },
    onEvent: () => () => undefined,
    readFile: async (path: string, encoding?: 'utf8' | 'binary') => {
      if (encoding === 'binary') {
        if (path === '/assets/ring.glb') {
          return {
            path,
            version: 'v1',
            bytes: makeGeneratorGlb([{ payload: sampleGeneratorPayload(), name: 'ring' }]),
          }
        }
        throw new Error(`missing binary asset ${path}`)
      }
      return {
        path: '/levels/level01.scene.json',
        version: 'v1',
        text: JSON.stringify(levelScene()),
      }
    },
    listDirectory: async (path: string) => {
      if (path === '/assets') {
        return {
          entries: [
            { path: '/assets/cube.glb', kind: 'file' },
            { path: '/assets/ring.glb', kind: 'file' },
          ],
        }
      }
      if (path === '/scenes') {
        return { entries: [{ path: '/scenes/train.scene.json', kind: 'file' }] }
      }
      return { entries: [] }
    },
  } as unknown as EditorClient
  return {
    client,
    saveHandlers,
    dirty,
    requestPanel,
    requestSave,
    requestNewFile,
    emitUndo: () => {
      for (const listener of [...undoListeners]) listener()
    },
    emitRedo: () => {
      for (const listener of [...redoListeners]) listener()
    },
    emitCommand: (command: SceneCommand) => {
      for (const listener of [...localHandlers]) {
        listener({
          topic: 'local/tenon.scene',
          seq: 1,
          from: 'panel',
          payload: { kind: 'command', target: 'editor-1', requestId: 'command-1', command },
        })
      }
    },
  }
}

function StubViewport(_props: SceneViewportProps) {
  return <div data-testid="viewport" />
}

function SelectionViewport(props: SceneViewportProps) {
  return (
    <div data-testid="viewport">
      <span data-testid="selection">{props.selection ?? 'none'}</span>
      <button type="button" onClick={() => props.onSelect('button_1')}>
        Select button
      </button>
      <button
        type="button"
        onClick={() =>
          props.onTransform('button_1', {
            position: [2, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          })
        }
      >
        Move button
      </button>
    </div>
  )
}

function RuntimeViewport(props: SceneViewportProps) {
  return (
    <div data-testid="viewport">
      <pre data-testid="runtime-transforms">
        {JSON.stringify(props.runtimeTransforms ?? {})}
      </pre>
    </div>
  )
}

function GeneratorViewport(props: SceneViewportProps) {
  return (
    <div data-testid="viewport">
      <button type="button" onClick={() => props.onSelect('ring')}>
        Select ring
      </button>
      <span data-testid="preview-keys">
        {Object.keys(props.generatorPreviews ?? {}).join(',')}
      </span>
    </div>
  )
}

function LoadingViewport(props: SceneViewportProps) {
  return (
    <div data-testid="viewport">
      <button
        type="button"
        onClick={() => props.onAssetActivity?.('/assets/cube.glb', true)}
      >
        Start asset
      </button>
      <button
        type="button"
        onClick={() => props.onAssetActivity?.('/assets/cube.glb', false)}
      >
        Finish asset
      </button>
      <button
        type="button"
        onClick={() => props.onAssetActivity?.('/assets/train.glb', true)}
      >
        Start other asset
      </button>
      <button
        type="button"
        onClick={() => props.onAssetActivity?.('/assets/train.glb', false)}
      >
        Finish other asset
      </button>
    </div>
  )
}

function fakeGeneratorFactory(): {
  factory: HostClientFactory
  client: { createSession: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }
  runs: ValuePair[][]
} {
  const runs: ValuePair[][] = []
  const client = {
    createSession: vi.fn(async () => ({
      run: vi.fn(async (values: ValuePair[]) => {
        runs.push(values)
        return { glb: makeGeneratorGlb([]), warnings: [] }
      }),
      dispose: vi.fn(async () => undefined),
    })),
    dispose: vi.fn(async () => undefined),
  }
  return { factory: { create: () => client }, client, runs }
}

function pendingGeneratorFactory(): {
  factory: HostClientFactory
  release: () => void
} {
  let release!: () => void
  const result = new Promise<{ glb: ArrayBuffer; warnings: string[] }>((resolve) => {
    release = () => resolve({ glb: makeGeneratorGlb([]), warnings: [] })
  })
  const client = {
    createSession: vi.fn(async () => ({
      run: vi.fn(() => result),
      dispose: vi.fn(async () => undefined),
    })),
    dispose: vi.fn(async () => undefined),
  }
  return { factory: { create: () => client }, release }
}

function renderEditor(
  doc = levelScene(),
  ws = workspace(),
  canWrite = true,
  Viewport: ComponentType<SceneViewportProps> = StubViewport,
  generatorFactory?: HostClientFactory,
) {
  const {
    client,
    saveHandlers,
    dirty,
    requestPanel,
    requestSave,
    requestNewFile,
    emitUndo,
    emitRedo,
    emitCommand,
  } = mockClient()
  const result = render(
    <SceneEditor
      client={client}
      initialDoc={doc}
      scenePath="/levels/level01.scene.json"
      levelMode
      canWrite={canWrite}
      workspace={ws}
      generatorFactory={generatorFactory}
      Viewport={Viewport}
    />,
  )
  return {
    ...result,
    client,
    saveHandlers,
    dirty,
    requestPanel,
    requestSave,
    requestNewFile,
    emitUndo,
    emitRedo,
    emitCommand,
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SceneEditor', () => {
  it('renders the viewport, toolbar, and level badge without the in-frame library', () => {
    renderEditor()
    expect(screen.getByText('level01.scene.json')).toBeTruthy()
    expect(screen.getByText('Level')).toBeTruthy()
    expect(screen.getByTestId('viewport')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Move' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hierarchy' })).toBeTruthy()
    expect(screen.queryByRole('tree')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Entities' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Assets' })).toBeNull()
  })

  it('shows viewport asset loading counts and clears them without dirtying the scene', async () => {
    const { saveHandlers, dirty } = renderEditor(
      levelScene(),
      workspace(),
      true,
      LoadingViewport,
    )
    await waitFor(() => expect(dirty.at(-1)).toBe(false))
    const before = saveHandlers[0]?.().text

    fireEvent.click(screen.getByRole('button', { name: 'Start asset' }))
    expect(screen.getByText('Loading 1 asset…')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start other asset' }))
    expect(screen.getByText('Loading 2 assets…')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Finish asset' }))
    expect(screen.getByText('Loading 1 asset…')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Finish other asset' }))
    expect(screen.queryByText(/Loading \d+ assets?…/)).toBeNull()

    expect(saveHandlers[0]?.().text).toBe(before)
    expect(dirty.at(-1)).toBe(false)
  })

  it('combines asset and generator activity and clears each as it settles', async () => {
    const { factory, release } = pendingGeneratorFactory()
    renderEditor(
      sceneWithRing(),
      workspaceWithRing(),
      true,
      LoadingViewport,
      factory,
    )

    await waitFor(() => expect(screen.getByText('Running 1 generator…')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Start asset' }))
    expect(screen.getByText('Loading 1 asset…')).toBeTruthy()
    expect(screen.getByText('Running 1 generator…')).toBeTruthy()

    await act(async () => {
      release()
    })
    await waitFor(() => expect(screen.queryByText('Running 1 generator…')).toBeNull())
    expect(screen.getByText('Loading 1 asset…')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Finish asset' }))
    expect(screen.queryByText('Loading 1 asset…')).toBeNull()
  })

  it('counts generator activity owned by an instanced scene', async () => {
    const train = trainScene()
    train.entities.push({
      id: 'ring',
      type: 'basic3d:mesh',
      parent: 'root',
      props: { mesh: '/assets/ring.glb' },
      generators: {
        mesh: {
          nodes: [
            {
              node: 0,
              name: 'ring',
              values: sampleGeneratorPayload().parameters.values,
            },
          ],
        },
      },
    })
    const { factory, release } = pendingGeneratorFactory()
    renderEditor(levelScene(), workspaceWithRing(train), true, StubViewport, factory)

    await waitFor(() => expect(screen.getByText('Running 1 generator…')).toBeTruthy())
    await act(async () => {
      release()
    })
    await waitFor(() => expect(screen.queryByText('Running 1 generator…')).toBeNull())
  })

  it('surfaces generator asset issues in the inspection count', async () => {
    const doc = levelScene()
    doc.entities.push({
      id: 'ring',
      type: 'basic3d:mesh',
      parent: 'root',
      props: { mesh: '/assets/ring.glb' },
      generators: {
        mesh: {
          nodes: [
            {
              node: 0,
              name: 'missing-node',
              values: sampleGeneratorPayload().parameters.values,
            },
          ],
        },
      },
    })
    const ws = workspace()
    ws.assets = ['/assets/cube.glb', '/assets/ring.glb']
    renderEditor(doc, ws)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Inspection/ }).textContent).toContain('1'),
    )
  })

  it('auto-runs a generator and commits parameter edits', async () => {
    const user = userEvent.setup()
    const doc = levelScene()
    doc.entities.push({
      id: 'ring',
      type: 'basic3d:mesh',
      parent: 'root',
      props: { mesh: '/assets/ring.glb' },
      generators: {
        mesh: {
          nodes: [
            {
              node: 0,
              name: 'ring',
              values: sampleGeneratorPayload().parameters.values,
            },
          ],
        },
      },
    })
    const ws = workspace()
    ws.assets = ['/assets/cube.glb', '/assets/ring.glb']
    const { factory } = fakeGeneratorFactory()
    const { saveHandlers, requestNewFile } = renderEditor(
      doc,
      ws,
      true,
      GeneratorViewport,
      factory,
    )
    await user.click(screen.getByRole('button', { name: 'Select ring' }))
    await waitFor(() =>
      expect(screen.getByTestId('preview-keys').textContent).toContain('ring'),
    )
    await user.click(screen.getByRole('button', { name: /Generators/ }))
    await waitFor(() => expect(screen.getByText('ready')).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Radius'), { target: { value: '8' } })
    const saved = saveHandlers[0]?.()
    expect(saved?.text).toContain('"radius": 8')
    await user.click(screen.getByRole('button', { name: 'Export GLB' }))
    expect(requestNewFile).toHaveBeenCalledWith(
      expect.objectContaining({ directory: '/assets', suggestedName: 'ring-ring.glb' }),
    )
  })

  it('auto-runs a generator owned by a referenced scene without editing the level', async () => {
    const train = trainScene()
    train.entities.push({
      id: 'ring',
      type: 'basic3d:mesh',
      parent: 'root',
      props: { mesh: '/assets/ring.glb' },
      generators: {
        mesh: {
          nodes: [
            {
              node: 0,
              name: 'ring',
              values: { ...sampleGeneratorPayload().parameters.values, radius: 8 },
            },
          ],
        },
      },
    })
    const ws = workspace(train)
    ws.assets = ['/assets/cube.glb', '/assets/ring.glb']
    const { factory, client, runs } = fakeGeneratorFactory()
    const { saveHandlers } = renderEditor(
      levelScene(),
      ws,
      true,
      GeneratorViewport,
      factory,
    )

    await waitFor(() =>
      expect(screen.getByTestId('preview-keys').textContent).toBe(
        '/scenes/train.scene.json#ring',
      ),
    )
    await waitFor(() => expect(client.createSession).toHaveBeenCalled())
    expect(runs[0]).toContainEqual(['radius', 8])
    expect(saveHandlers[0]?.().text).not.toContain('"generators"')
    expect(screen.getByRole('button', { name: /Generators/ }).textContent).toBe(
      'Generators',
    )
    fireEvent.click(screen.getByRole('button', { name: /Generators/ }))
    expect(screen.getByText('0 nodes on root')).toBeTruthy()
    expect(
      screen.getByText('This entity has no generator-enabled asset parameters.'),
    ).toBeTruthy()
  })

  it('resets generator values to the baked payload', async () => {
    const user = userEvent.setup()
    const doc = levelScene()
    doc.entities.push({
      id: 'ring',
      type: 'basic3d:mesh',
      parent: 'root',
      props: { mesh: '/assets/ring.glb' },
      generators: {
        mesh: {
          nodes: [
            {
              node: 0,
              name: 'ring',
              values: {
                ...sampleGeneratorPayload().parameters.values,
                radius: 8,
                tint: '#112233',
                style: 'b',
              },
            },
          ],
        },
      },
    })
    const ws = workspace()
    ws.assets = ['/assets/cube.glb', '/assets/ring.glb']
    const { factory } = fakeGeneratorFactory()
    const { saveHandlers } = renderEditor(doc, ws, true, GeneratorViewport, factory)
    await user.click(screen.getByRole('button', { name: 'Select ring' }))
    await user.click(screen.getByRole('button', { name: /Generators/ }))
    await waitFor(() => expect(screen.getByText('ready')).toBeTruthy())
    expect((screen.getByLabelText('Radius') as HTMLInputElement).value).toBe('8')
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect((screen.getByLabelText('Radius') as HTMLInputElement).value).toBe('6')
    expect((screen.getByLabelText('tint') as HTMLInputElement).value).toBe('#c8b89e')
    expect(saveHandlers[0]?.().text).not.toContain('"generators"')
  })

  it('reveals the hierarchy, inspector, and inspection panels', async () => {
    const user = userEvent.setup()
    const { requestPanel } = renderEditor()
    await waitFor(() =>
      expect(requestPanel).toHaveBeenCalledWith('tenon.scene.hierarchy', 'show'),
    )
    await user.click(screen.getByRole('button', { name: 'Hierarchy' }))
    expect(requestPanel).toHaveBeenCalledWith('tenon.scene.hierarchy', 'show')
    await user.click(screen.getByRole('button', { name: 'Inspector' }))
    expect(requestPanel).toHaveBeenCalledWith('tenon.scene.inspector', 'show')
    await user.click(screen.getByRole('button', { name: /Inspection/ }))
    expect(requestPanel).toHaveBeenCalledWith('tenon.scene.inspection', 'show')
  })

  it('answers a save request with the current scene document', () => {
    const { saveHandlers } = renderEditor()
    const saved = saveHandlers[0]().text
    expect(saved).toContain('scene_level')
    expect(saved).toContain('train_1')
  })

  it('keeps shell save and dirty behavior in the editor frame', async () => {
    const user = userEvent.setup()
    const { requestSave, dirty } = renderEditor()
    await waitFor(() => expect(dirty.at(-1)).toBe(false))
    await user.keyboard('{Control>}s{/Control}')
    expect(requestSave).toHaveBeenCalled()
  })

  it('restores selection when undoing a delete', async () => {
    const user = userEvent.setup()
    renderEditor(levelScene(), workspace(), true, SelectionViewport)

    await user.click(screen.getByRole('button', { name: 'Select button' }))
    expect(screen.getByTestId('selection').textContent).toBe('button_1')

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByTestId('selection').textContent).toBe('none')

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByTestId('selection').textContent).toBe('button_1')
  })

  it('undoes a viewport transform as one history step', async () => {
    const user = userEvent.setup()
    const { saveHandlers, dirty } = renderEditor(
      levelScene(),
      workspace(),
      true,
      SelectionViewport,
    )

    await user.click(screen.getByRole('button', { name: 'Select button' }))
    await user.click(screen.getByRole('button', { name: 'Move button' }))
    const moved = JSON.parse(saveHandlers[0]().text)
    expect(moved.entities.find((entity: { id: string }) => entity.id === 'button_1').transform)
      .toEqual({ position: [2, 0, 0] })

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    const undone = JSON.parse(saveHandlers[0]().text)
    expect(undone.entities.find((entity: { id: string }) => entity.id === 'button_1').transform)
      .toBeUndefined()
    expect(screen.getByTestId('selection').textContent).toBe('button_1')
    await waitFor(() => expect(dirty.at(-1)).toBe(false))
  })

  it('applies a hierarchy move as one undoable edit and selects the moved entity', async () => {
    const user = userEvent.setup()
    const { saveHandlers, dirty, emitCommand } = renderEditor(
      levelScene(),
      workspace(),
      true,
      SelectionViewport,
    )

    expect(screen.getByTestId('selection').textContent).toBe('root')
    act(() =>
      emitCommand({
        type: 'move-entity',
        entityId: 'door_1',
        parentId: 'root',
        beforeId: 'train_1',
      }),
    )
    const moved = JSON.parse(saveHandlers[0]().text)
    expect(moved.entities.map((entity: { id: string }) => entity.id)).toEqual([
      'root',
      'door_1',
      'door_panel',
      'train_1',
      'button_1',
    ])
    expect(screen.getByTestId('selection').textContent).toBe('door_1')
    await waitFor(() => expect(dirty.at(-1)).toBe(true))

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    const undone = JSON.parse(saveHandlers[0]().text)
    expect(undone.entities.map((entity: { id: string }) => entity.id)).toEqual([
      'root',
      'train_1',
      'button_1',
      'door_1',
      'door_panel',
    ])
    expect(screen.getByTestId('selection').textContent).toBe('root')
    await waitFor(() => expect(dirty.at(-1)).toBe(false))
  })

  it('applies shell undo and redo intents', async () => {
    const user = userEvent.setup()
    const { emitUndo, emitRedo } = renderEditor(levelScene(), workspace(), true, SelectionViewport)

    await user.click(screen.getByRole('button', { name: 'Select button' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByTestId('selection').textContent).toBe('none')

    act(() => emitUndo())
    expect(screen.getByTestId('selection').textContent).toBe('button_1')

    act(() => emitRedo())
    expect(screen.getByTestId('selection').textContent).toBe('none')
  })

  it('handles undo and redo keyboard shortcuts', async () => {
    const user = userEvent.setup()
    renderEditor(levelScene(), workspace(), true, SelectionViewport)

    await user.click(screen.getByRole('button', { name: 'Select button' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByTestId('selection').textContent).toBe('none')

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(screen.getByTestId('selection').textContent).toBe('button_1')

    fireEvent.keyDown(window, { key: 'y', ctrlKey: true })
    expect(screen.getByTestId('selection').textContent).toBe('none')
  })

  it('binds a promoted event and previews a transient rotation', async () => {
    const user = userEvent.setup()
    const { saveHandlers, dirty } = renderEditor(levelScene(), workspace(), true, RuntimeViewport)

    await user.click(screen.getByRole('button', { name: /Runtime/ }))
    await user.click(screen.getByRole('tab', { name: 'Bindings' }))
    await user.selectOptions(
      screen.getByLabelText('Binding event'),
      'train_1::onButtonPressed',
    )
    await user.selectOptions(screen.getByLabelText('Binding target'), 'door_1')
    await user.click(screen.getByRole('button', { name: 'Bind event' }))

    await user.click(screen.getByRole('tab', { name: 'Events' }))
    await user.click(screen.getByRole('button', { name: 'Emit train_1.onButtonPressed' }))

    expect(await screen.findByText(/Rotate door_1 Y 90°/)).toBeTruthy()
    const transforms = JSON.parse(screen.getByTestId('runtime-transforms').textContent!)
    const doorKey = Object.keys(transforms).find((key) => key.endsWith('#door_1'))!
    expect(transforms[doorKey].rotation).toEqual([0, 90, 0])

    const saved = JSON.parse(saveHandlers[0]().text)
    const door = saved.entities.find((entity: { id: string }) => entity.id === 'door_1')
    expect(door.transform.rotation).toBeUndefined()
    expect(dirty.at(-1)).toBe(false)
  })

  it('emits a typed payload event with edited values', async () => {
    const user = userEvent.setup()
    renderEditor(levelScene(), workspace(), true, RuntimeViewport)

    await user.click(screen.getByRole('button', { name: /Runtime/ }))
    await user.click(screen.getByRole('button', { name: 'Emit train_1.onButtonHeld' }))
    const seconds = screen.getByLabelText('Payload seconds')
    await user.clear(seconds)
    await user.type(seconds, '0.75')
    await user.click(screen.getByRole('button', { name: 'Fire event' }))

    expect(await screen.findByText(/onButtonHeld/)).toBeTruthy()
    expect(screen.getByText(/"seconds":0.75/)).toBeTruthy()
  })

  it('disables editing controls in a read-only workspace', () => {
    renderEditor(levelScene(), workspace(), false)
    expect((screen.getByRole('button', { name: 'Duplicate' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
