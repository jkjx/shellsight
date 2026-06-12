import { Menu, type MenuItemConstructorOptions } from 'electron'

interface MenuOptions {
  /** Include reload / devtools items (dev builds only). */
  devTools: boolean
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
}

/**
 * Install the application menu.
 *
 * Electron's default menu already wires Cmd/Ctrl +/- to its built-in zoom
 * roles, but those mutate the webContents zoom directly and aren't persisted.
 * We replace the View menu's zoom items with our own handlers so the shortcut,
 * the menu, the Appearance dropdown, and settings.json stay in lockstep. Every
 * other section keeps Electron's standard roles.
 */
export function installAppMenu(opts: MenuOptions): void {
  const isMac = process.platform === 'darwin'

  const viewSubmenu: MenuItemConstructorOptions[] = [
    ...(opts.devTools
      ? ([
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
        ] as MenuItemConstructorOptions[])
      : []),
    { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: opts.onZoomReset },
    { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: opts.onZoomIn },
    // The unshifted "=" key is the one most people actually press for zoom-in;
    // register it as a hidden alias so both work, matching browser behavior.
    {
      label: 'Zoom In',
      accelerator: 'CmdOrCtrl+=',
      click: opts.onZoomIn,
      visible: false,
    },
    { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: opts.onZoomOut },
    { type: 'separator' },
    { role: 'togglefullscreen' },
  ]

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? ([{ role: 'appMenu' }] as MenuItemConstructorOptions[]) : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: viewSubmenu },
    { role: 'windowMenu' },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
