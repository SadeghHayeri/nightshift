import type { EngineInterface } from 'claude-code'

import type { Desk, Draft, Log, Run, Tab, Task, View } from '../types'
import { count, date, gist, isActive, needsYou } from './format'
import { getBusy, getDesk, getDraft, getIsOpen, getNote, getNow, getSeenAt, setBusy, setConfirm, setDesk, setDraft, setIsOpen, setLog, setMoved, setNote, setNow, setSeenAt, setTab, setView, newDraft } from './state'

export const PANE = 'nightshift'

/** Where the sessions of this computer share what the host said. The number goes up when `Desk` changes. */
const KEPT = 'desk-2'

/** A failure to put in front of the person. */
export class Problem extends Error {
  constructor(text: string, readonly kind = 'problem') {
    super(text)
  }
}

export const said = (error: unknown) => (error instanceof Error ? error.message : String(error))

// ---------- the command-line tool, which does the talking to the host

function tool($: EngineInterface): string[] {
  return ['python3', `${$.plugin.root}/bin/nightshift`]
}

/** One request to the service. */
export async function ask<T>($: EngineInterface, op: string, fields: Record<string, unknown> = {}): Promise<T> {
  const ran = await $.process.run([...tool($), '--json', 'api'], { stdin: JSON.stringify({ op, ...fields }), timeoutMs: 60_000 })
  let reply: { ok?: T; error?: string; kind?: string }
  try {
    reply = JSON.parse(ran.stdout)
  } catch {
    throw new Problem(ran.stderr.trim().split('\n').pop() || 'The host gave no answer', 'offline')
  }
  if (reply.ok === undefined) throw new Problem(reply.error ?? 'The host gave no answer', reply.kind)

  return reply.ok
}

export type Done = { text: string; run?: Run; task?: Task; session?: string; cwd?: string; branch?: string; host?: string; login?: boolean }

/** A longer job (setup, move, back). `onSay` hears each step as it happens. */
export async function work($: EngineInterface, args: readonly string[], onSay: (text: string) => unknown): Promise<Done & { said: string[] }> {
  const lines: string[] = []
  let rest = ''
  let done: Done | undefined
  let failure: Problem | undefined
  let stderr = ''
  for await (const piece of $.process.spawn({ argv: [...tool($), '--json', ...args] })) {
    if (piece.stream === 'stderr') {
      stderr += piece.text
      continue
    }
    const parts = (rest + piece.text).split('\n')
    rest = parts.pop() ?? ''
    for (const line of parts.filter(Boolean)) {
      const step = JSON.parse(line) as { say?: string; done?: Done; error?: string; kind?: string }
      if (step.say !== undefined) {
        lines.push(step.say)
        await onSay(step.say)
      }
      if (step.done) done = step.done
      if (step.error !== undefined) failure = new Problem(step.error, step.kind)
    }
  }
  if (failure) throw failure
  if (!done) throw new Problem(stderr.trim().split('\n').pop() || 'It stopped without saying why')

  return { ...done, said: lines }
}

/** Give the terminal to the tool: a live session, a sign-in, a trust question. */
export async function takeOver($: EngineInterface, args: readonly string[]): Promise<void> {
  await $.process.run([...tool($), ...args], { terminal: true })
  await refresh($)
}

// ---------- keeping up with the host

type Answer = { now: number; rev: string; same?: true; host: string; work: string; login: { ok?: boolean }; runs: Run[]; tasks: Task[] }

let failures = 0

/** Several Claude sessions can be open. One asks the host, and all of them show its answer. */
export async function tick($: EngineInterface): Promise<void> {
  const time = await $.clock.now()
  if (time - (await getNow($)) >= 30_000) await setNow($, () => time)
  const known = await getDesk($)
  const isBusy = known.runs.some(isActive) || (await getIsOpen($))
  const pace = failures ? Math.min(120_000, 15_000 * 2 ** failures) : known.phase === 'setup' ? 120_000 : isBusy ? 10_000 : 45_000
  const polled = await $.store.get('polled', { isVersioned: true })
  if (time - Number(polled.value ?? 0) < pace) return adopt($)
  const claim = await $.store.set('polled', time, { ifVersion: polled.version })
  if (!claim.isSet) return adopt($)
  await refresh($, true)
}

/** Show what another session of this computer learned. */
async function adopt($: EngineInterface): Promise<void> {
  const seen = Number((await $.store.get('seenAt')) ?? 0)
  if (seen > (await getSeenAt($))) await setSeenAt($, () => seen)
  const held = (await $.store.get(KEPT)) as Desk | undefined
  const known = await getDesk($)
  if (!held || held.asked <= known.asked || (held.rev === known.rev && held.phase === known.phase)) return
  await setDesk($, () => held)
  await announce($, known, held, false)
}

/** Ask the host how things are. `isShared` when this session asks for all of them. */
export async function refresh($: EngineInterface, isShared = false): Promise<void> {
  const mine = await getDesk($)
  const held = mine.at ? undefined : ((await $.store.get(KEPT)) as Desk | undefined)
  const known = held?.at ? { ...held, asked: 0 } : mine        // a new session starts from what the last one knew
  const at = await $.clock.now()
  let next: Desk
  try {
    const a = await ask<Answer>($, 'state', { rev: known.phase === 'setup' ? '' : known.rev })
    const skew = a.now - (await $.clock.now()) / 1000
    next = a.same
      ? { ...known, phase: 'ready', problem: '', at, asked: at }
      : { phase: 'ready', problem: '', at, asked: at, skew, rev: a.rev, host: a.host, work: a.work, isSignedIn: a.login.ok !== false, runs: a.runs, tasks: a.tasks }
    failures = 0
  } catch (error) {
    failures += 1
    const isUnset = error instanceof Problem && error.kind === 'setup'
    next = { ...known, phase: isUnset ? 'setup' : 'offline', problem: said(error), asked: at }
  }
  if (known !== mine || next.rev !== known.rev || next.phase !== known.phase || next.problem !== known.problem) await setDesk($, () => next)
  await $.store.set(KEPT, next)
  if (next.phase !== 'ready') return
  if (!(await $.store.get('seenAt'))) await look($)      // everything that finished before nightshift came is old news
  if (next.rev !== known.rev) await announce($, known, next, isShared)
}

/** Forget the host, so that another one starts clean. */
export async function forget($: EngineInterface): Promise<void> {
  await $.store.delete(KEPT)
}

/** The person has seen what there is. News goes away, and what needs them shrinks to a number. */
export async function look($: EngineInterface): Promise<void> {
  const known = await getDesk($)
  const time = (await $.clock.now()) / 1000 + known.skew
  await setSeenAt($, () => time)
  await $.store.set('seenAt', time)
}

// ---------- telling the person

let wantsNotifications = true
export const setNotifications = (isOn: boolean) => { wantsNotifications = isOn }

export function news(before: Desk, after: Desk): Run[] {
  if (!before.at) return []
  const since = before.at / 1000 + before.skew

  return after.runs.filter(run => {
    const was = before.runs.find(old => old.id === run.id)

    return (was ? was.since !== run.since : run.since > since - 5) && (needsYou(run) || run.level === 'fyi')
  })
}

export function headline(run: Run): string {
  const text = gist(run)
  if (needsYou(run)) return `✻ ${run.name} needs you: ${text}`
  if (run.state === 'failed') return `✘ ${run.name} failed${text === 'failed' ? '' : `: ${text}`}`

  return `✔ ${run.name} finished${text ? `: ${text}` : ''}`
}

async function announce($: EngineInterface, before: Desk, after: Desk, isNative: boolean): Promise<void> {
  const fresh = news(before, after)
  if (!fresh.length) return
  const waiting = fresh.filter(needsYou).length
  const texts = fresh.length < 4
    ? fresh.map(headline)
    : [[fresh.length - waiting && count(fresh.length - waiting, 'task has finished', 'tasks have finished'), waiting && count(waiting, 'needs you', 'need you')].filter(Boolean).join(', ')]
  for (const text of texts) $.ui.toast(text, { timeoutMs: 8000 })
  if (isNative && wantsNotifications) await $.ui.notify(texts.join('\n'), { title: `nightshift on ${after.host}` }).catch(() => undefined)
}

// ---------- what the pane and the commands do

/** Run an action from the pane: a spinner while it lasts, its outcome or its error after. */
export async function act($: EngineInterface, label: string, job: () => Promise<string | void>): Promise<void> {
  if (await getBusy($)) return
  await setNote($, () => null)
  await setConfirm($, () => '')
  await setBusy($, () => label)
  try {
    const text = await job()
    await refresh($)
    await setNote($, () => (text ? { text, isError: false } : null))
  } catch (error) {
    await setNote($, () => ({ text: said(error), isError: true }))
  } finally {
    await setBusy($, () => '')
  }
}

/** Send an answer from wherever the person is, and say so there: the pane may be closed. */
export async function answer($: EngineInterface, run: Run, text: string): Promise<void> {
  await act($, 'Sending', async () => { await ask($, 'session', { id: run.id, action: 'reply', text }) })
  const told = await getNote($)
  $.ui.toast(told?.isError ? told.text : `Sent to ${run.name}`)
}

async function show($: EngineInterface, to: View): Promise<void> {
  await setNote($, () => null)
  await setConfirm($, () => '')
  await setView($, () => to)
}

/** Show something else in the pane, with the cursor on `key`: Claude Code leaves it where the person moved it, which may be gone. */
export async function go($: EngineInterface, to: View, key?: string): Promise<void> {
  await show($, to)
  if (key) await $.ui.focus({ requestId: PANE, key }).catch(() => undefined)
  if (to.at === 'run') await readLog($, to.id)
}

export async function readLog($: EngineInterface, id: string): Promise<void> {
  try {
    const a = await ask<{ events: Log['events'] }>($, 'log', { id })
    await setLog($, () => ({ id, events: a.events.map(({ who, text }) => ({ who, text })) }))
  } catch (error) {
    await setNote($, () => ({ text: said(error), isError: true }))
  }
}

export async function openPane($: EngineInterface, to: View = { at: 'list' }, tab?: Tab): Promise<void> {
  if (tab) await setTab($, () => tab)
  await setIsOpen($, () => true)
  await setNow($, () => 0)
  await show($, to)       // first, so that the keyboard lands on what this view starts with
  await $.ui.open({ id: PANE, title: 'nightshift', focus: true, closeOnEscape: true, rows: 22, columns: 72 })
  void tick($)
  if (to.at === 'run') await readLog($, to.id)
}

export async function preview($: EngineInterface, when: string): Promise<void> {
  let text = ''
  if (when.trim() && when.trim().toLowerCase() !== 'now') {
    try {
      const a = await ask<{ next: number[] }>($, 'preview', { when })
      text = a.next.length > 1 ? `Next: ${a.next.slice(0, 2).map(date).join(', then ')}` : a.next.map(t => `Once, on ${date(t)}`).join('')
    } catch (error) {
      text = said(error)
    }
  }
  await setDraft($, d => (d.when === when ? { ...d, preview: text } : d))
}

let typed = 0

/** The person is typing a time: say what it means once they pause. */
export async function typeWhen($: EngineInterface, when: string): Promise<void> {
  const mine = ++typed
  await setDraft($, d => ({ ...d, when, preview: '' }))
  $.clock.after(500, () => (mine === typed ? preview($, when) : undefined))
}

let wanted = 0

/** Offer a name for what the person wrote, once they pause. It stays theirs to change, and one they wrote is never replaced. */
export async function suggestName($: EngineInterface, prompt: string, wait = 1000): Promise<void> {
  const mine = ++wanted
  const isWanted = (d: Draft) => mine === wanted && d.prompt === prompt && !d.isNamed && !d.editing
  if (prompt.trim().length < 8) return
  $.clock.after(wait, async () => {
    if (!isWanted(await getDraft($))) return
    // Without an answer the field stays empty, and the service names the task when it is sent.
    const a = await ask<{ name: string }>($, 'name', { prompt }).catch(() => undefined)
    if (a) await setDraft($, d => (isWanted(d) ? { ...d, name: a.name, first: { ...d.first, name: a.name } } : d))
  })
}

/** The person is writing the task. */
export async function typePrompt($: EngineInterface, prompt: string): Promise<void> {
  await setDraft($, d => ({ ...d, prompt }))
  await suggestName($, prompt)
}

/** Draw the form afresh with what was typed, after it could not be sent. */
async function redraw($: EngineInterface): Promise<void> {
  await setDraft($, d => ({ ...d, first: { prompt: d.prompt.trim() ? d.prompt : '', name: d.name, when: d.when }, round: d.round + 1 }))
}

export async function submit($: EngineInterface): Promise<string> {
  const d = await getDraft($)
  if (!d.prompt.trim()) {
    await redraw($)
    throw new Problem('Write what Claude should do first')
  }
  // What the form does not show stays as it was.
  const old = d.editing ? (await getDesk($)).tasks.find(task => task.name === d.editing) : undefined
  const kept = old ? ['--mode', old.mode, ...(old.limits.minutes ? ['--limit', String(old.limits.minutes)] : []), ...(old.send_report ? ['--send-report'] : [])] : []
  const flags = ['--when', d.when || 'now', ...kept, ...(d.model ? ['--model', d.model] : []), ...(d.isQuiet ? ['--quiet'] : []),
    ...(d.where === 'here' ? ['--here'] : d.where ? ['--dir', d.where] : []), ...(d.editing ? ['--name', d.editing, '--replace'] : d.name.trim() ? [`--name=${d.name.trim()}`] : [])]
  const a = await work($, ['run', ...flags, '--', d.prompt], text => setBusy($, () => text)).catch(async (error: unknown) => {
    await redraw($)
    throw error
  })
  await setDraft($, () => newDraft())
  if (a.run) await go($, { at: 'run', id: a.run.id })
  else {
    await setTab($, () => (a.task?.once ? 'tasks' : 'schedules'))
    await go($, { at: 'list' })
  }

  return a.task ? `${a.task.name} is scheduled.` : ''
}

export async function moveSession($: EngineInterface, message: string, onSay: (text: string) => unknown): Promise<Done & { said: string[] }> {
  const id = await $.session.id()
  const a = await work($, ['move', id, ...(message ? [`--message=${message}`] : [])], onSay).catch((error: unknown) => {
    throw error instanceof Problem && error.kind === 'empty' ? new Problem('There is nothing to move yet: this session has no messages.') : error
  })
  if (a.run) await setMoved($, () => a.run!.name)
  await refresh($)

  return a
}
