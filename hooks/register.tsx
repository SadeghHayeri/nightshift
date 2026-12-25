import type { EngineInterface, Register } from 'claude-code'

import type { Run, Tab, Task } from '../types'
import { drawBand } from './band'
import { ask, moveSession, openPane, Problem, readLog, refresh, said, setNotifications, suggestName, takeOver, tick, work } from './desk'
import type { Done } from './desk'
import { gist, needsYou, pastText, until } from './format'
import { bringBack, drawPane, receipt, setUp } from './pane'
import { getDesk, getIsOpen, getMoved, getView, setDraft, newDraft } from './state'

const USAGE = `/ns                      what needs you, what is new, what runs
/ns schedules            every schedule: how it is doing, pause, archive
/ns tasks                what ran once
/ns <what to do>         a new task, ready to start or schedule
/ns run <what to do>     start it right away
/ns move [what is next]  move this session there, with its project
/ns back <name>          bring a session and its work back
/ns <name>               one session or task
/ns open <name>          the live session, in this terminal
/ns setup <ssh host>     choose the machine, or update nightshift on it
/ns login                sign Claude in there`

const TASK_ACTIONS = ['run_now', 'pause', 'resume', 'archive', 'restore', 'delete']
const NAME = { type: 'string', description: 'The name of the session or task, as status lists it' }
const TOOLS = [
  {
    name: 'status',
    description: 'List the Claude Code sessions and scheduled tasks on the user\'s always-on machine (nightshift): what is working, finished, scheduled or waiting for the user.',
    inputSchema: { type: 'object', properties: {} },
    isReadOnly: true as const,
    searchHint: 'background sessions, scheduled tasks, always-on machine, raspberry pi, server',
  },
  {
    name: 'start',
    description: 'Start a Claude Code task on the user\'s always-on machine (nightshift), now or on a schedule. It runs there unattended, as a separate session that knows nothing of this conversation, so write a complete prompt: the goal, the paths, and what the report should say. A recurring task is shown its previous report.',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: { type: 'string', description: 'Everything the session needs to know to do the task' },
        name: { type: 'string', description: 'Two to four words that say what it is about, lowercase, with hyphens, such as blog-queue-check. Leave out how often it runs, and words like task or schedule.' },
        when: { type: 'string', description: 'Default: now. Or: in 2 hours, tomorrow 9:00, every day at 9:00, sundays 11:17, weekdays 18:00, every 6 hours, 2027-01-15 09:00, or a systemd calendar expression. In the user\'s time zone.' },
        project: { type: 'string', description: 'Default: none. "here" copies the current project over, uncommitted changes included, and works in it. Or the path of a folder that is already on that machine.' },
        model: { type: 'string', description: 'opus, sonnet, haiku or fable. Leave out for that machine\'s default.' },
        only_if_needed: { type: 'boolean', description: 'Tell the user only when they have to decide or do something, and not about other news. Routine results are never announced, so this is rarely needed.' },
        limit_minutes: { type: 'number', description: 'Stop it after this long' },
        replace: { type: 'boolean', description: 'Replace the scheduled task of the same name' },
      },
    },
    searchHint: 'schedule, cron, weekly, every day, run overnight, long job, background, while laptop sleeps',
  },
  {
    name: 'read',
    description: 'Read what a session on the user\'s always-on machine (nightshift) reported or is doing.',
    inputSchema: { type: 'object', required: ['name'], properties: { name: NAME } },
    isReadOnly: true as const,
    searchHint: 'report or log of a background session',
  },
  {
    name: 'control',
    description: 'Steer a session or scheduled task on the user\'s always-on machine (nightshift). For a session: stop, reply (needs text; continues a finished session or answers a waiting one), dismiss (what it asks for needs no answer), rename (needs text), remove. For a scheduled task: run_now, pause, resume, archive (stops it and keeps its history), restore, delete.',
    inputSchema: {
      type: 'object',
      required: ['name', 'action'],
      properties: { name: NAME, action: { type: 'string', enum: ['stop', 'reply', 'dismiss', 'rename', 'remove', ...TASK_ACTIONS] }, text: { type: 'string', description: 'The message, for reply, or the new name, for rename' } },
    },
    searchHint: 'stop, answer, pause or delete a background session or schedule',
  },
  {
    name: 'move_session',
    description: 'Move this conversation to the user\'s always-on machine (nightshift), with the project and its uncommitted changes, so that it goes on there while this computer sleeps. Only when the user asks for it. It ends the turn here: the copy there carries on.',
    inputSchema: { type: 'object', properties: { next_step: { type: 'string', description: 'What the moved session should do next. Default: continue.' } } },
    searchHint: 'move, hand off or continue this session on the server or raspberry pi',
  },
]

const line = (run: Run) => `- ${run.name}: ${needsYou(run) ? 'needs the user' : run.state}. ${gist(run)}${needsYou(run) && run.choices.length ? ` [${run.choices.join(' | ')}]` : ''} (${run.dir}${run.task ? `, from the schedule ${run.task}` : ''})`

async function statusText($: EngineInterface): Promise<string> {
  await refresh($)
  const known = await getDesk($)
  if (known.phase !== 'ready') throw new Problem(known.problem)
  const time = await $.clock.now()
  const tasks = known.tasks.map(task => {
    const last = task.recent[task.recent.length - 1]

    return `- ${task.name}: ${task.when} (${task.tz}), ${until(task, known, time)}.${last ? ` Last run: ${last.result}, ${pastText(last, known)}.` : ''} ${task.prompt.slice(0, 160)}`
  })

  return [`On ${known.host}${known.isSignedIn ? '' : ' (Claude is signed out there: the user has to run /ns login)'}`,
    'Sessions:', ...(known.runs.length ? known.runs.slice(0, 25).map(line) : ['none']), 'Scheduled:', ...(tasks.length ? tasks : ['none'])].join('\n')
}

async function serve($: EngineInterface, name: string, input: Record<string, unknown>): Promise<string> {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')
  if (name === 'status') return statusText($)
  if (name === 'read') {
    const a = await ask<{ run: Run; events: { who: string; text: string }[] }>($, 'log', { id: text('name'), limit: 40 })

    return `${line(a.run)}\n\n${a.events.map(event => `[${event.who}] ${event.text}`).join('\n').slice(-20_000)}`
  }
  if (name === 'control') {
    const action = text('action')
    const isTask = TASK_ACTIONS.includes(action)
    await (isTask
      ? ask($, 'task', { name: text('name'), action: action === 'run_now' ? 'run' : action })
      : ask($, 'session', { id: text('name'), action, text: text('text') }))
    await refresh($)

    return `Done: ${action} ${text('name')}`
  }
  const where = text('project')
  const flags = ['--when', text('when') || 'now', ...(text('name') ? ['--name', text('name')] : []), ...(text('model') ? ['--model', text('model')] : []),
    ...(where === 'here' ? ['--here'] : where && where !== 'none' ? ['--dir', where] : []), ...(input.only_if_needed === true ? ['--quiet'] : []),
    ...(typeof input.limit_minutes === 'number' ? ['--limit', String(Math.round(input.limit_minutes))] : []), ...(input.replace === true ? ['--replace'] : [])]
  const a = await work($, ['run', ...flags, '--', text('prompt')], () => undefined)
  await refresh($)

  return [...a.said, a.text].join('\n')
}

export const register: Register = (on, options) => {
  let turn: string | undefined
  setNotifications(options.notifications !== false)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    // A session without tools (--tools "") refuses these. The rest works without them.
    for (const spec of TOOLS) await $.tool.register(spec).catch(() => undefined)
    if (!e.isInteractive) return started
    await $.command.register({ name: 'nightshift', aliases: ['ns'], description: 'Claude Code tasks on your always-on machine: see, start, schedule, move this session', argumentHint: '[what to do | schedules | tasks | move | back <name>]', immediate: true })
      .catch(() => $.command.register({ name: 'nightshift', description: 'Claude Code tasks on your always-on machine', immediate: true }))
    $.clock.every(5000, () => tick($))
    $.clock.every(4000, async () => {
      const shown = await getView($)
      if (shown.at !== 'run' || !(await getIsOpen($))) return
      const run = (await getDesk($)).runs.find(one => one.id === shown.id)
      if (run?.state === 'working') await readLog($, run.id)
    })
    void tick($)

    return started
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) turn = e.turnId

    return next(e)
  })
  on('turn.complete', ($, e, next) => {
    if (e.turnId === turn) turn = undefined

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const name = await getMoved($)
    if (name && e.origin.kind === 'composer' && !e.text.startsWith('/')) {
      const run = (await getDesk($)).runs.find(one => one.name === name)
      if (run?.state === 'working') $.ui.toast(`This session also runs as ${name} on the other machine. What you type here stays here.`)
    }

    return next(e)
  })

  on('command.run', { command: 'nightshift' }, async ($, e) => {
    const [first = '', ...others] = e.args.trim().split(/\s+/)
    const rest = e.args.trim().slice(first.length).trim()
    const tell = (text: string) => ({ text, isTextDisplayOnly: true as const })
    const step = (text: string) => $.ui.status(text)
    try {
      if (!first) {
        await openPane($, { at: 'list' }, 'inbox')

        return {}
      }
      if (first === 'help') return tell(USAGE)
      if (!rest && (first === 'schedules' || first === 'tasks')) {
        await openPane($, { at: 'list' }, first as Tab)

        return {}
      }
      if (first === 'login') {
        await takeOver($, ['login'])

        return {}
      }
      if (first === 'setup') {
        if (!rest) {
          await openPane($)

          return {}
        }
        step(`Connecting to ${rest}`)

        return tell(await setUp($, rest))
      }
      if (first === 'move') {
        if (turn) await $.turn.abort({ turnId: turn }).catch(() => undefined)
        step('Moving this session')

        return tell(receipt(await moveSession($, rest, step)))
      }
      if (first === 'run' && rest) {
        step('Starting')
        const a: Done = await work($, ['run', '--', rest], step)
        await refresh($)

        return tell(a.run?.state === 'untrusted' ? `${a.run.name} is ready, and waits until you trust its folder there: /ns ${a.run.name}` : `Started ${a.run?.name}. You will hear when it finishes or needs you.`)
      }
      const known = await getDesk($)
      const find = (name: string) => known.runs.find(run => run.name === name) ?? known.runs.find(run => run.id === name)
      if (first === 'back' && others.length === 1) {
        step('Bringing it back')

        return tell(await bringBack($, rest))
      }
      if (first === 'open' && others.length === 1) {
        await takeOver($, ['open', rest])

        return {}
      }
      const run = others.length ? undefined : find(first)
      const task: Task | undefined = others.length ? undefined : known.tasks.find(one => one.name === first)
      if (task) await openPane($, { at: 'task', name: task.name })
      else if (run) await openPane($, { at: 'run', id: run.id })
      else if (known.phase === 'setup') await openPane($)
      else {
        await setDraft($, () => newDraft({ prompt: e.args.trim() }))
        await openPane($, { at: 'new' })
        await suggestName($, e.args.trim(), 0)
      }

      return {}
    } catch (error) {
      return tell(said(error))
    } finally {
      $.ui.status(undefined)
    }
  })

  on('tool.run', { tool: 'mcp__nightshift__move_session' }, async ($, e) => {
    try {
      const input = e as unknown as Record<string, unknown>
      const a = await moveSession($, typeof input.next_step === 'string' ? input.next_step : '', text => $.ui.status(text))

      return { result: receipt(a), isEnd: true }
    } catch (error) {
      return { deny: said(error) }
    } finally {
      $.ui.status(undefined)
    }
  })
  for (const { name } of TOOLS.filter(spec => spec.name !== 'move_session')) {
    on('tool.run', { tool: `mcp__nightshift__${name}` }, async ($, e) => {
      try {
        return { result: await serve($, name, e as unknown as Record<string, unknown>) }
      } catch (error) {
        return { deny: said(error) }
      }
    })
  }

  drawBand(on, String(options.band ?? 'auto'))
  drawPane(on)
}
