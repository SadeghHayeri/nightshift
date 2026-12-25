import type { EngineInterface, On, RenderChildren } from 'claude-code'

import type { Desk, Draft, Past, Run, Tab, Task } from '../types'
import { act, ask, forget, go, moveSession, PANE, preview, refresh, submit, takeOver, tick, typePrompt, typeWhen, work } from './desk'
import type { Done } from './desk'
import { age, ago, canAnswer, clip, count, date, gist, hostNow, isActive, isFresh, isSingle, markOf, MARKS, needsYou, pad, pastText, span, tidy, trouble, until, width } from './format'
import { getBusy, getConfirm, getDesk, getDraft, getLog, getNote, getNow, getSeenAt, getTab, getView, setBusy, setConfirm, setDraft, setIsOpen, setSeenAt, setTab, setView, newDraft } from './state'

const lasting = (text: string) => (text === 'now' ? '' : `for ${text}`)

type Place = { cols: number; isTerminal: boolean; time: number }

const TABS: { tab: Tab; hotkey: string; label: string }[] = [
  { tab: 'inbox', hotkey: 'i', label: 'inbox' },
  { tab: 'schedules', hotkey: 's', label: 'schedules' },
  { tab: 'tasks', hotkey: 't', label: 'tasks' },
]
const MODELS = ['opus', 'sonnet', 'haiku', 'fable']
const RECENT = 8

const PHRASES = 'now · in 2 hours · every day at 9:00 · sundays 11:17'

/** `name  detail…  age`, lined up in a terminal and loose elsewhere. */
function columns(name: string, detail: string, end: string, { cols, isTerminal }: Place, names: number) {
  if (!isTerminal) return { name, detail: detail && ` ${clip(detail, 90)}`, end: end && `  ${end}` }
  const room = Math.max(0, cols - 2 - names - 2 - 7)

  return { name: pad(clip(name, names), names), detail: `  ${pad(clip(detail, room), room)}`, end: end.padStart(7) }
}

const nameWidth = (known: Desk, cols: number) =>
  Math.min(Math.floor(cols * 0.42), Math.max(10, ...known.runs.map(run => width(run.name)), ...known.tasks.map(task => width(task.name))))

/** The same row can be in two lists. Its key names the list, or the cursor would look for it in the one that is going away. */
const rowKey = (tab: Tab, of: Run | Task) => `${tab}-${'started' in of ? `run-${of.id}` : `task-${of.name}`}`

/** Where the cursor starts in a session: in the reply only if writing one is the way to answer. Keys do nothing else there. */
const startOf = (run: Run) => (needsYou(run) && canAnswer(run) && !run.choices.length ? `reply-${run.id}` : 'do-back')

const markOfPast = (past: Past) => (past.level === 'action' && past.result !== 'skipped' ? MARKS.blocked : MARKS[past.result])

export function drawPane(on: On): void {
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($: EngineInterface, e) => {
    const { Box, Button, Input, Markdown, Progress, Select, Text } = $.ui.resolve(e)
    const known = await getDesk($)
    const shown = await getView($)
    const tab = await getTab($)
    const seen = await getSeenAt($)
    const doing = await getBusy($)
    const told = await getNote($)
    const asked = await getConfirm($)
    const place: Place = { cols: e.props.bodyColumns - 1, isTerminal: e.surface === 'terminal', time: (await getNow($)) || known.at }
    const names = nameWidth(known, place.cols)
    const isNews = (run: Run) => isFresh(run, seen, hostNow(known, place.time))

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
      const mark = markOf(run)
      const c = columns(run.name, gist(run), age(run, known, place.time), place, names)

      return (
        <Button key={rowKey(tab, run)} plain {...(isFirst ? { autoFocus: true as const } : {})} onPress={() => go($, { at: 'run', id: run.id }, startOf(run))}>
          <Text color={mark.color}>{mark.icon}</Text> {c.name}
          <Text dimColor>{c.detail}{c.end}</Text>
        </Button>
      )
    }
    /** One line in the inbox. Under schedules a second one says when it runs and how its latest runs went, the newest at the right. */
    const taskRow = (task: Task, isFirst = false, isBrief = false) => {
      const run = known.runs.find(one => one.task === task.name && (needsYou(one) || one.state === 'working'))
      const wrong = trouble(task)
      const isOff = !task.enabled || task.archived === true
      const mark = isOff ? MARKS.stopped : run ? markOf(run) : { icon: '○', color: wrong ? 'warning' : 'inactive' }
      const end = until(task, known, place.time)
      const c = isBrief ? columns(task.name, wrong || task.when, end, place, names) : columns(task.name, '', end, place, Math.max(10, place.cols - 9))
      const recent = task.recent.slice(-RECENT)
      const room = place.cols - 4 - recent.length
      const detail = wrong ? `${wrong} · ${task.when}` : task.when
      const button = (
        <Button key={rowKey(tab, task)} plain {...(isFirst ? { autoFocus: true as const } : {})} onPress={() => go($, { at: 'task', name: task.name }, 'do-back')}>
          <Text color={mark.color}>{mark.icon}</Text> {isOff ? <Text dimColor>{c.name}</Text> : c.name}
          <Text dimColor>{isBrief || !place.isTerminal ? c.detail : ''}{c.end}</Text>
        </Button>
      )
      if (isBrief) return button

      return (
        <Box flexDirection="column">
          {button}
          <Text wrap="truncate-end">
            {'  '}<Text {...(wrong && !isOff ? { color: 'warning' as const } : { dimColor: true })}>{place.isTerminal ? pad(clip(detail, room), room) : `${detail}  `}</Text>{'  '}
            {recent.map(past => <Text color={markOfPast(past).color}>{markOfPast(past).icon}</Text>)}
          </Text>
        </Box>
      )
    }
    /** The question, and the ways to answer it from here. The first one on the screen has the digits. */
    const answers = (run: Run, isFirst: boolean) => (
      <Box columnGap={2} flexWrap="wrap" paddingLeft={2} flexShrink={0}>
        {canAnswer(run) && run.choices.map((text, i) => (
          <Button key={`answer-${run.id}-${text}`} plain {...(isFirst ? { hotkey: String(i + 1) } : {})} label={text}
            onPress={() => void act($, 'Sending', async () => { await ask($, 'session', { id: run.id, action: 'reply', text }) })} />
        ))}
        {run.state !== 'untrusted' && (
          <Button key={`dismiss-${run.id}`} plain {...(isFirst ? { hotkey: 'd' } : {})} label="dismiss"
            onPress={() => void act($, 'Saving', async () => { await ask($, 'session', { id: run.id, action: 'dismiss' }) })} />
        )}
      </Box>
    )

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
      const mark = markOf(run)
      const isFull = shown.isFull === true
      const lastSaid = events.map(event => event.who).lastIndexOf('claude')
      const tools = events.slice(lastSaid + 1).filter(event => event.who === 'tool').slice(-6)
      const word = needsYou(run) ? 'needs you' : { working: 'working', blocked: 'waits', untrusted: 'waits', done: 'finished', failed: 'failed', stopped: 'stopped' }[run.state]
      const canReply = canAnswer(run)
      const back = () => (shown.isFromTask && run.task ? go($, { at: 'task', name: run.task }, `past-${run.id}`) : go($, { at: 'list' }, rowKey(tab, run)))
      const live = e.surface === 'terminal'

      return (
        <Box flexDirection="column" paddingLeft={1}>
          <Text wrap="truncate-end">
            <Text color={mark.color}>{mark.icon}</Text> <Text bold>{run.name}</Text> <Text dimColor>{word} {isActive(run) ? lasting(span(hostNow(known, place.time) - run.started)) : ago(age(run, known, place.time))}</Text>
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
          {needsYou(run) && run.state !== 'untrusted' && (
            <Box flexDirection="column" flexShrink={0} marginTop={1}>
              <Text wrap="wrap"><Text color={mark.color}>{mark.icon}</Text> <Text bold>{gist(run)}</Text></Text>
              {answers(run, true)}
            </Box>
          )}
          {status}
          {canReply && (
            <Input key={`reply-${run.id}`} placeholder={needsYou(run) ? 'answer Claude' : 'ask for more'} submitLabel="send" {...(needsYou(run) && !run.choices.length ? { autoFocus: true as const } : {})}
              onSubmit={text => void act($, 'Sending', async () => {
                const { run: next } = await ask<{ run: Run }>($, 'session', { id: run.id, action: 'reply', text })
                await refresh($)
                await go($, { at: 'run', id: next.id })
              })} />
          )}
          <Box columnGap={2} flexWrap="wrap" flexShrink={0}>
            {key('q', 'back', back, !canReply || !needsYou(run) || run.choices.length > 0)}
            {live && run.state === 'untrusted' && key('t', 'open that folder', () => act($, 'Waiting for the folder', () => takeOver($, ['trust', run.id])))}
            {live && run.state !== 'untrusted' && key('o', 'open live, ctrl+z returns', () => act($, 'In the live session', () => takeOver($, ['open', run.id])))}
            {events.length > 1 && key('a', isFull ? 'report only' : 'everything', () => setView($, () => ({ at: 'run' as const, id: run.id, isFull: !isFull, ...(shown.isFromTask ? { isFromTask: true } : {}) })))}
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
      const isArchived = task.archived === true
      const save = (action: string) => act($, 'Saving', async () => { await ask($, 'task', { name: task.name, action }) })
      const limits = task.limits.minutes ? ` · at most ${count(task.limits.minutes, 'minute')}` : ''
      const pastRow = (past: Past) => {
        const mark = markOfPast(past)
        const text = [<Text color={mark.color}>{mark.icon}</Text>, ` ${date(past.at)}  `, <Text dimColor>{past.id ? clip(pastText(past, known), Math.max(20, place.cols - 20)) : pastText(past, known)}</Text>]
        const { id } = past

        return id && known.runs.some(one => one.id === id)
          ? <Button key={`past-${id}`} plain onPress={() => go($, { at: 'run', id, isFromTask: true }, 'do-back')}>{text}</Button>
          : <Text wrap="wrap">{text}</Text>
      }

      return (
        <Box flexDirection="column" paddingLeft={1}>
          <Text wrap="truncate-end">○ <Text bold>{task.name}</Text> <Text dimColor>{task.when}</Text></Text>
          <Text dimColor wrap="truncate-middle">{`  ${known.host}:${tidy(task.dir)}${task.model ? ` · ${task.model}` : ''}${limits}`}</Text>
          <Box flexDirection="column" overflowY="scroll" marginTop={1}>
            <Text>{isArchived ? 'Archived: it does not run' : task.enabled && task.next ? `Next: ${date(task.next)}, ${until(task, known, place.time)}` : 'Paused'}</Text>
            {task.quiet && <Text dimColor wrap="wrap">Tells you only if it needs you</Text>}
            {task.error && <Text color="error" wrap="wrap">{`The last start failed: ${task.error}`}</Text>}
            <Text dimColor wrap="wrap" maxLines={4}>{`❯ ${task.prompt}`}</Text>
            {task.recent.length > 0 && <Box marginTop={1}>{heading('Latest runs')}</Box>}
            {[...task.recent].reverse().map(pastRow)}
          </Box>
          {status}
          <Box columnGap={2} flexWrap="wrap" flexShrink={0}>
            {key('q', 'back', () => go($, { at: 'list' }, rowKey(tab, task)), true)}
            {!isArchived && key('g', 'run now', () => act($, 'Starting', async () => {
              const { run: made } = await ask<{ run: Run }>($, 'task', { name: task.name, action: 'run' })
              await refresh($)
              await go($, { at: 'run', id: made.id, isFromTask: true })
            }))}
            {!isArchived && key('p', task.enabled ? 'pause' : 'resume', () => save(task.enabled ? 'pause' : 'resume'))}
            {!isArchived && key('e', 'edit', async () => {
              await setDraft($, () => newDraft({ prompt: task.prompt, when: task.when, where: task.dir === known.work ? '' : task.dir, model: task.model, isQuiet: task.quiet, editing: task.name }))
              await go($, { at: 'new' })
              await preview($, task.when)
            })}
            {key('a', isArchived ? 'restore' : 'archive', () => save(isArchived ? 'restore' : 'archive'))}
            {isArchived && sure('x', 'delete', 'press again to delete it for good', () => act($, 'Deleting', async () => {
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
            onInput={prompt => void typePrompt($, prompt)} onSubmit={prompt => void set({ prompt }).then(send)} />
          {!d.editing && (
            <Input key={`name-${d.round}`} label="Name" placeholder={d.isNamed ? 'chosen for you if you leave it empty' : 'suggested from what you write'} value={d.first.name}
              submitLabel={verb.toLowerCase()} onInput={name => void set({ name, isNamed: true })} onSubmit={name => void set({ name }).then(send)} />
          )}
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
              options={[{ value: '', label: `${known.host}'s default` }, ...[...new Set([...MODELS, d.model])].filter(Boolean).map(value => ({ value, label: value }))]} />
            {!isNow && <Select key="tell" label="Tell me" value={d.isQuiet ? 'needed' : 'always'} onSelect={value => void set({ isQuiet: value === 'needed' })}
              options={[{ value: 'always', label: 'news, and when it needs me' }, { value: 'needed', label: 'only when it needs me' }]} />}
          </Box>
          {status}
          <Box gap={2}>
            <Button key="send" variant="primary" label={verb} onPress={() => void send()} />
            <Button key="cancel" label="Cancel" onPress={() => void go($, d.editing ? { at: 'task', name: d.editing } : { at: 'list' })} />
          </Box>
        </Box>
      )
    }

    // ---------- the three lists

    const waiting = known.runs.filter(needsYou)
    const working = known.runs.filter(one => one.state === 'working')
    const news = known.runs.filter(isNews)
    const current = known.tasks.filter(one => !one.archived)
    const archived = known.tasks.filter(one => one.archived)
    const single = known.runs.filter(one => isSingle(one, known))
    const isAll = shown.at === 'list' && shown.isAll === true
    type Row = { of: Run | Task; draw: (isFirst: boolean) => RenderChildren }
    const rows = (runs: Run[]): Row[] => runs.map(one => ({ of: one, draw: isFirst => runRow(one, isFirst) }))
    const plans = (tasks: Task[], isBrief = false): Row[] => tasks.map(one => ({ of: one, draw: isFirst => taskRow(one, isFirst, isBrief) }))
    const more = (label: string) => <Button key="all" plain dimColor hotkey="a" label={label} onPress={() => void setView($, () => ({ at: 'list' as const, isAll: !isAll }))} />

    const cards: Row[] = waiting.map((one, i) => ({ of: one, draw: isFirst => (
      <Box flexDirection="column" marginTop={i ? 1 : 0}>
        <Button key={rowKey(tab, one)} plain {...(isFirst ? { autoFocus: true as const } : {})} onPress={() => go($, { at: 'run', id: one.id }, startOf(one))}>
          <Text color={MARKS.blocked.color}>{MARKS.blocked.icon}</Text> {one.name} <Text dimColor>{ago(span(hostNow(known, place.time) - one.since))}</Text>
        </Button>
        <Box paddingLeft={2}><Text wrap="wrap" maxLines={3}>{gist(one)}</Text></Box>
        {answers(one, i === 0)}
      </Box>
    ) }))
    const earlier = single.filter(one => !isActive(one))
    const lists: Record<Tab, { groups: { title: string; rows: Row[] }[]; empty: string; foot?: RenderChildren }> = {
      inbox: {
        groups: [
          { title: 'Needs you', rows: cards },
          { title: 'New', rows: rows(news) },
          { title: 'Working', rows: rows(working) },
          { title: 'Next', rows: plans(current.filter(one => one.enabled && one.next).slice(0, 3), true) },
        ],
        empty: known.runs.length || known.tasks.length ? 'All quiet: nothing needs you, and nothing is running.' : `Nothing runs on ${known.host} yet. Start a task, or move this session there and close the lid.`,
      },
      schedules: {
        groups: [{ title: '', rows: plans(current.filter(one => !one.once)) }, { title: 'Archived', rows: isAll ? plans(archived) : [] }],
        empty: archived.length ? 'No schedule is in use.' : 'No schedules yet. A new task becomes one when you give it a time that comes back, such as "sundays 11:17".',
        foot: archived.length > 0 && more(isAll ? 'hide archived' : `${archived.length} archived`),
      },
      tasks: {
        groups: [
          { title: 'Coming up', rows: plans(current.filter(one => one.once), true) },
          { title: 'Running', rows: rows(single.filter(isActive)) },
          { title: 'Earlier', rows: rows(earlier.slice(0, isAll ? undefined : 12)) },
        ],
        empty: 'No tasks yet. These are the ones that run once; what comes back is under schedules.',
        foot: earlier.length > 12 && more(isAll ? 'show fewer' : `${earlier.length - 12} more`),
      },
    }
    const list = lists[tab]
    const filled = (one: Tab) => lists[one].groups.filter(group => group.rows.length > 0)
    const groups = filled(tab)
    const numbers: Record<Tab, number> = { inbox: waiting.length + news.length, schedules: current.filter(one => !one.once).length, tasks: 0 }

    return (
      <Box flexDirection="column" paddingLeft={1}>
        <Box columnGap={3} flexWrap="wrap" flexShrink={0}>
          {TABS.map(one => {
            const label = `${one.label}${numbers[one.tab] ? ` ${numbers[one.tab]}` : ''}`
            const first = filled(one.tab)[0]?.rows[0]?.of
            const press = async () => {
              if (one.tab === tab) return
              await setTab($, () => one.tab)
              await go($, { at: 'list' }, first ? rowKey(one.tab, first) : 'do-new task')
            }

            return <Button key={`tab-${one.tab}`} plain hotkey={one.hotkey} label={label} onPress={press}>{one.tab === tab ? <Text bold underline>{label}</Text> : label}</Button>
          })}
          <Text dimColor>{known.host}</Text>
        </Box>
        <Box flexDirection="column" overflowY="scroll" marginTop={1}>
          {known.phase === 'offline' && (
            <Text color="warning" wrap="wrap">{`${known.host} is out of reach. This is how things were ${ago(span((place.time - known.at) / 1000))}.`}</Text>
          )}
          {!known.isSignedIn && <Text color="warning" wrap="wrap">{`Claude is signed out on ${known.host}, so nothing can start.`}</Text>}
          {groups.length === 0 && <Text dimColor wrap="wrap">{list.empty}</Text>}
          {groups.map((group, i) => (
            <Box flexDirection="column" marginTop={i ? 1 : 0}>
              {group.title !== '' && heading(group.title)}
              {group.rows.map((row, j) => row.draw(i === 0 && j === 0))}
            </Box>
          ))}
          {list.foot ? <Box marginTop={groups.length ? 1 : 0}>{list.foot}</Box> : null}
        </Box>
        <Box marginTop={1} flexDirection="column" flexShrink={0}>
          {status}
          <Box columnGap={2} flexWrap="wrap">
            {key('n', 'new task', async () => { await setDraft($, () => newDraft()); await go($, { at: 'new' }) }, groups.length === 0)}
            {sure('m', 'move this session there', 'press again to move it', () => act($, 'Moving this session', async () => receipt(await moveSession($, '', text => setBusy($, () => text)))))}
            {!known.isSignedIn && place.isTerminal && key('l', 'sign in', () => act($, 'Signing in', () => takeOver($, ['login'])))}
            {key('r', 'refresh', () => act($, 'Asking', () => refresh($)))}
            {key('q', 'close', () => $.ui.close({ id: PANE }))}
          </Box>
        </Box>
      </Box>
    )
  })

  // Esc goes back one step, and closes the list.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    const shown = await getView($)
    if (e.origin.kind === 'person' && shown.at !== 'list') {
      const run = shown.at === 'run' && shown.isFromTask ? (await getDesk($)).runs.find(one => one.id === shown.id) : undefined
      await go($, run?.task ? { at: 'task', name: run.task } : { at: 'list' })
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
  await forget($)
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
