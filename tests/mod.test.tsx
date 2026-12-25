import { expect, mock, test } from 'claude-code/testing'

import type { Run, Task } from '../types'

const NOW = 1_800_000_000
const LEVEL = { working: null, blocked: 'action', untrusted: 'action', done: 'fyi', failed: 'fyi', stopped: 'nothing' } as const
const run = (part: Partial<Run>): Run => ({
  id: 'aaaaaaaa', name: 'one', prompt: 'Do it', dir: '/home/me/api', model: '', kind: 'once', task: null, state: 'working', started: NOW - 600, ended: null, session: 's',
  since: part.ended ?? NOW - 600, level: LEVEL[part.state ?? 'working'],
  choices: [], closed: null, limits: {}, ...part,
})
const task = (part: Partial<Task>): Task => ({
  name: 'weekly', prompt: 'Look around', dir: '/home/me/nightshift', model: '', mode: 'auto', limits: {}, quiet: false, send_report: false, when: 'sundays 11:17', tz: 'UTC', once: false, enabled: true, next: NOW + 7200, recent: [], ...part,
})

type Asked = Record<string, unknown> & { op: string }
type Host = { runs: Run[]; tasks: Task[]; rev: string; isUp: boolean; isSet: boolean; isOld?: boolean; asked: Asked[]; jobs: string[][]; toasts: string[]; notices: string[] }

/** Stands for Claude Code, and for the host behind the command-line tool. */
function stage(on: any, part: Partial<Host> = {}, stored: Record<string, unknown> = {}) {
  const host: Host = { runs: [], tasks: [], rev: 'r1', isUp: true, isSet: true, asked: [], jobs: [], toasts: [], notices: [], ...part }
  const clock = mock.clock(on, { now: NOW * 1000 })
  mock.store(on, { seenAt: NOW - 3600, ...stored })
  on('session.start', () => ({ cwd: '/Users/me/api' }))
  on('command.register', () => ({ value: { command: 'nightshift' } }))
  on('tool.register', () => ({ value: { tool: 'x' } }))
  on('session.id', () => ({ value: 'this-session' }))
  on('session.root', () => ({ value: '/Users/me/api' }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', (_: unknown, e: { text: string }) => { host.toasts.push(e.text); return { value: undefined } })
  on('ui.notify', (_: unknown, e: { text: string }) => { host.notices.push(e.text); return { value: { isSent: true, channel: 'terminal_bell' } } })
  on('process.run', (_: unknown, e: { argv: string[]; init?: { stdin?: string } }) => {
    const asked = JSON.parse(e.init?.stdin ?? '{}') as Asked
    host.asked.push(asked)
    const say = (body: unknown) => ({ value: { exitCode: 0, stdout: JSON.stringify(body), stderr: '' } })
    if (!host.isSet) return say({ error: 'choose a machine first', kind: 'setup' })
    if (!host.isUp) return say({ error: 'could not reach box', kind: 'offline' })
    if (asked.op === 'state') return say({ ok: asked.rev === host.rev ? { now: clock.now() / 1000, rev: host.rev, same: true } : { now: clock.now() / 1000, rev: host.rev, host: 'box', work: '/home/me/nightshift', login: { ok: true }, runs: host.runs, tasks: host.tasks } })
    if (asked.op === 'log') return say({ ok: { run: host.runs[0], events: [{ who: 'you', text: 'Do it' }, { who: 'tool', text: 'Bash(ls)' }, { who: 'claude', text: 'All **done**.' }] } })
    if (asked.op === 'name') return say(host.isOld ? { error: "The service does not know 'name'." } : { ok: { name: `about-${String(asked.prompt).split(' ').pop()}` } })
    if (asked.op === 'preview') return say({ ok: { next: [NOW + 7200, NOW + 90000] } })

    return say({ ok: { run: host.runs[0], task: host.tasks[0] } })
  })
  on('process.spawn', async function* (_: unknown, e: { argv: string[] }) {
    host.jobs.push(e.argv.slice(3))
    yield { stream: 'stdout', text: '{"say": "Sending api"}\n{"say": "Not copied, because git ignores them: .env"}\n{"do' }
    yield { stream: 'stdout', text: `ne": ${JSON.stringify({ text: 'ok', run: run({ name: 'api-1234' }) })}}\n` }

    return { value: { code: 0, signal: null } }
  })

  return { host, clock }
}

const START = { surface: 'terminal', isInteractive: true, cwd: '/Users/me/api' } as const
const BAND = {
  plugin: 'nightshift', component: 'AbovePrompt', requestId: 'above-prompt', viewport: { columns: 120, rows: 40 },
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 115, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const
const PANE = {
  plugin: 'nightshift', component: 'Pane', requestId: 'nightshift', viewport: { columns: 120, rows: 40 },
  props: { title: 'nightshift', isFocused: true, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const typed = (args: string) => ({ command: 'nightshift', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } }) as const

/** All the words of a drawing, in order. */
const words = (node: any): string =>
  node === null || node === undefined || typeof node === 'boolean' ? '' : typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(words).join('') : `${node.props?.label ?? ''}${node.props?.text ?? ''}${words(node.children)}\n`

async function begin($: any, clock: { settle: () => Promise<void> }) {
  await $.session.start(START)
  await clock.settle()
}

test('the band is quiet until something is worth a look', async ($, on) => {
  const { host, clock } = stage(on, { tasks: [task({})] })
  await begin($, clock)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(words(await ui.drawn())).not.toContain('weekly')
  host.runs = [run({ activity: 'Bash(pytest)' })]
  host.rev = 'r2'
  await clock.advance(50_000)
  expect(words(await ui.drawn())).toContain('Bash(pytest)')
  await ui.unmount()
})

test('a finished session is announced once, and shown until the person looks', async ($, on) => {
  const { host, clock } = stage(on, { runs: [run({})] })
  await begin($, clock)
  host.runs = [run({ state: 'done', ended: NOW + 5, summary: 'Three things changed' })]
  host.rev = 'r2'
  await clock.advance(60_000)
  expect(host.toasts).toEqual(['✔ one finished: Three things changed'])
  expect(host.notices).toHaveLength(1)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(words(await ui.drawn())).toContain('Three things changed')
  await ui.unmount()
})

test('what needs the person gets a card to answer from, and a routine result says nothing', async ($, on) => {
  const { host, clock } = stage(on, { runs: [run({ id: 'b1', name: 'check' }), run({ id: 'b2', name: 'ask' })] })
  await begin($, clock)
  host.runs = [run({ id: 'b1', name: 'check', state: 'done', ended: NOW + 5, summary: 'Nothing new', level: 'nothing' }),
    run({ id: 'b2', name: 'ask', state: 'done', ended: NOW + 5, level: 'action', summary: 'Keep the old cluster, or drop it?', choices: ['Keep it', 'Drop it'] })]
  host.rev = 'r2'
  await clock.advance(60_000)
  expect(host.toasts).toEqual(['✻ ask needs you: Keep the old cluster, or drop it?'])
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const text = words(await ui.drawn())
  for (const word of ['ask', 'Keep the old cluster, or drop it?', 'Keep it', 'Drop it', 'read more', 'later']) expect(text).toContain(word)
  expect(text).not.toContain('Nothing new')
  // One stray digit must not answer.
  await ui.press({ key: 'answer-Drop it' })
  expect(host.asked.some(a => a.op === 'session')).toBe(false)
  expect(words(await ui.drawn())).toContain('press again to send: Drop it')
  await ui.press({ key: 'answer-Drop it' })
  await clock.settle()
  expect(host.asked.find(a => a.op === 'session')).toEqual({ op: 'session', id: 'b2', action: 'reply', text: 'Drop it' })
  await ui.unmount()
})

test('nothing stays in the way: a seen question shrinks to a number, and news goes away', async ($, on) => {
  const { host, clock } = stage(on, { runs: [run({ id: 'q', name: 'ask', state: 'done', ended: NOW - 60, level: 'action', summary: 'Drop it?' }), run({ id: 'n', name: 'news', state: 'done', ended: NOW - 50, summary: 'Two tests fail' })] })
  await begin($, clock)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(words(await ui.drawn())).toContain('Drop it?')
  await ui.press({ key: 'later' })
  await clock.settle()
  const text = words(await ui.drawn())
  expect(text).toContain('1 needs you')
  expect(text).not.toContain('Drop it?')
  expect(text).not.toContain('Two tests fail')
  host.runs = [run({ id: 'n2', name: 'news', state: 'done', ended: NOW + 100, summary: 'Three tests fail' })]
  host.rev = 'r2'
  await clock.advance(120_000)
  expect(words(await ui.drawn())).toContain('Three tests fail')
  await ui.unmount()
})

test('news nobody looked at is gone after a day', async ($, on) => {
  const { clock } = stage(on, { runs: [run({ id: 'a', name: 'fresh', state: 'done', ended: NOW - 80_000, summary: 'Two tests fail' }), run({ id: 'b', name: 'stale', state: 'done', ended: NOW - 90_000, summary: 'One test fails' })] }, { seenAt: NOW - 200_000 })
  await begin($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = words(await ui.drawn())
  expect(text).toContain('Two tests fail')
  expect(text).not.toContain('One test fails')
  await ui.unmount()
})

test('the inbox, the schedules and the tasks are apart, on every surface', async ($, on) => {
  const { clock } = stage(on, {
    runs: [run({ activity: 'Bash(ls)' }), run({ id: 'cc', name: 'two', state: 'untrusted' }), run({ id: 'dd', name: 'ancient', state: 'done', level: 'nothing', ended: NOW - 9000 }), run({ id: 'ee', name: 'weekly', task: 'weekly', state: 'done', level: 'nothing', ended: NOW - 9000 })],
    tasks: [task({ recent: [{ at: NOW - 9000, result: 'done', id: 'ee' }] }), task({ name: 'stuck', recent: [{ at: 1, result: 'done' }, { at: 2, result: 'skipped', why: 'x' }, { at: 3, result: 'skipped', why: 'x' }] }), task({ name: 'later', once: true }), task({ name: 'gone', archived: true })],
  })
  await begin($, clock)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    let text = words(await ui.drawn())
    for (const word of ['Needs you', 'two', 'Working', 'one', 'Next', 'weekly', 'in 2h', 'new task']) expect(text).toContain(word)
    expect(text).not.toContain('ancient')
    await ui.press({ key: 'tab-schedules' })
    text = words(await ui.drawn())
    for (const word of ['weekly', 'sundays 11:17', 'stuck', 'skipped 2 times', '1 archived']) expect(text).toContain(word)
    for (const word of ['ancient', 'later', 'gone']) expect(text).not.toContain(word)
    await ui.press({ key: 'all' })
    expect(words(await ui.drawn())).toContain('gone')
    await ui.press({ key: 'tab-tasks' })
    text = words(await ui.drawn())
    for (const word of ['Coming up', 'later', 'Running', 'one', 'Earlier', 'ancient']) expect(text).toContain(word)
    expect(text).not.toContain('weekly')
    await ui.press({ key: 'tab-inbox' })
    await ui.unmount()
  }
})

test('a schedule shows what its runs came to, and is paused, archived and only then deleted', async ($, on) => {
  const weekly = task({ recent: [{ at: NOW - 90000, result: 'done', id: 'ee' }, { at: NOW - 9000, result: 'skipped', why: 'its previous run was still working' }] })
  const { host, clock } = stage(on, { runs: [run({ id: 'ee', name: 'weekly', task: 'weekly', state: 'done', level: 'nothing', ended: NOW - 89000, summary: 'Same as last week' })], tasks: [weekly] })
  await begin($, clock)
  await $.command.run(typed('schedules'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'schedules-task-weekly' })
  const text = words(await ui.drawn())
  for (const word of ['Same as last week', 'its previous run was still working', 'pause', 'archive']) expect(text).toContain(word)
  expect(text).not.toContain('delete')
  await ui.press({ key: 'past-ee' })
  await ui.press({ key: 'do-back' })
  expect(words(await ui.drawn())).toContain('Latest runs')
  host.tasks = [{ ...weekly, archived: true }]
  host.rev = 'r2'
  await ui.press({ key: 'do-archive' })
  await clock.settle()
  expect(host.asked.find(a => a.op === 'task')).toEqual({ op: 'task', name: 'weekly', action: 'archive' })
  const after = words(await ui.drawn())
  for (const word of ['Archived', 'restore', 'delete']) expect(after).toContain(word)
  expect(after).not.toContain('run now')
  await ui.unmount()
})

test('changing a schedule keeps what the form does not show', async ($, on) => {
  const { host, clock } = stage(on, { tasks: [task({ model: 'claude-custom-1', mode: 'plan', limits: { minutes: 30 }, send_report: true })] })
  await begin($, clock)
  await $.command.run(typed('weekly'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'do-edit' })
  await ui.press({ key: 'send' })
  await clock.settle()
  expect(host.jobs[0]).toEqual(['run', '--when', 'sundays 11:17', '--mode', 'plan', '--limit', '30', '--send-report', '--model', 'claude-custom-1', '--name', 'weekly', '--replace', '--', 'Look around'])
  await ui.unmount()
})

test('a session shows its report, takes a reply, and is removed on the second press', async ($, on) => {
  const { host, clock } = stage(on, { runs: [run({ state: 'done', ended: NOW - 60 })] })
  await begin($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'inbox-run-aaaaaaaa' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('All **done**.')
  await ui.input({ key: 'reply-aaaaaaaa', text: 'And the tests?' })
  await clock.settle()
  expect(host.asked.find(a => a.op === 'session')).toEqual({ op: 'session', id: 'aaaaaaaa', action: 'reply', text: 'And the tests?' })
  await ui.press({ key: 'do-remove' })
  expect(host.asked.some(a => a.action === 'remove')).toBe(false)
  await ui.press({ key: 'do-press again to remove it' })
  await clock.settle()
  expect(host.asked.some(a => a.action === 'remove')).toBe(true)
  await ui.unmount()
})

test('a new task says what its schedule means, and passes on what was chosen', async ($, on) => {
  const { host, clock } = stage(on)
  await begin($, clock)
  await $.command.run(typed('check the backups'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'when-0', text: 'every monday at 8am', kind: 'change' })
  await clock.advance(600)
  expect(words(await ui.drawn())).toContain('Next: ')
  await ui.select({ key: 'where', value: 'here' })
  await ui.select({ key: 'model', value: 'haiku' })
  await ui.select({ key: 'tell', value: 'needed' })
  await ui.press({ key: 'send' })
  await clock.settle()
  expect(host.jobs[0]).toEqual(['run', '--when', 'every monday at 8am', '--model', 'haiku', '--quiet', '--here', '--name=about-backups', '--', 'check the backups'])
  await ui.unmount()
})

test('the form suggests a name, and the person has the last word', async ($, on) => {
  const { host, clock } = stage(on)
  await begin($, clock)
  await $.command.run(typed('check the backups'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const field = async () => (await ui.find({ key: 'name-0' }))?.props.value
  await clock.advance(10)
  expect(await field()).toBe('about-backups')
  // Another text gets another name, but only once the person pauses.
  await ui.input({ key: 'prompt-0', text: 'check the disk', kind: 'change' })
  await clock.advance(500)
  await ui.input({ key: 'prompt-0', text: 'check the disks', kind: 'change' })
  await clock.advance(1100)
  expect(await field()).toBe('about-disks')
  expect(host.asked.filter(a => a.op === 'name').map(a => a.prompt)).toEqual(['check the backups', 'check the disks'])
  // A name the person wrote stays, whatever they write after it.
  await ui.input({ key: 'name-0', text: 'Disk Space', kind: 'change' })
  await ui.input({ key: 'prompt-0', text: 'check the disks and the logs', kind: 'change' })
  await clock.advance(2000)
  expect(host.asked.filter(a => a.op === 'name')).toHaveLength(2)
  await ui.press({ key: 'send' })
  await clock.settle()
  expect(host.jobs[0]).toEqual(['run', '--when', 'now', '--name=Disk Space', '--', 'check the disks and the logs'])
  await ui.unmount()
})

test('without a suggestion the task still starts, and the service names it', async ($, on) => {
  const { host, clock } = stage(on, { isOld: true })
  await begin($, clock)
  await $.command.run(typed('check the backups'))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await clock.advance(10)
  expect((await ui.find({ key: 'name-0' }))?.props.value).toBe('')
  await ui.press({ key: 'send' })
  await clock.settle()
  expect(host.jobs[0]).toEqual(['run', '--when', 'now', '--', 'check the backups'])
  expect(host.toasts).toEqual([])
  await ui.unmount()
})

test('/ns move moves this session and says what stayed behind', async ($, on) => {
  const { host, clock } = stage(on)
  await begin($, clock)
  const answer = await $.command.run(typed('move run the tests'))
  expect(host.jobs[0]).toEqual(['move', 'this-session', '--message=run the tests'])
  expect(answer.text).toContain('api-1234')
  expect(answer.text).toContain('.env')
})

test('Claude can start tasks and move the session, which ends its turn', async ($, on) => {
  const { host, clock } = stage(on)
  on('tool.call', (_: unknown, e: unknown, next: any) => next(e))
  await begin($, clock)
  await $.tool.run({ tool: 'mcp__nightshift__start', prompt: '--odd prompt', when: 'daily', only_if_needed: true } as any)
  expect(host.jobs[0]).toEqual(['run', '--when', 'daily', '--quiet', '--', '--odd prompt'])
  const moved = (await $.tool.run({ tool: 'mcp__nightshift__move_session' } as any)) as { isEnd?: boolean }
  expect(moved.isEnd).toBe(true)
})

test('before setup the pane asks for a machine, and offline it says how old its news is', async ($, on) => {
  const { host, clock } = stage(on, { isSet: false })
  await begin($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'host' })).toBeDefined()
  host.isSet = true
  host.runs = [run({})]
  await clock.advance(130_000)
  expect(words(await ui.drawn())).toContain('Working')
  host.isUp = false
  await clock.advance(130_000)
  expect(words(await ui.drawn())).toContain('box is out of reach')
  await ui.unmount()
})

const KNOWN = {
  phase: 'ready', problem: '', at: (NOW - 7200) * 1000, asked: (NOW - 7200) * 1000, skew: 0, rev: 'r0', host: 'box', work: '/home/me/nightshift', isSignedIn: true, runs: [run({})], tasks: [task({})],
}

test('a session opened away from the network still shows what the last one knew', async ($, on) => {
  const { host, clock } = stage(on, { isUp: false }, { 'desk-2': KNOWN })
  await begin($, clock)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = words(await ui.drawn())
  expect(text).toContain('box is out of reach. This is how things were 2h ago')
  expect(text).toContain('weekly')
  host.isUp = true
  host.runs = [run({ state: 'done', ended: NOW - 60, summary: 'Finished overnight' })]
  await clock.advance(130_000)
  expect(host.toasts).toEqual(['✔ one finished: Finished overnight'])
  await ui.unmount()
})

test('what finished while no session was open is told when one opens', async ($, on) => {
  const { host, clock } = stage(on, { runs: [run({ state: 'done', ended: NOW - 60, summary: 'Finished overnight' })] }, { 'desk-2': KNOWN })
  await begin($, clock)
  expect(host.toasts).toEqual(['✔ one finished: Finished overnight'])
})
