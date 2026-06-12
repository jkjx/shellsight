import type { ITheme } from '@xterm/xterm'
import { TERMINAL_BACKGROUND, TERMINAL_FOREGROUND } from './terminal-colors'

export interface TerminalThemeDef {
  id: string
  label: string
  theme: ITheme
}

// The original built-in ShellSight palette. Its background/foreground are the
// shared constants so xterm and the OSC 10/11 color-query responses agree.
const SHELLSIGHT: ITheme = {
  background: TERMINAL_BACKGROUND,
  foreground: TERMINAL_FOREGROUND,
  cursor: '#ff8989',
  cursorAccent: '#171717',
  selectionBackground: '#3a3a3a',
  black: '#2a2a2a',
  red: '#e26d6d',
  green: '#a3c987',
  yellow: '#f6c177',
  blue: '#7aa6da',
  magenta: '#c397d8',
  cyan: '#79c8c8',
  white: '#d4d4d4',
  brightBlack: '#5c5c5c',
  brightRed: '#f48c8c',
  brightGreen: '#bcd9a6',
  brightYellow: '#facb9a',
  brightBlue: '#9bbfe6',
  brightMagenta: '#d4afe2',
  brightCyan: '#a3d6d6',
  brightWhite: '#ffffff',
}

const DRACULA: ITheme = {
  background: '#282a36',
  foreground: '#f8f8f2',
  cursor: '#f8f8f2',
  cursorAccent: '#282a36',
  selectionBackground: '#44475a',
  black: '#21222c',
  red: '#ff5555',
  green: '#50fa7b',
  yellow: '#f1fa8c',
  blue: '#bd93f9',
  magenta: '#ff79c6',
  cyan: '#8be9fd',
  white: '#f8f8f2',
  brightBlack: '#6272a4',
  brightRed: '#ff6e6e',
  brightGreen: '#69ff94',
  brightYellow: '#ffffa5',
  brightBlue: '#d6acff',
  brightMagenta: '#ff92df',
  brightCyan: '#a4ffff',
  brightWhite: '#ffffff',
}

const NORD: ITheme = {
  background: '#2e3440',
  foreground: '#d8dee9',
  cursor: '#d8dee9',
  cursorAccent: '#2e3440',
  selectionBackground: '#434c5e',
  black: '#3b4252',
  red: '#bf616a',
  green: '#a3be8c',
  yellow: '#ebcb8b',
  blue: '#81a1c1',
  magenta: '#b48ead',
  cyan: '#88c0d0',
  white: '#e5e9f0',
  brightBlack: '#4c566a',
  brightRed: '#bf616a',
  brightGreen: '#a3be8c',
  brightYellow: '#ebcb8b',
  brightBlue: '#81a1c1',
  brightMagenta: '#b48ead',
  brightCyan: '#8fbcbb',
  brightWhite: '#eceff4',
}

const GRUVBOX_DARK: ITheme = {
  background: '#282828',
  foreground: '#ebdbb2',
  cursor: '#ebdbb2',
  cursorAccent: '#282828',
  selectionBackground: '#504945',
  black: '#282828',
  red: '#cc241d',
  green: '#98971a',
  yellow: '#d79921',
  blue: '#458588',
  magenta: '#b16286',
  cyan: '#689d6a',
  white: '#a89984',
  brightBlack: '#928374',
  brightRed: '#fb4934',
  brightGreen: '#b8bb26',
  brightYellow: '#fabd2f',
  brightBlue: '#83a598',
  brightMagenta: '#d3869b',
  brightCyan: '#8ec07c',
  brightWhite: '#ebdbb2',
}

const SOLARIZED_DARK: ITheme = {
  background: '#002b36',
  foreground: '#839496',
  cursor: '#93a1a1',
  cursorAccent: '#002b36',
  selectionBackground: '#073642',
  black: '#073642',
  red: '#dc322f',
  green: '#859900',
  yellow: '#b58900',
  blue: '#268bd2',
  magenta: '#d33682',
  cyan: '#2aa198',
  white: '#eee8d5',
  brightBlack: '#586e75',
  brightRed: '#cb4b16',
  brightGreen: '#586e75',
  brightYellow: '#657b83',
  brightBlue: '#839496',
  brightMagenta: '#6c71c4',
  brightCyan: '#93a1a1',
  brightWhite: '#fdf6e3',
}

const SOLARIZED_LIGHT: ITheme = {
  background: '#fdf6e3',
  foreground: '#657b83',
  cursor: '#586e75',
  cursorAccent: '#fdf6e3',
  selectionBackground: '#eee8d5',
  black: '#073642',
  red: '#dc322f',
  green: '#859900',
  yellow: '#b58900',
  blue: '#268bd2',
  magenta: '#d33682',
  cyan: '#2aa198',
  white: '#eee8d5',
  brightBlack: '#002b36',
  brightRed: '#cb4b16',
  brightGreen: '#586e75',
  brightYellow: '#657b83',
  brightBlue: '#839496',
  brightMagenta: '#6c71c4',
  brightCyan: '#93a1a1',
  brightWhite: '#fdf6e3',
}

export const TERMINAL_THEMES: TerminalThemeDef[] = [
  { id: 'shellsight', label: 'ShellSight', theme: SHELLSIGHT },
  { id: 'dracula', label: 'Dracula', theme: DRACULA },
  { id: 'nord', label: 'Nord', theme: NORD },
  { id: 'gruvbox-dark', label: 'Gruvbox Dark', theme: GRUVBOX_DARK },
  { id: 'solarized-dark', label: 'Solarized Dark', theme: SOLARIZED_DARK },
  { id: 'solarized-light', label: 'Solarized Light', theme: SOLARIZED_LIGHT },
]

export const DEFAULT_TERMINAL_THEME = 'shellsight'

export function resolveTerminalTheme(id: string | undefined): ITheme {
  const found = TERMINAL_THEMES.find((t) => t.id === id)
  return (found ?? TERMINAL_THEMES[0]).theme
}
