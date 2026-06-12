import type { ShellSightAPI } from '@shared/types'

declare global {
  interface Window {
    shellsight: ShellSightAPI
  }
}

export const api: ShellSightAPI = window.shellsight
