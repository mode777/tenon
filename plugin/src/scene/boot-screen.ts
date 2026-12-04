function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export interface BootScreenOptions {
  title: string
  message: string
  path?: string
  hint?: string
}

function shell(options: BootScreenOptions, className: string, role: string, body: string): string {
  const live = role === 'status' ? 'polite' : 'assertive'
  return `
    <main class="${className}" role="${role}" aria-live="${live}">
      <div class="scene-boot-mark" aria-hidden="true">T</div>
      <p class="scene-boot-eyebrow">Tenon scene editor</p>
      <h1>${escapeHtml(options.title)}</h1>
      ${body}
      ${
        options.path
          ? `<code class="scene-boot-path">${escapeHtml(options.path)}</code>`
          : ''
      }
      ${
        options.hint
          ? `<p class="scene-boot-hint">${escapeHtml(options.hint)}</p>`
          : ''
      }
    </main>
  `
}

export function renderBootLoading(root: HTMLElement, options: BootScreenOptions): void {
  const body = `
    <p class="scene-boot-loading-copy">
      <span class="scene-spinner" aria-hidden="true"></span>
      <span>${escapeHtml(options.message)}</span>
    </p>
  `
  root.innerHTML = shell(options, 'scene-boot-loading', 'status', body)
}

export function renderBootError(root: HTMLElement, options: BootScreenOptions): void {
  const body = `<p class="scene-boot-message">${escapeHtml(options.message)}</p>`
  root.innerHTML = shell(options, 'scene-boot-error', 'alert', body)
}
