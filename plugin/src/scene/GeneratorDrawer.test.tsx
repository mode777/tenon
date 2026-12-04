// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseGeneratorGlb } from '../core/generator'
import { makeGeneratorGlb, sampleGeneratorPayload } from '../core/generator.fixtures'
import type { ResolvedGeneratorNode } from './generator-instances'
import { GeneratorDrawer } from './GeneratorDrawer'

afterEach(cleanup)

function instance(): ResolvedGeneratorNode {
  const payload = sampleGeneratorPayload()
  const asset = parseGeneratorGlb(
    makeGeneratorGlb([{ payload, name: 'ring' }]),
    '/assets/ring.glb',
  )
  return {
    key: 'ring:mesh:0',
    entityId: 'ring',
    field: 'mesh',
    scenePath: '/scenes/generator.scene.json',
    assetPath: '/assets/ring.glb',
    asset,
    node: asset.nodes[0]!,
    values: { ...payload.parameters.values },
    issues: [],
    nested: false,
  }
}

describe('GeneratorDrawer', () => {
  it('shows descriptor controls and commits a full value map', async () => {
    const user = userEvent.setup()
    const onSetValues = vi.fn()
    render(
      <GeneratorDrawer
        instances={[instance()]}
        selection="ring"
        statuses={{ 'ring:mesh:0': { state: 'ready' } }}
        onSetValues={onSetValues}
        onResetValues={vi.fn()}
        onRetry={vi.fn()}
        onExport={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText('ring')).toBeTruthy()
    expect(screen.getByText(/Using the GLB defaults/)).toBeTruthy()
    const radius = screen.getByLabelText('Radius') as HTMLInputElement
    expect(radius.value).toBe('6')
    fireEvent.change(radius, { target: { value: '8' } })
    expect(onSetValues).toHaveBeenCalled()
    const last = onSetValues.mock.calls.at(-1)!
    expect(last[1].radius).toBe(8)
    expect(last[1].segments).toBe(96)
    expect(screen.getByLabelText('enabled')).toBeTruthy()
    expect(screen.getByLabelText('tint')).toBeTruthy()
    expect(screen.getByLabelText('style')).toBeTruthy()
  })

  it('applies a preset when an enum value matches a preset key', () => {
    const onSetValues = vi.fn()
    render(
      <GeneratorDrawer
        instances={[instance()]}
        selection="ring"
        statuses={{ 'ring:mesh:0': { state: 'ready' } }}
        onSetValues={onSetValues}
        onResetValues={vi.fn()}
        onRetry={vi.fn()}
        onExport={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    fireEvent.change(screen.getByLabelText('style'), { target: { value: 'b' } })
    expect(onSetValues).toHaveBeenCalledTimes(1)
    const values = onSetValues.mock.calls[0]![1]
    expect(values).toMatchObject({
      style: 'b',
      radius: 8,
      tint: '#112233',
      segments: 96,
      enabled: true,
      label: 'ring',
    })
  })

  it('does not reapply a preset after a manual colour edit', () => {
    const onSetValues = vi.fn()
    const initial = instance()
    const props = {
      selection: 'ring',
      statuses: { 'ring:mesh:0': { state: 'ready' as const } },
      onSetValues,
      onResetValues: vi.fn(),
      onRetry: vi.fn(),
      onExport: vi.fn(),
      onClose: vi.fn(),
    }
    const { rerender } = render(<GeneratorDrawer instances={[initial]} {...props} />)
    fireEvent.change(screen.getByLabelText('style'), { target: { value: 'b' } })
    const presetValues = onSetValues.mock.calls[0]![1]
    const withPreset = {
      ...initial,
      values: presetValues,
      entry: { node: 0, name: 'ring', values: presetValues },
    }
    rerender(<GeneratorDrawer instances={[withPreset]} {...props} />)
    fireEvent.change(screen.getByLabelText('tint'), { target: { value: '#abcdef' } })
    const values = onSetValues.mock.calls.at(-1)![1]
    expect(values).toMatchObject({
      style: 'b',
      radius: 8,
      tint: '#abcdef',
      segments: 96,
    })
  })

  it('resets an overridden node', async () => {
    const user = userEvent.setup()
    const onResetValues = vi.fn()
    const overridden = {
      ...instance(),
      entry: { node: 0, name: 'ring', values: { ...sampleGeneratorPayload().parameters.values } },
    }
    render(
      <GeneratorDrawer
        instances={[overridden]}
        selection="ring"
        statuses={{ 'ring:mesh:0': { state: 'ready' } }}
        onSetValues={vi.fn()}
        onResetValues={onResetValues}
        onRetry={vi.fn()}
        onExport={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(onResetValues).toHaveBeenCalledWith(overridden)
  })

  it('exports a generated node', async () => {
    const user = userEvent.setup()
    const onExport = vi.fn()
    render(
      <GeneratorDrawer
        instances={[instance()]}
        selection="ring"
        statuses={{ 'ring:mesh:0': { state: 'ready' } }}
        onSetValues={vi.fn()}
        onResetValues={vi.fn()}
        onRetry={vi.fn()}
        onExport={onExport}
        onClose={vi.fn()}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Export GLB' }))
    expect(onExport).toHaveBeenCalledWith(expect.objectContaining({ key: 'ring:mesh:0' }))
  })

  it('shows errors and retries', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(
      <GeneratorDrawer
        instances={[{ ...instance(), issues: [{ severity: 'error', code: 'x', message: 'Bad value.' }] }]}
        selection="ring"
        statuses={{ 'ring:mesh:0': { state: 'error', error: 'host unavailable' } }}
        onSetValues={vi.fn()}
        onResetValues={vi.fn()}
        onRetry={onRetry}
        onExport={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText('Bad value.')).toBeTruthy()
    expect(screen.getByText('host unavailable')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Re-bake' }))
    expect(onRetry).toHaveBeenCalledWith('ring:mesh:0')
  })

  it('shows an empty state without a selection', () => {
    render(
      <GeneratorDrawer
        instances={[]}
        selection={null}
        statuses={{}}
        onSetValues={vi.fn()}
        onResetValues={vi.fn()}
        onRetry={vi.fn()}
        onExport={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText(/Select an entity whose assetRef/)).toBeTruthy()
  })
})
