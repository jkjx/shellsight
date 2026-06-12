import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { migrateLocalStorageKeys } from './migrations'
// Bundle the selectable terminal fonts (latin, regular + bold) so they're
// always available regardless of what's installed on the user's machine. Vite
// emits the woff2 files as hashed assets referenced by the injected @font-face
// rules. Menlo (also offered) is a macOS system font and needs no bundling.
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-700.css'
import '@fontsource/fira-code/latin-400.css'
import '@fontsource/fira-code/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-700.css'
import '@fontsource/source-code-pro/latin-400.css'
import '@fontsource/source-code-pro/latin-700.css'
import './styles.css'

// Rename any leftover shellmux-prefixed localStorage keys before the app reads them.
migrateLocalStorageKeys()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
