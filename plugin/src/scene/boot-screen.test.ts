// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderBootError, renderBootLoading } from './boot-screen'

describe('scene boot screen', () => {
  it('renders loading progress with a spinner and escaped content', () => {
    const root = document.createElement('div')
    renderBootLoading(root, {
      title: 'Opening <scene>',
      message: 'Reading "level.01"…',
      path: '/levels/<level>.scene.json',
      hint: 'This can take a moment & may retry.',
    })

    const status = root.querySelector('.scene-boot-loading')
    expect(status?.getAttribute('role')).toBe('status')
    expect(status?.getAttribute('aria-live')).toBe('polite')
    expect(root.querySelector('.scene-spinner')).toBeTruthy()
    expect(root.querySelector('h1')?.textContent).toBe('Opening <scene>')
    expect(root.querySelector('.scene-boot-loading-copy')?.textContent).toContain(
      'Reading "level.01"…',
    )
    expect(root.querySelector('.scene-boot-path')?.textContent).toBe(
      '/levels/<level>.scene.json',
    )
    expect(root.querySelector('.scene-boot-hint')?.textContent).toBe(
      'This can take a moment & may retry.',
    )
    expect(root.innerHTML).not.toContain('<scene>')
    expect(root.innerHTML).not.toContain('<level>')
  })

  it('renders boot errors as alerts without a spinner', () => {
    const root = document.createElement('div')
    renderBootError(root, {
      title: 'Could not open this scene',
      message: 'Unexpected token',
      path: '/scenes/broken.scene.json',
      hint: 'Fix the file in a text editor, then reopen it.',
    })

    const alert = root.querySelector('.scene-boot-error')
    expect(alert?.getAttribute('role')).toBe('alert')
    expect(alert?.getAttribute('aria-live')).toBe('assertive')
    expect(root.querySelector('.scene-spinner')).toBeNull()
    expect(root.querySelector('.scene-boot-message')?.textContent).toBe('Unexpected token')
    expect(root.querySelector('.scene-boot-path')?.textContent).toBe(
      '/scenes/broken.scene.json',
    )
  })
})
