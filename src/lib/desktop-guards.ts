const nonTextInputTypes = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

export function isEditableTarget(target: EventTarget | null): boolean {
  const element = target instanceof Element
    ? target
    : target instanceof Node ? target.parentElement : null
  const editable = element?.closest('input, textarea, [contenteditable]')

  if (editable instanceof HTMLTextAreaElement) {
    return !editable.disabled
  }

  if (editable instanceof HTMLInputElement) {
    return !editable.disabled && !nonTextInputTypes.has(editable.type.toLowerCase())
  }

  return editable instanceof HTMLElement && editable.isContentEditable
}

export function shouldBlockBrowserShortcut(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229) return false
  if (event.key === 'F5') return true

  const key = event.key.toLowerCase()
  return (event.ctrlKey || event.metaKey) && !event.altKey && (key === 'r' || key === 'p')
}

export function installDesktopEventGuards(targetWindow: Window = window): () => void {
  const options = { capture: true }

  function onContextMenu(event: MouseEvent) {
    if (!isEditableTarget(event.target)) event.preventDefault()
  }

  function onKeyDown(event: KeyboardEvent) {
    if (shouldBlockBrowserShortcut(event)) event.preventDefault()
  }

  targetWindow.addEventListener('contextmenu', onContextMenu, options)
  targetWindow.addEventListener('keydown', onKeyDown, options)

  return () => {
    targetWindow.removeEventListener('contextmenu', onContextMenu, options)
    targetWindow.removeEventListener('keydown', onKeyDown, options)
  }
}
