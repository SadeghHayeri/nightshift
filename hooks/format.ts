import type { Desk, Run, Task } from '../types'

export const MARKS = {
  working: { icon: '✽', color: 'claude' },
  blocked: { icon: '✻', color: 'warning' },
  untrusted: { icon: '✻', color: 'warning' },
  done: { icon: '✔', color: 'success' },
  failed: { icon: '✘', color: 'error' },
  stopped: { icon: '■', color: 'inactive' },
} as const

export const needsYou = (run: Run) => run.state === 'blocked' || run.state === 'untrusted'
export const isActive = (run: Run) => run.state === 'working' || needsYou(run)

/** Finished since the person last looked, and worth a look. */
export const isFresh = (run: Run, seenAt: number) =>
  (run.state === 'done' || run.state === 'failed') && !run.all_good && (run.ended ?? 0) > seenAt

/** What a session has to say for itself, in one line. */
export function gist(run: Run): string {
  if (run.state === 'untrusted') return 'trust its folder to let it start'
  if (run.state === 'blocked') return run.summary || run.waiting || 'has a question'
  if (run.state === 'working') return run.activity || 'getting started'

  return run.summary || (run.state === 'done' ? '' : run.state)
}

export function span(seconds: number): string {
  const s = Math.max(0, seconds)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`

  return `${Math.floor(s / 86400)}d`
}

export const ago = (text: string) => (text === 'now' ? 'just now' : `${text} ago`)

export const hostNow = (desk: Desk, now: number) => now / 1000 + desk.skew

export function age(run: Run, desk: Desk, now: number): string {
  return span(hostNow(desk, now) - (run.ended ?? run.started))
}

export function until(task: Task, desk: Desk, now: number): string {
  if (!task.enabled) return 'paused'
  if (!task.next) return ''
  const left = task.next - hostNow(desk, now)

  return left < 60 ? 'now' : `in ${span(left)}`
}

export function date(seconds: number): string {
  const d = new Date(seconds * 1000)
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]
  const two = (n: number) => String(n).padStart(2, '0')

  return `${day} ${d.getDate()} ${month} ${two(d.getHours())}:${two(d.getMinutes())}`
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Terminal cells a character takes: two for East Asian text and emoji. */
const cells = (char: string) =>
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\u{1f300}-\u{1faff}]/u.test(char) ? 2 : /\p{M}/u.test(char) ? 0 : 1

export function clip(text: string, room: number): string {
  let used = 0
  let out = ''
  for (const char of text.replace(/\s+/g, ' ')) {
    used += cells(char)
    if (used > room) return `${out.slice(0, -1).trimEnd()}…`
    out += char
  }

  return out
}

export const width = (text: string) => [...text].reduce((sum, char) => sum + cells(char), 0)
export const pad = (text: string, room: number) => text + ' '.repeat(Math.max(0, room - width(text)))

/** `/home/me/api` as `~/api`, whichever machine's home it is. */
export const tidy = (path: string) => path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, '~')
