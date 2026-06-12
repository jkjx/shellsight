/// <reference types="vite/client" />

import type { ShellSightAPI } from '@shared/types'

declare global {
  interface Window {
    shellsight: ShellSightAPI
  }
  /** App version injected at build time (vite define — see electron.vite.config.ts). */
  const __APP_VERSION__: string
}

// Static asset imports (handled by Vite — returns the resolved URL string).
declare module '*.png' {
  const src: string
  export default src
}

export {}
