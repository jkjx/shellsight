import { useEffect, useRef, useState } from 'react'
import type { ProjectDirectoryListing, ProjectFileEntry } from '@shared/types'
import { api } from '../api'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { ExternalLinkIcon, RefreshIcon } from './Icons'
import { PromptDialog, type PromptRequest } from './PromptDialog'
import { EXPLORER_DRAG_TYPE } from '../util/dropped-paths'
import { ensureSetiFont, fileIcon } from '../util/fileIcons'

ensureSetiFont()

interface Props {
  projectPath: string | null
  projectName?: string
}

interface TreeProps {
  projectPath: string
  relativePath?: string
  depth?: number
  revision: number
  selectedPaths: Set<string>
  expandedPaths: Set<string>
  editingPath: string | null
  onSelect(entry: ProjectFileEntry, event: React.MouseEvent): void
  onToggleExpandedPath(path: string): void
  onContextMenu(entry: ProjectFileEntry, event: React.MouseEvent): void
  onMove(sourceRelativePaths: string[], targetDirectoryRelativePath: string): void
  onImport(sourceAbsolutePaths: string[], targetDirectoryRelativePath: string): void
  onBeginRename(entry: ProjectFileEntry): void
  onCommitRename(name: string): void
  onCancelRename(): void
}

interface FileClipboard {
  mode: 'copy' | 'cut'
  paths: string[]
}

interface MenuState {
  x: number
  y: number
  entry: ProjectFileEntry | null
}

const DRAG_TYPE = EXPLORER_DRAG_TYPE
const expandedStorageKey = (projectPath: string) =>
  `shellsight:explorer:expanded:${projectPath}`
const collapsedChildrenSelector = '.explorer-children:not(.expanded)'
const TYPEAHEAD_TIMEOUT_MS = 500

function visibleExplorerRows(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('.explorer-row')).filter(
    (row) => !row.closest(collapsedChildrenSelector),
  )
}

function entryFromRow(row: HTMLElement): ProjectFileEntry | null {
  const { kind, name, path } = row.dataset
  if (
    (kind === 'directory' || kind === 'file' || kind === 'symlink') &&
    typeof name === 'string' &&
    typeof path === 'string'
  ) {
    return { kind, name, relativePath: path }
  }
  return null
}

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

function FileIcon({
  name,
  kind,
  expanded,
}: Pick<ProjectFileEntry, 'name' | 'kind'> & { expanded?: boolean }) {
  // Seti themes folders with just a twistie (no folder glyph), matching VS Code.
  if (kind === 'directory') {
    return (
      <span className={`explorer-twistie${expanded ? ' expanded' : ''}`} aria-hidden="true">
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 4l4 4-4 4" />
        </svg>
      </span>
    )
  }
  const { char, color } = fileIcon(name)
  return (
    <span className="seti-icon" style={{ color }} aria-hidden="true">
      {char}
    </span>
  )
}

function draggedPaths(event: React.DragEvent): string[] {
  try {
    const paths = JSON.parse(event.dataTransfer.getData(DRAG_TYPE)) as unknown
    if (Array.isArray(paths) && paths.every((path) => typeof path === 'string')) return paths
  } catch {
    // Fall back to text/plain for drags created by older ShellSight builds.
  }
  const fallback = event.dataTransfer.getData('text/plain')
  return fallback ? [fallback] : []
}

// A drag carries OS files (e.g. from Finder) rather than an in-app row drag.
// Only readable as a flag during dragover; the paths themselves are available
// in `dataTransfer.files` once dropped.
function hasExternalFiles(event: React.DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes('Files')
}

// Absolute paths of files/folders dropped from outside the app. Must be read
// synchronously in the drop handler — dataTransfer is emptied after it returns.
function externalDropPaths(event: React.DragEvent): string[] {
  return Array.from(event.dataTransfer.files)
    .map((file) => api.getPathForFile(file))
    .filter((path) => path.length > 0)
}

function DirectoryTree({
  projectPath,
  relativePath = '',
  depth = 0,
  revision,
  selectedPaths,
  expandedPaths,
  editingPath,
  onSelect,
  onToggleExpandedPath,
  onContextMenu,
  onMove,
  onImport,
  onBeginRename,
  onCommitRename,
  onCancelRename,
}: TreeProps) {
  const [listing, setListing] = useState<ProjectDirectoryListing | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setListing(null)
    setError(null)
    void api
      .listProjectDirectory(projectPath, relativePath)
      .then((next) => {
        if (!cancelled) setListing(next)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [projectPath, relativePath, revision])

  if (error) return <div className="explorer-note error">{error}</div>
  if (!listing) return <div className="explorer-note">Loading...</div>

  return (
    <>
      {listing.entries.map((entry) => (
        <ExplorerRow
          key={entry.relativePath}
          entry={entry}
          projectPath={projectPath}
          depth={depth}
          revision={revision}
          selectedPaths={selectedPaths}
          expandedPaths={expandedPaths}
          editingPath={editingPath}
          onSelect={onSelect}
          onToggleExpandedPath={onToggleExpandedPath}
          onContextMenu={onContextMenu}
          onMove={onMove}
          onImport={onImport}
          onBeginRename={onBeginRename}
          onCommitRename={onCommitRename}
          onCancelRename={onCancelRename}
        />
      ))}
      {listing.entries.length === 0 && <div className="explorer-note">Empty folder</div>}
      {listing.truncated && <div className="explorer-note">Showing the first 2,500 items</div>}
    </>
  )
}

function ExplorerRow({
  entry,
  projectPath,
  depth,
  revision,
  selectedPaths,
  expandedPaths,
  editingPath,
  onSelect,
  onToggleExpandedPath,
  onContextMenu,
  onMove,
  onImport,
  onBeginRename,
  onCommitRename,
  onCancelRename,
}: Omit<TreeProps, 'relativePath'> & { entry: ProjectFileEntry }) {
  const [dropTarget, setDropTarget] = useState(false)
  const [editValue, setEditValue] = useState(entry.name)
  const selected = selectedPaths.has(entry.relativePath)
  const editing = editingPath === entry.relativePath
  const isDirectory = entry.kind === 'directory'
  const expanded = isDirectory && expandedPaths.has(entry.relativePath)
  const [hasOpened, setHasOpened] = useState(expanded)

  useEffect(() => setEditValue(entry.name), [entry.name])
  useEffect(() => {
    if (expanded) setHasOpened(true)
  }, [expanded])

  const toggleDirectory = () => {
    if (!isDirectory) return
    setHasOpened(true)
    onToggleExpandedPath(entry.relativePath)
  }

  return (
    <>
      <div
        className={`explorer-row${selected ? ' selected' : ''}${dropTarget ? ' drop-target' : ''}`}
        style={{ paddingLeft: 8 + (depth ?? 0) * 14 }}
        title={entry.relativePath}
        data-path={entry.relativePath}
        data-name={entry.name}
        data-kind={entry.kind}
        draggable={!editing}
        onContextMenu={(event) => onContextMenu(entry, event)}
        onDragStart={(event) => {
          const paths = selected ? [...selectedPaths] : [entry.relativePath]
          // 'copyMove' lets the explorer's own directory targets show a 'move'
          // cursor while a terminal drop can show 'copy'. Plain 'move' would make
          // the terminal's 'copy' dropEffect incompatible and swallow the drop.
          event.dataTransfer.effectAllowed = 'copyMove'
          event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(paths))
          event.dataTransfer.setData('text/plain', paths[0] ?? '')
        }}
        onDragOver={(event) => {
          if (!isDirectory) return
          event.preventDefault()
          event.dataTransfer.dropEffect = hasExternalFiles(event) ? 'copy' : 'move'
          setDropTarget(true)
        }}
        onDragLeave={() => setDropTarget(false)}
        onDrop={(event) => {
          if (!isDirectory) return
          event.preventDefault()
          event.stopPropagation()
          setDropTarget(false)
          if (event.dataTransfer.files.length > 0) {
            onImport(externalDropPaths(event), entry.relativePath)
          } else {
            onMove(draggedPaths(event), entry.relativePath)
          }
        }}
      >
        <div
          className="explorer-entry"
          role="button"
          tabIndex={0}
          aria-expanded={isDirectory ? expanded : undefined}
          onClick={(event) => {
            // The row is draggable, and Chromium suppresses the native focus a
            // click would normally give a focusable element nested inside a
            // draggable ancestor. Without focus here, keyboard navigation and
            // type-to-find never reach the tree's keydown handler, so focus the
            // entry explicitly.
            event.currentTarget.focus()
            onSelect(entry, event)
            if (isDirectory && event.detail === 1) toggleDirectory()
          }}
          onDoubleClick={() => {
            if (!isDirectory) void api.openProjectItem(projectPath, entry.relativePath)
          }}
        >
          <FileIcon name={entry.name} kind={entry.kind} expanded={expanded} />
          {editing ? (
            <input
              autoFocus
              className="explorer-rename"
              value={editValue}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => setEditValue(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key === 'Enter') onCommitRename(editValue)
                if (event.key === 'Escape') onCancelRename()
              }}
              onBlur={() => onCommitRename(editValue)}
            />
          ) : (
            <span className="explorer-name">{entry.name}</span>
          )}
        </div>
        <button
          className="explorer-reveal"
          title="Reveal in Finder"
          onClick={() => void api.revealProjectItem(projectPath, entry.relativePath)}
        >
          <ExternalLinkIcon size={14} />
        </button>
      </div>
      {isDirectory && (
        <div
          className={`explorer-children${expanded ? ' expanded' : ''}`}
          aria-hidden={!expanded}
        >
          <div className="explorer-children-inner">
            {hasOpened && (
              <DirectoryTree
                projectPath={projectPath}
                relativePath={entry.relativePath}
                depth={(depth ?? 0) + 1}
                revision={revision}
                selectedPaths={selectedPaths}
                expandedPaths={expandedPaths}
                editingPath={editingPath}
                onSelect={onSelect}
                onToggleExpandedPath={onToggleExpandedPath}
                onContextMenu={onContextMenu}
                onMove={onMove}
                onImport={onImport}
                onBeginRename={onBeginRename}
                onCommitRename={onCommitRename}
                onCancelRename={onCancelRename}
              />
            )}
          </div>
        </div>
      )}
    </>
  )
}

export function ExplorerPanel({ projectPath, projectName }: Props) {
  const treeRef = useRef<HTMLDivElement>(null)
  const [revision, setRevision] = useState(0)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set())
  const [selectedEntry, setSelectedEntry] = useState<ProjectFileEntry | null>(null)
  const [anchorPath, setAnchorPath] = useState<string | null>(null)
  const [editingEntry, setEditingEntry] = useState<ProjectFileEntry | null>(null)
  const [fileClipboard, setFileClipboard] = useState<FileClipboard | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [prompt, setPrompt] = useState<PromptRequest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const typeaheadRef = useRef({ query: '', lastAt: 0 })
  // True while a Finder drag hovers the tree, so we can flash a drop-zone ring.
  const [dropActive, setDropActive] = useState(false)

  useEffect(() => {
    setSelectedPaths(new Set())
    setSelectedEntry(null)
    setAnchorPath(null)
    setEditingEntry(null)
    typeaheadRef.current = { query: '', lastAt: 0 }
    if (!projectPath) {
      setExpandedPaths(new Set())
      return
    }
    try {
      const stored = JSON.parse(localStorage.getItem(expandedStorageKey(projectPath)) ?? '[]') as unknown
      setExpandedPaths(
        Array.isArray(stored) && stored.every((path) => typeof path === 'string')
          ? new Set(stored)
          : new Set(),
      )
    } catch {
      setExpandedPaths(new Set())
    }
  }, [projectPath])

  const toggleExpandedPath = (path: string) => {
    if (!projectPath) return
    // Compute outside the updater — side effects in updaters run twice under
    // StrictMode.
    const next = new Set(expandedPaths)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    localStorage.setItem(
      expandedStorageKey(projectPath),
      JSON.stringify([...next]),
    )
    setExpandedPaths(next)
  }

  const run = async (action: () => Promise<unknown>, nextSelection: string[] = []) => {
    setError(null)
    try {
      await action()
      setSelectedPaths(new Set(nextSelection))
      setSelectedEntry(null)
      setEditingEntry(null)
      setRevision((value) => value + 1)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const choose = (entry: ProjectFileEntry, event: React.MouseEvent) => {
    const path = entry.relativePath
    if (event.shiftKey && anchorPath) {
      // Only range-select VISIBLE rows — collapsed folders keep their rows
      // mounted in the DOM, and silently sweeping those into the selection
      // means destructive ops act on files the user never saw selected.
      const rows = treeRef.current ? visibleExplorerRows(treeRef.current) : []
      const paths = rows.map((row) => row.dataset.path ?? '')
      const from = paths.indexOf(anchorPath)
      const to = paths.indexOf(path)
      if (from >= 0 && to >= 0) setSelectedPaths(new Set(paths.slice(Math.min(from, to), Math.max(from, to) + 1)))
    } else if (event.metaKey || event.ctrlKey) {
      setSelectedPaths((current) => {
        const next = new Set(current)
        if (next.has(path)) next.delete(path)
        else next.add(path)
        return next
      })
      setAnchorPath(path)
    } else {
      setSelectedPaths(new Set([path]))
      setAnchorPath(path)
    }
    setSelectedEntry(entry)
  }

  const selectRow = (row: HTMLElement) => {
    const entry = entryFromRow(row)
    if (!entry) return
    setSelectedPaths(new Set([entry.relativePath]))
    setSelectedEntry(entry)
    setAnchorPath(entry.relativePath)
    row.querySelector<HTMLElement>('.explorer-entry')?.focus()
    row.scrollIntoView({ block: 'nearest' })
  }

  const moveItems = (paths: string[], targetDirectoryRelativePath: string) => {
    setDropActive(false)
    if (!projectPath || paths.length === 0) return
    void run(() => api.moveProjectItems(projectPath, paths, targetDirectoryRelativePath))
  }

  const importItems = (absolutePaths: string[], targetDirectoryRelativePath: string) => {
    setDropActive(false)
    if (!projectPath || absolutePaths.length === 0) return
    void run(() => api.importProjectItems(projectPath, absolutePaths, targetDirectoryRelativePath))
  }

  const selection = () => [...selectedPaths]
  const actionEntry = menu?.entry ?? selectedEntry
  const targetDirectory = actionEntry?.kind === 'directory'
    ? actionEntry.relativePath
    : parentPath(actionEntry?.relativePath ?? '')

  const duplicate = () => {
    const paths = selection()
    if (projectPath && paths.length) void run(() => api.duplicateProjectItems(projectPath, paths))
  }

  const trash = async () => {
    const paths = selection()
    if (!projectPath || paths.length === 0) return
    if (!(await api.confirm({
      title: 'Move to Trash?',
      message: paths.length === 1 ? `Move "${paths[0]}" to Trash?` : `Move ${paths.length} items to Trash?`,
      confirmLabel: 'Move to Trash',
      destructive: true,
    }))) return
    await run(() => api.trashProjectItems(projectPath, paths))
  }

  const paste = () => {
    if (!projectPath || !fileClipboard) return
    void run(() =>
      fileClipboard.mode === 'cut'
        ? api.moveProjectItems(projectPath, fileClipboard.paths, targetDirectory)
        : api.duplicateProjectItems(projectPath, fileClipboard.paths, targetDirectory),
    )
    if (fileClipboard.mode === 'cut') setFileClipboard(null)
  }

  const requestCreate = (kind: 'file' | 'directory') => {
    if (!projectPath) return
    setPrompt({
      title: kind === 'directory' ? 'New Folder' : 'New File',
      initialValue: '',
      confirmLabel: 'Create',
      onSubmit: (name) => void run(() => api.createProjectItem(projectPath, targetDirectory, name, kind)),
    })
  }

  const commitRename = (name: string) => {
    if (!projectPath || !editingEntry) return
    const entry = editingEntry
    setEditingEntry(null)
    if (name.trim() === entry.name) return
    void run(
      () => api.renameProjectItem(projectPath, entry.relativePath, name),
      [],
    )
  }

  const openMenu = (entry: ProjectFileEntry | null, event: React.MouseEvent) => {
    event.preventDefault()
    if (entry) event.stopPropagation()
    if (!entry) {
      setSelectedPaths(new Set())
      setSelectedEntry(null)
      setAnchorPath(null)
    } else if (!selectedPaths.has(entry.relativePath)) {
      setSelectedPaths(new Set([entry.relativePath]))
      setSelectedEntry(entry)
      setAnchorPath(entry.relativePath)
    }
    setMenu({ x: event.clientX, y: event.clientY, entry })
  }

  const menuItems: ContextMenuItem[] = [
    { label: 'Open', shortcut: '⌘O', disabled: !actionEntry, onSelect: () => actionEntry && projectPath && void api.openProjectItem(projectPath, actionEntry.relativePath) },
    { label: 'Open With...', disabled: !actionEntry || actionEntry.kind === 'directory', onSelect: () => actionEntry && projectPath && void api.openProjectItemWith(projectPath, actionEntry.relativePath) },
    { label: 'Quick Look', shortcut: 'Space', disabled: !actionEntry, onSelect: () => actionEntry && projectPath && void api.quickLookProjectItem(projectPath, actionEntry.relativePath) },
    { label: '', separator: true },
    { label: 'New Folder', shortcut: '⇧⌘N', onSelect: () => requestCreate('directory') },
    { label: 'New File', onSelect: () => requestCreate('file') },
    { label: '', separator: true },
    { label: 'Copy', shortcut: '⌘C', disabled: selectedPaths.size === 0, onSelect: () => setFileClipboard({ mode: 'copy', paths: selection() }) },
    { label: 'Cut', shortcut: '⌘X', disabled: selectedPaths.size === 0, onSelect: () => setFileClipboard({ mode: 'cut', paths: selection() }) },
    { label: 'Paste', shortcut: '⌘V', disabled: !fileClipboard, onSelect: paste },
    { label: 'Duplicate', shortcut: '⌘D', disabled: selectedPaths.size === 0, onSelect: duplicate },
    { label: 'Rename', shortcut: 'Return', disabled: !actionEntry || selectedPaths.size !== 1, onSelect: () => actionEntry && setEditingEntry(actionEntry) },
    { label: '', separator: true },
    { label: 'Copy Relative Path', disabled: selectedPaths.size === 0, onSelect: () => projectPath && void api.copyProjectPaths(projectPath, selection(), false) },
    { label: 'Copy Absolute Path', disabled: selectedPaths.size === 0, onSelect: () => projectPath && void api.copyProjectPaths(projectPath, selection(), true) },
    { label: 'Reveal in Finder', disabled: !actionEntry, onSelect: () => actionEntry && projectPath && void api.revealProjectItem(projectPath, actionEntry.relativePath) },
    { label: 'Refresh', shortcut: '⌘R', onSelect: () => setRevision((value) => value + 1) },
    { label: '', separator: true },
    { label: 'Move to Trash', shortcut: '⌘⌫', danger: true, disabled: selectedPaths.size === 0, onSelect: () => void trash() },
  ]

  const onTreeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!projectPath || event.target instanceof HTMLInputElement) return
    const rows = visibleExplorerRows(event.currentTarget)
    const index = rows.findIndex((row) => row.dataset.path === selectedEntry?.relativePath)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const nextIndex = event.key === 'ArrowDown'
        ? Math.min(index + 1, rows.length - 1)
        : Math.max(index < 0 ? 0 : index - 1, 0)
      const nextRow = rows[nextIndex]
      if (nextRow) selectRow(nextRow)
    } else if (event.key === ' ' && selectedEntry) {
      event.preventDefault()
      void api.quickLookProjectItem(projectPath, selectedEntry.relativePath)
    } else if (event.key === 'Enter' && selectedEntry) {
      event.preventDefault()
      setEditingEntry(selectedEntry)
    } else if (event.metaKey && event.key.toLowerCase() === 'o' && selectedEntry) {
      event.preventDefault()
      void api.openProjectItem(projectPath, selectedEntry.relativePath)
    } else if (event.metaKey && event.key.toLowerCase() === 'c' && selectedPaths.size) {
      event.preventDefault()
      setFileClipboard({ mode: 'copy', paths: selection() })
    } else if (event.metaKey && event.key.toLowerCase() === 'x' && selectedPaths.size) {
      event.preventDefault()
      setFileClipboard({ mode: 'cut', paths: selection() })
    } else if (event.metaKey && event.key.toLowerCase() === 'v') {
      event.preventDefault()
      paste()
    } else if (event.metaKey && event.key.toLowerCase() === 'd') {
      event.preventDefault()
      duplicate()
    } else if (event.metaKey && event.key === 'Backspace') {
      event.preventDefault()
      void trash()
    } else if (event.metaKey && event.shiftKey && event.key.toLowerCase() === 'n') {
      event.preventDefault()
      requestCreate('directory')
    } else if (event.metaKey && event.key.toLowerCase() === 'r') {
      event.preventDefault()
      setRevision((value) => value + 1)
    } else if (
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      event.key.length === 1 &&
      event.key !== ' '
    ) {
      // Any single printable character (letters, digits, '.', '_', '-', …) seeds
      // the type-to-find prefix, so dotfiles like ".git" are reachable too. Named
      // keys ('ArrowDown', 'Enter', 'Tab', …) have length > 1 and are excluded;
      // Space stays reserved for Quick Look above.
      event.preventDefault()
      const char = event.key.toLowerCase()
      const now = performance.now()
      const { query, lastAt } = typeaheadRef.current
      const withinTimeout = now - lastAt <= TYPEAHEAD_TIMEOUT_MS
      const shouldCycleSingleLetter = withinTimeout && query.length === 1 && query === char
      const prefix = shouldCycleSingleLetter
        ? char
        : `${withinTimeout ? query : ''}${char}`
      typeaheadRef.current = { query: prefix, lastAt: now }
      const matchingRows = rows.filter((row) =>
        (row.dataset.name ?? '').toLowerCase().startsWith(prefix),
      )
      if (matchingRows.length === 0) return
      const selectedMatchIndex = matchingRows.findIndex(
        (row) => row.dataset.path === selectedEntry?.relativePath,
      )
      const nextIndex = selectedMatchIndex >= 0 ? (selectedMatchIndex + 1) % matchingRows.length : 0
      selectRow(matchingRows[nextIndex])
    }
  }

  return (
    <aside className="explorer">
      <div className="explorer-toolbar">
        <div className="explorer-heading" title={projectPath ?? undefined}>{projectName ?? 'Explorer'}</div>
        <button className="explorer-tool" title="Refresh" onClick={() => setRevision((value) => value + 1)} disabled={!projectPath}>
          <RefreshIcon size={15} />
        </button>
        <button className="explorer-tool" title="Reveal project in Finder" onClick={() => projectPath && void api.revealProjectItem(projectPath)} disabled={!projectPath}>
          <ExternalLinkIcon size={15} />
        </button>
      </div>
      {error && <div className="explorer-error">{error}</div>}
      <div
        ref={treeRef}
        className={`explorer-tree${dropActive ? ' drop-active' : ''}`}
        tabIndex={0}
        onKeyDown={onTreeKeyDown}
        onContextMenu={(event) => openMenu(null, event)}
        onDragOver={(event) => {
          event.preventDefault()
          const external = hasExternalFiles(event)
          event.dataTransfer.dropEffect = external ? 'copy' : 'move'
          // Only Finder drags get the whole-tree ring; in-app drags rely on the
          // per-folder row highlight to show the exact drop target.
          if (external) setDropActive(true)
        }}
        onDragLeave={(event) => {
          // dragleave fires when crossing into child rows too; only clear the
          // ring once the pointer actually leaves the tree.
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDropActive(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDropActive(false)
          if (event.dataTransfer.files.length > 0) {
            importItems(externalDropPaths(event), '')
          } else {
            moveItems(draggedPaths(event), '')
          }
        }}
      >
        {projectPath ? (
          <DirectoryTree
            projectPath={projectPath}
            revision={revision}
            selectedPaths={selectedPaths}
            expandedPaths={expandedPaths}
            editingPath={editingEntry?.relativePath ?? null}
            onSelect={choose}
            onToggleExpandedPath={toggleExpandedPath}
            onContextMenu={openMenu}
            onMove={moveItems}
            onImport={importItems}
            onBeginRename={setEditingEntry}
            onCommitRename={commitRename}
            onCancelRename={() => setEditingEntry(null)}
          />
        ) : (
          <div className="explorer-empty">Open a session to browse its files.</div>
        )}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />}
      <PromptDialog request={prompt} onClose={() => setPrompt(null)} />
    </aside>
  )
}
