import React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { isTauriRuntime } from './lib/backend'
import { installDesktopEventGuards } from './lib/desktop-guards'
import './index.css'

if (isTauriRuntime()) {
  installDesktopEventGuards()
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
