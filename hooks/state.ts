import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Desk, Draft, Log, Note, Tab, View } from '../types'

const EMPTY: Desk = {
  phase: 'loading', problem: '', at: 0, asked: 0, skew: 0, rev: '', host: '', work: '', isSignedIn: true, runs: [], tasks: [],
}
const BLANK = { prompt: '', name: '', isNamed: false, when: 'now', where: '', model: '', isQuiet: false, editing: '', preview: '' }

export const newDraft = (part: Partial<Omit<Draft, 'first' | 'round'>> = {}): Draft => {
  const whole = { ...BLANK, ...part }

  return { ...whole, first: { prompt: whole.prompt, name: whole.name, when: whole.when }, round: 0 }
}

const desk = atom({ plugin: 'nightshift', key: 'desk' } as const, EMPTY, { shape: 'desk-2' })
const view = atom({ plugin: 'nightshift', key: 'view' } as const, { at: 'list' } as View, { shape: 'view-1' })
const tab = atom({ plugin: 'nightshift', key: 'tab' } as const, 'inbox' as Tab)
const draft = atom({ plugin: 'nightshift', key: 'draft' } as const, newDraft(), { shape: 'draft-3' })
const log = atom({ plugin: 'nightshift', key: 'log' } as const, { id: '', events: [] } as Log, { shape: 'log-1' })
const note = atom({ plugin: 'nightshift', key: 'note' } as const, null as Note, { shape: 'note-1' })
const busy = atom({ plugin: 'nightshift', key: 'busy' } as const, '')
const confirm = atom({ plugin: 'nightshift', key: 'confirm' } as const, '')
const isOpen = atom({ plugin: 'nightshift', key: 'isOpen' } as const, false)
const now = atom({ plugin: 'nightshift', key: 'now' } as const, 0)
const seenAt = atom({ plugin: 'nightshift', key: 'seenAt' } as const, 0)
const moved = atom({ plugin: 'nightshift', key: 'moved' } as const, '')

// Claude Code lists what a mod reads and writes from the file that declares it, so the rest of the mod goes through these.

export function getDesk($: EngineInterface): Promise<Desk> {
  return read($, desk)
}
export async function setDesk($: EngineInterface, change: (old: Desk) => Desk): Promise<void> {
  await update($, desk, change)
}

export function getView($: EngineInterface): Promise<View> {
  return read($, view)
}
export async function setView($: EngineInterface, change: (old: View) => View): Promise<void> {
  await update($, view, change)
}

export function getTab($: EngineInterface): Promise<Tab> {
  return read($, tab)
}
export async function setTab($: EngineInterface, change: (old: Tab) => Tab): Promise<void> {
  await update($, tab, change)
}

export function getDraft($: EngineInterface): Promise<Draft> {
  return read($, draft)
}
export async function setDraft($: EngineInterface, change: (old: Draft) => Draft): Promise<void> {
  await update($, draft, change)
}

export function getLog($: EngineInterface): Promise<Log> {
  return read($, log)
}
export async function setLog($: EngineInterface, change: (old: Log) => Log): Promise<void> {
  await update($, log, change)
}

export function getNote($: EngineInterface): Promise<Note> {
  return read($, note)
}
export async function setNote($: EngineInterface, change: (old: Note) => Note): Promise<void> {
  await update($, note, change)
}

export function getBusy($: EngineInterface): Promise<string> {
  return read($, busy)
}
export async function setBusy($: EngineInterface, change: (old: string) => string): Promise<void> {
  await update($, busy, change)
}

export function getConfirm($: EngineInterface): Promise<string> {
  return read($, confirm)
}
export async function setConfirm($: EngineInterface, change: (old: string) => string): Promise<void> {
  await update($, confirm, change)
}

export function getIsOpen($: EngineInterface): Promise<boolean> {
  return read($, isOpen)
}
export async function setIsOpen($: EngineInterface, change: (old: boolean) => boolean): Promise<void> {
  await update($, isOpen, change)
}

export function getNow($: EngineInterface): Promise<number> {
  return read($, now)
}
export async function setNow($: EngineInterface, change: (old: number) => number): Promise<void> {
  await update($, now, change)
}

export function getSeenAt($: EngineInterface): Promise<number> {
  return read($, seenAt)
}
export async function setSeenAt($: EngineInterface, change: (old: number) => number): Promise<void> {
  await update($, seenAt, change)
}

export function getMoved($: EngineInterface): Promise<string> {
  return read($, moved)
}
export async function setMoved($: EngineInterface, change: (old: string) => string): Promise<void> {
  await update($, moved, change)
}
