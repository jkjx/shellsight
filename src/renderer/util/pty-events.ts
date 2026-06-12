import type { PtyData, PtyExit } from '@shared/types'
import { api } from '../api'

type DataHandler = (data: string) => void
type ExitHandler = (event: PtyExit) => void

const dataHandlers = new Map<string, Set<DataHandler>>()
const exitHandlers = new Map<string, Set<ExitHandler>>()
const pendingData = new Map<string, string[]>()
let pendingBytes = 0
const maxPendingBytes = 500_000

let stopData: (() => void) | null = null
let stopExit: (() => void) | null = null

function trimPendingData(): void {
  while (pendingBytes > maxPendingBytes && pendingData.size > 0) {
    const firstKey = pendingData.keys().next().value
    if (!firstKey) return
    const chunks = pendingData.get(firstKey)
    const dropped = chunks?.shift()
    if (dropped) pendingBytes -= dropped.length
    if (!chunks || chunks.length === 0) pendingData.delete(firstKey)
  }
}

function clearPendingData(paneId: string): void {
  const chunks = pendingData.get(paneId)
  if (!chunks) return
  pendingData.delete(paneId)
  for (const chunk of chunks) pendingBytes -= chunk.length
}

function ensureDataListener(): void {
  if (stopData) return
  stopData = api.onPtyData((event: PtyData) => {
    const handlers = dataHandlers.get(event.paneId)
    if (handlers?.size) {
      for (const handler of handlers) handler(event.data)
      return
    }
    const chunks = pendingData.get(event.paneId) ?? []
    chunks.push(event.data)
    pendingData.set(event.paneId, chunks)
    pendingBytes += event.data.length
    trimPendingData()
  })
}

function ensureExitListener(): void {
  if (stopExit) return
  stopExit = api.onPtyExit((event) => {
    clearPendingData(event.paneId)
    const handlers = exitHandlers.get(event.paneId)
    if (!handlers?.size) return
    for (const handler of handlers) handler(event)
  })
}

function maybeStopListeners(): void {
  if (dataHandlers.size === 0 && pendingData.size === 0 && stopData) {
    stopData()
    stopData = null
  }
  if (exitHandlers.size === 0 && stopExit) {
    stopExit()
    stopExit = null
  }
}

export function preparePtyDataRouting(): void {
  ensureDataListener()
}

export function onPtyDataForPane(
  paneId: string,
  handler: DataHandler,
): () => void {
  ensureDataListener()
  const handlers = dataHandlers.get(paneId) ?? new Set<DataHandler>()
  handlers.add(handler)
  dataHandlers.set(paneId, handlers)

  const pending = pendingData.get(paneId)
  if (pending) {
    clearPendingData(paneId)
    for (const chunk of pending) {
      handler(chunk)
    }
  }

  return () => {
    handlers.delete(handler)
    if (handlers.size === 0) dataHandlers.delete(paneId)
    maybeStopListeners()
  }
}

export function onPtyExitForPane(
  paneId: string,
  handler: ExitHandler,
): () => void {
  ensureExitListener()
  const handlers = exitHandlers.get(paneId) ?? new Set<ExitHandler>()
  handlers.add(handler)
  exitHandlers.set(paneId, handlers)
  return () => {
    handlers.delete(handler)
    if (handlers.size === 0) exitHandlers.delete(paneId)
    maybeStopListeners()
  }
}
