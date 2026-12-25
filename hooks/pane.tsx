import type { EngineInterface, On } from 'claude-code'

import type { Desk, Draft, Run, Task, View } from '../types'
import { act, ask, go, moveSession, PANE, preview, refresh, submit, takeOver, tick, typeWhen, work } from './desk'
import type { Done } from './desk'
import { age, ago, clip, date, gist, isActive, isFresh, MARKS, needsYou, pad, span, tidy, until, width } from './format'
import { getBusy, getConfirm, getDesk, getDraft, getLog, getNote, getNow, getSeenAt, getView, setBusy, setConfirm, setDraft, setIsOpen, setSeenAt, setView, newDraft } from './state'

const lasting = (text: string) => (text === 'now' ? '' : `for ${text}`)

type Place = { cols: number; isTerminal: boolean; time: number }

const PHRASES = 'now · in 2 hours · every day at 9:00 · sundays 11:17'

/** `name  detail…  age`, lined up in a terminal and loose elsewhere. */
function columns(name: string, detail: string, end: string, { cols, isTerminal }: Place, names: number) {
  if (!isTerminal) return { name, detail: detail && ` ${clip(detail, 90)}`, end: end && `  ${end}` }
  const room = Math.max(0, cols - 2 - names - 2 - 7)

  return { name: pad(clip(name, names), names), detail: `  ${pad(clip(detail, room), room)}`, end: end.padStart(7) }
}

const nameWidth = (known: Desk, cols: number) =>
  Math.min(Math.floor(cols * 0.42), Math.max(10, ...known.runs.map(run => width(run.name)), ...known.tasks.map(task => width(task.name))))

export function drawPane(on: On): void {
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($: EngineInterface, e) => {
    const { Box, Button, Input, Markdown, Progress, Select, Text } = $.ui.resolve(e)
    const known = await getDesk($)
    const shown = await getView($)
    const seen = await getSeenAt($)
    const doing = await getBusy($)
    const told = await getNote($)
    const asked = await getConfirm($)
    const place: Place = { cols: e.props.bodyColumns - 1, isTerminal: e.surface === 'terminal', time: (await getNow($)) || known.at }
    const names = nameWidth(known, place.cols)

    const key = (hotkey: string, label: string, onPress: () => unknown, isFirst = false) => (
      <Button key={`do-${label}`} plain hotkey={hotkey} label={label} {...(isFirst ? { autoFocus: true as const } : {})} onPress={() => void onPress()} />
    )
    const sure = (hotkey: string, label: string, question: string, onPress: () => unknown) =>
      asked === label ? key(hotkey, question, onPress) : key(hotkey, label, () => setConfirm($, () => label))
    const status = (
      <Box flexDirection="column" flexShrink={0}>
        {doing !== '' && <Progress label={clip(doing, place.cols - 4)} />}
        {doing === '' && told !== null && <Text color={told.isError ? 'error' : 'success'} wrap="wrap">{told.text}</Text>}
      </Box>
    )
    const heading = (text: string) => <Text bold>{text}</Text>

    const runRow = (run: Run, isFirst = false) => {
      const mark = MARKS[run.state]
      const c = columns(run.name, gist(run), age(run, known, place.time), place, names)

      return (
        <Button key={`run-${run.id}`} plain {...(isFirst ? { autoFocus: true as const } : {})} onPress={() => go($, { at: 'run', id: run.id })}>
          <Text color={mark.color}>{mark.icon}</Text> {c.name}
          <Text dimColor>{c.detail}{c.end}</Text>
        </Button>
      )
    }
    const taskRow = (task: Task, isFirst = false) => {
      const c = columns(task.name, task.error ? `last start failed: ${task.error}` : task.when, until(task, known, place.time), place, names)

      return (
        <Button key={`task-${task.name}`} plain {...(isFirst ? { autoFocus: true as const } : {})} onPress={() => go($, { at: 'task', name: task.name })}>
          <Text color={task.error ? 'error' : 'inactive'}>○</Text> {task.enabled ? c.name : <Text dimColor>{c.name}</Text>}
          <Text dimColor>{c.detail}{c.end}</Text>
        </Button>
      )
    }

    // ---------- first run

    if (known.phase === 'setup' || (known.phase === 'offline' && !known.at)) {
      return (
        <Box flexDirection="column" gap={1} paddingLeft={1}>
          {heading('Run Claude Code on a machine that stays on')}
          <Text wrap="wrap">
            Long and scheduled tasks run there while this computer sleeps. Any Linux machine you reach with ssh will do: a Raspberry Pi, a home server, a VPS.
          </Text>
          <Input key="host" label="ssh" placeholder="pi@raspberrypi.local, or a name in ~/.ssh/config" submitLabel="set up" autoFocus
            onSubmit={host => void act($, `Connecting to ${host}`, () => setUp($, host))} />
          {status}
          {known.phase === 'offline' && doing === '' && told === null && <Text color="error" wrap="wrap">{known.problem}</Text>}
        </Box>
      )
    }
    if (known.phase === 'loading') return <Box paddingLeft={1}><Progress label="Asking the host" /></Box>

    // ---------- one session

    const run = shown.at === 'run' ? known.runs.find(one => one.id === shown.id) : undefined
    if (shown.at === 'run' && run) {
      const heard = await getLog($)
      const events = heard.id === run.id ? heard.events : []
      const mark = MARKS[run.state]
      const isFull = shown.isFull === true
      const lastSaid = events.map(event => event.who).lastIndexOf('claude')
      const tools = events.slice(lastSaid + 1).filter(event => event.who === 'tool').slice(-6)
      const word = { working: 'working', blocked: 'needs you', untrusted: 'waits for you', done: 'finished', failed: 'failed', stopped: 'stopped' }[run.state]
      const canReply = run.state !== 'working' && run.state !== 'untrusted' && Boolean(run.session)
      const live = e.surface === 'terminal'

      return (
        <Box flexDirection="column" paddingLeft={1}>
          <Text wrap="truncate-end">
            <Text color={mark.color}>{mark.icon}</Text> <Text bold>{run.name}</Text> <Text dimColor>{word} {isActive(run) ? lasting(span(place.time / 1000 + known.skew - run.started)) : ago(age(run, known, place.time))}</Text>
          </Text>
          <Text dimColor wrap="truncate-middle">
            {`  ${known.host}:${tidy(run.dir)}${run.model ? ` · ${run.model}` : ''}${run.task ? ' · on a schedule' : ''}`}
          </Text>
          <Box flexDirection="column" overflowY="scroll" marginTop={1}>
            {run.state === 'untrusted' && (
              <Text wrap="wrap">
                {`Claude has never worked in ${tidy(run.dir)} on ${known.host}. Open it once, choose "Yes, I trust this folder", and type /exit. This task then starts by itself.`}
              </Text>
            )}
            {isFull
              ? events.map(event =>
                  event.who === 'claude' ? <Markdown text={event.text} />
                  : event.who === 'you' ? <Text backgroundColor="promptBorder" wrap="wrap">{`❯ ${event.text}`}</Text>
                  : <Text dimColor wrap="truncate-end">{`  ⎿ ${event.text}`}</Text>)
              : [
                  lastSaid >= 0 ? <Markdown text={events[lastSaid]!.text} /> : <Text dimColor wrap="wrap">{`❯ ${clip(run.prompt, 400)}`}</Text>,
                  ...tools.map(event => <Text dimColor wrap="truncate-end">{`  ⎿ ${event.text}`}</Text>),
                ]}
            {run.state === 'failed' && !events.length && <Text color="error" wrap="wrap">{run.summary}</Text>}
          </Box>
          {status}
          {canReply && (
            <Input key={`reply-${run.id}`} placeholder={needsYou(run) ? 'answer Claude' : 'ask for more'} submitLabel="send" {...(needsYou(run) ? { autoFocus: true as const } : {})}
              onSubmit={text => void act($, 'Sending', async () => {
                const { run: next } = await ask<{ run: Run }>($, 'session', { id: run.id, action: 'reply', text })
                await refresh($)
                await go($, { at: 'run', id: next.id })
              })} />
          )}
          <Box columnGap={2} flexWrap="wrap" flexShrink={0}>
            {key('q', 'back', () => go($, { at: 'list' }), !canReply || !needsYou(run))}
            {live && run.state === 'untrusted' && key('t', 'open that folder', () => act($, 'Waiting for the folder', () => takeOver($, ['trust', run.id])))}
            {live && run.state !== 'untrusted' && key('o', 'open live, ctrl+z returns', () => act($, 'In the live session', () => takeOver($, ['open', run.id])))}
            {events.length > 1 && key('a', isFull ? 'report only' : 'everything', () => setView($, () => ({ at: 'run' as const, id: run.id, isFull: !isFull })))}
            {isActive(run) && sure('s', 'stop', 'press again to stop it', () => act($, 'Stopping', async () => { await ask($, 'session', { id: run.id, action: 'stop' }) }))}
            {!isActive(run) && run.session && key('b', 'bring back', () => act($, 'Bringing it back', () => bringBack($, run.id)))}
            {!isActive(run) && sure('x', 'remove', 'press again to remove it', () => act($, 'Removing', async () => {
              await ask($, 'session', { id: run.id, action: 'remove' })
              await go($, { at: 'list' })
            }))}
          </Box>
        </Box>
      )
    }

    // ---------- one schedule

    const task = shown.at === 'task' ? known.tasks.find(one => one.name === shown.name) : undefined
    if (task) {
      const past = known.runs.filter(one => one.task === task.name)

      return (
        <Box flexDirection="column" paddingLeft={1}>
          <Text wrap="truncate-end">○ <Text bold>{task.name}</Text> <Text dimColor>{task.when}</Text></Text>
          <Text dimColor wrap="truncate-middle">{`  ${known.host}:${tidy(task.dir)}${task.model ? ` · ${task.model}` : ''}`}</Text>
          <Box flexDirection="column" overflowY="scroll" marginTop={1}>
            <Text>{task.enabled && task.next ? `Next: ${date(task.next)}, ${until(task, known, place.time)}` : 'Paused'}</Text>
            {task.quiet && <Text dimColor wrap="wrap">Tells you only if something needs you</Text>}
            {task.error && <Text color="error" wrap="wrap">{`The last start failed: ${task.error}`}</Text>}
            <Text dimColor wrap="wrap">{`❯ ${task.prompt}`}</Text>
            {past.length > 0 && <Box marginTop={1}>{heading('Runs')}</Box>}
            {past.map(one => runRow(one))}
          </Box>
          {status}
          <Box columnGap={2} flexWrap="wrap" flexShrink={0}>
            {key('q', 'back', () => go($, { at: 'list' }), true)}
            {key('g', 'run now', () => act($, 'Starting', async () => {
              const { run: made } = await ask<{ run: Run }>($, 'task', { name: task.name, action: 'run' })
              await refresh($)
              await go($, { at: 'run', id: made.id })
            }))}
            {key('p', task.enabled ? 'pause' : 'resume', () => act($, 'Saving', async () => { await ask($, 'task', { name: task.name, action: task.enabled ? 'pause' : 'resume' }) }))}
            {key('e', 'edit', async () => {
              await setDraft($, () => newDraft({ prompt: task.prompt, when: task.when, where: task.dir === known.work ? '' : task.dir, model: task.model, isQuiet: task.quiet, editing: task.name }))
              await go($, { at: 'new' })
              await preview($, task.when)
            })}
            {sure('x', 'delete', 'press again to delete it', () => act($, 'Deleting', async () => {
              await ask($, 'task', { name: task.name, action: 'delete' })
              await go($, { at: 'list' })
            }))}
          </Box>
        </Box>
      )
    }

    // ---------- a new task

    if (shown.at === 'new') {
      const d = await getDraft($)
      const set = (part: Partial<Draft>) => setDraft($, old => ({ ...old, ...part }))
      const isNow = !d.when.trim() || d.when.trim().toLowerCase() === 'now'
      const verb = d.editing ? 'Save' : isNow ? 'Start' : 'Schedule'
      const send = () => act($, isNow ? 'Starting' : 'Saving', () => submit($))
      const cwd = await $.session.root()
      const folders = [...new Set([...known.tasks.map(one => one.dir), ...known.runs.map(one => one.dir), d.where])].filter(dir => dir && dir !== 'here' && dir !== known.work)

      return (
        <Box flexDirection="column" gap={1} paddingLeft={1}>
          {heading(d.editing ? `Change ${d.editing}` : `New task on ${known.host}`)}
          <Input key={`prompt-${d.round}`} rows={3} placeholder="What should Claude do?" value={d.first.prompt} submitLabel={verb.toLowerCase()} autoFocus
            onInput={prompt => void set({ prompt })} onSubmit={prompt => void set({ prompt }).then(send)} />
          <Box flexDirection="column">
            <Input key={`when-${d.round}`} label="When" placeholder={PHRASES} value={d.first.when} submitLabel={verb.toLowerCase()}
              onInput={when => void typeWhen($, when)} onSubmit={when => void set({ when }).then(send)} />
            <Text dimColor wrap="wrap">{`      ${d.preview || PHRASES}`}</Text>
          </Box>
          <Box flexDirection="column">
            <Select key="where" label="Folder" value={d.where} onSelect={where => void set({ where })}
              options={[
                { value: '', label: 'no project' },
                ...(/^\/(home|Users)\/[^/]+\/./.test(cwd) ? [{ value: 'here', label: `this project, copied over (${tidy(cwd)})` }] : []),
                ...folders.map(dir => ({ value: dir, label: `${known.host}:${tidy(dir)}` })),
              ]} />
            <Select key="model" label="Model" value={d.model} onSelect={model => void set({ model })}
              options={[{ value: '', label: `${known.host}'s default` }, ...['opus', 'sonnet', 'haiku', 'fable'].map(value => ({ value, label: value }))]} />
            {!isNow && <Select key="tell" label="Tell me" value={d.isQuiet ? 'needed' : 'always'} onSelect={value => void set({ isQuiet: value === 'needed' })}
              options={[{ value: 'always', label: 'when it finishes' }, { value: 'needed', label: 'only if something needs me' }]} />}
          </Box>
          {status}
          <Box gap={2}>
            <Button key="send" variant="primary" label={verb} onPress={() => void send()} />
            <Button key="cancel" label="Cancel" onPress={() => void go($, d.editing ? { at: 'task', name: d.editing } : { at: 'list' })} />
          </Box>
        </Box>
      )
    }

    // ---------- everything

    const waiting = known.runs.filter(needsYou)
    const working = known.runs.filter(one => one.state === 'working')
    const fresh = known.runs.filter(one => isFresh(one, seen))
    const older = known.runs.filter(one => !isActive(one) && !isFresh(one, seen))
    const isAll = shown.at === 'list' && shown.isAll === true
    const groups = [
      { title: 'Needs you', rows: waiting.map(one => (isFirst: boolean) => runRow(one, isFirst)) },
      { title: 'Finished since you last looked', rows: fresh.map(one => (isFirst: boolean) => runRow(one, isFirst)) },
      { title: 'Working', rows: working.map(one => (isFirst: boolean) => runRow(one, isFirst)) },
      { title: 'Scheduled', rows: known.tasks.map(one => (isFirst: boolean) => taskRow(one, isFirst)) },
      { title: 'Earlier', rows: older.slice(0, isAll ? undefined : 6).map(one => (isFirst: boolean) => runRow(one, isFirst)) },
    ].filter(group => group.rows.length > 0)

    return (
      <Box flexDirection="column" paddingLeft={1}>
        <Text dimColor>{known.host}</Text>
        <Box flexDirection="column" overflowY="scroll" marginTop={1}>
          {known.phase === 'offline' && (
            <Text color="warning" wrap="wrap">{`${known.host} is out of reach. This is how things were ${ago(span((place.time - known.at) / 1000))}.`}</Text>
          )}
          {!known.isSignedIn && <Text color="warning" wrap="wrap">{`Claude is signed out on ${known.host}, so nothing can start.`}</Text>}
          {groups.length === 0 && (
            <Text wrap="wrap">{`Nothing runs on ${known.host} yet. Start a task, or move this session there and close the lid.`}</Text>
          )}
          {groups.map((group, i) => (
            <Box flexDirection="column" marginTop={i ? 1 : 0}>
              {heading(group.title)}
              {group.rows.map((row, j) => row(i === 0 && j === 0))}
            </Box>
          ))}
          {older.length > 6 && <Button key="all" plain dimColor label={isAll ? 'show fewer' : `${older.length - 6} more`} onPress={() => void setView($, () => ({ at: 'list' as const, isAll: !isAll }))} />}
        </Box>
        <Box marginTop={1} flexDirection="column" flexShrink={0}>
          {status}
          <Box columnGap={2} flexWrap="wrap">
            {key('n', 'new task', async () => { await setDraft($, () => newDraft()); await go($, { at: 'new' }) })}
            {sure('m', 'move this session there', 'press again to move it', () => act($, 'Moving this session', async () => receipt(await moveSession($, '', text => setBusy($, () => text)))))}
            {!known.isSignedIn && place.isTerminal && key('l', 'sign in', () => act($, 'Signing in', () => takeOver($, ['login'])))}
            {key('r', 'refresh', () => act($, 'Asking', () => refresh($)))}
          </Box>
        </Box>
      </Box>
    )
  })

  // Esc goes back one step, and closes the list.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    if (e.origin.kind === 'person' && (await getView($)).at !== 'list') {
      await go($, { at: 'list' })
      void $.ui.open({ id: PANE, title: 'nightshift', focus: true, closeOnEscape: true, rows: 22, columns: 72 })

      return { value: undefined }
    }
    await setIsOpen($, () => false)
    const known = await getDesk($)
    if (known.runs.length) await setSeenAt($, () => known.at / 1000 + known.skew)
    await $.store.set('seenAt', known.at / 1000 + known.skew)

    return next(e)
  })
}

export async function setUp($: EngineInterface, host: string): Promise<string> {
  const a = await work($, ['setup', host.trim()], text => setBusy($, () => text))
  await $.store.delete('desk')
  await tick($)

  return a.login ? a.text : `${a.text} Claude is not signed in there yet: /ns login`
}

export async function bringBack($: EngineInterface, name: string): Promise<string> {
  const a = await work($, ['back', name], text => setBusy($, () => text))

  return a.text
}

/** What to say after a move: where it went, and what stayed. */
export function receipt(a: Done & { said: string[] }): string {
  const left = a.said.filter(line => /^(Not copied|No files|The copy there|The remote's)/.test(line))
  const start = a.run?.state === 'untrusted'
    ? `This session is on its way as ${a.run.name}, and waits until you trust its folder there: /ns ${a.run.name}`
    : `This session now runs there as ${a.run?.name ?? 'a copy'}, and picks up where it left off.`

  return [start, ...left, 'Here it stays as it was. Stop using it, or the two will drift apart.'].join('\n')
}
