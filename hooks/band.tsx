import type { EngineInterface, On } from 'claude-code'

import type { Desk, Run } from '../types'
import { answer, look, openPane, takeOver } from './desk'
import { ago, canAnswer, clip, gist, isFresh, markOf, MARKS, needsYou, span, hostNow, until } from './format'
import { getBusy, getConfirm, getDesk, getIsOpen, getMoved, getNow, getSeenAt, setConfirm } from './state'

type Part = { icon: string; color: string; name: string; text: string; run?: Run }

/** The one thing most worth the person's eye, or nothing. What needs them has a card of its own until they have seen it. */
function lead(known: Desk, seen: number, time: number, isAlways: boolean): Part | undefined {
  const working = known.runs.filter(run => run.state === 'working')
  const fresh = known.runs.filter(run => isFresh(run, seen, hostNow(known, time)))
  if (known.phase === 'offline') {
    if (!known.runs.some(needsYou) && !working.length && !isAlways) return undefined

    return { icon: '■', color: 'inactive', name: known.host || 'nightshift', text: `is out of reach. Last seen ${ago(span((time - known.at) / 1000))}` }
  }
  if (!known.isSignedIn) return { icon: '✻', color: 'warning', name: known.host, text: 'Claude is signed out there. /ns login' }
  if (fresh.length) return { ...markOf(fresh[0]!), name: fresh[0]!.name, text: gist(fresh[0]!) || 'finished', run: fresh[0]! }
  if (working.length) return { ...MARKS.working, name: working[0]!.name, text: `${gist(working[0]!)} · ${span(hostNow(known, time) - working[0]!.started)}`, run: working[0]! }
  const next = known.tasks.find(task => task.enabled && !task.archived && task.next)
  if (isAlways && next) return { icon: '○', color: 'inactive', name: next.name, text: until(next, known, time) }

  return undefined
}

/** Ready to send on the next press, for a few seconds. */
async function arm($: EngineInterface, id: string): Promise<void> {
  await setConfirm($, () => id)
  $.clock.after(6000, () => setConfirm($, old => (old === id ? '' : old)))
}

export function drawBand(on: On, mode: string): void {
  on('ui.render', { component: 'AbovePrompt' }, async ($: EngineInterface, e, next) => {
    const known = await getDesk($)
    const seen = await getSeenAt($)
    const time = (await getNow($)) || known.at
    const here = await getMoved($)
    const armed = await getConfirm($)
    const doing = await getBusy($)
    if (mode === 'off' || e.props.hasSurvey || e.props.view.agentId || (await getIsOpen($)) || !known.at) return next(e)
    const isReady = known.phase === 'ready' && known.isSignedIn
    const waiting = known.runs.filter(needsYou)
    const card = isReady && e.props.maxRows > 1 ? waiting.find(run => run.since > seen) : undefined
    const first = card ? undefined : lead(known, seen, time, mode === 'always')
    if (!first && !waiting.length) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const isRest = (run: Run) => run.id !== first?.run?.id && run.id !== card?.id
    const rest = !isReady ? [] : [
      { ...MARKS.blocked, n: waiting.filter(isRest).length, word: (n: number) => (n === 1 ? 'needs you' : 'need you') },
      { ...MARKS.done, n: known.runs.filter(run => isFresh(run, seen, hostNow(known, time)) && isRest(run)).length, word: () => 'new' },
      { ...MARKS.working, n: known.runs.filter(run => run.state === 'working' && isRest(run)).length, word: () => 'working' },
    ].filter(part => part.n > 0)
    const tail = rest.map(part => `${part.icon} ${part.n} ${part.word(part.n)}`)
    const counts = rest.map((part, i) => (
      <Box flexShrink={0}>
        <Text dimColor>
          <Text color={part.color}>{part.icon}</Text> {tail[i]!.slice(2)}
        </Text>
      </Box>
    ))
    const open = (
      <Box flexShrink={0}>
        <Button key="open" plain dimColor label="/ns" onPress={() => openPane($, { at: 'list' }, 'inbox')} />
      </Box>
    )

    if (card) {
      // A digit in an empty prompt presses these. A message can start with a digit too, so an answer takes a second press.
      const answers = canAnswer(card) ? card.choices.map(text => {
        const id = `band ${card.id} ${text}`
        const isArmed = armed === id

        return { key: `answer-${text}`, label: isArmed ? `press again to send: ${text}` : text, press: () => (isArmed ? answer($, card, text) : arm($, id)) }
      }) : []
      const buttons = [
        ...answers,
        card.state === 'untrusted' && e.surface === 'terminal'
          ? { key: 'trust', label: 'open that folder', press: () => takeOver($, ['trust', card.id]) }
          : { key: 'read', label: canAnswer(card) && card.choices.length ? 'read more' : 'open', press: () => openPane($, { at: 'run', id: card.id }) },
        { key: 'later', label: 'later', press: () => look($) },
      ]

      return (
        <Box flexDirection="column">
          <Text wrap="wrap" maxLines={Math.min(3, e.props.maxRows - 1)}>
            <Text color={MARKS.blocked.color}>{MARKS.blocked.icon}</Text> <Text bold>{card.name}</Text> {gist(card)}
          </Text>
          <Box columnGap={2} flexWrap="wrap" paddingLeft={2}>
            {doing !== ''
              ? <Text dimColor>{doing}…</Text>
              : buttons.map((button, i) => <Button key={button.key} plain hotkey={String(i + 1)} label={button.label} onPress={() => void button.press()} />)}
            {counts}
            {open}
          </Box>
        </Box>
      )
    }

    const isHere = first?.run !== undefined && first.run.name === here
    const name = first ? (isHere ? `${first.name} (moved from here)` : first.name) : ''
    const isNews = first?.run !== undefined && first.run.state !== 'working'
    const room = e.props.bodyColumns - tail.join('  ').length - name.length - (isNews ? 23 : 14)

    return (
      <Box gap={2}>
        {first && (
          <Box flexShrink={1}>
            <Text wrap="truncate-end">
              <Text color={first.color}>{first.icon}</Text> {name} <Text dimColor>{clip(first.text, Math.max(12, room))}</Text>
            </Text>
          </Box>
        )}
        {counts}
        {isNews && <Box flexShrink={0}><Button key="clear" plain dimColor label="clear" onPress={() => void look($)} /></Box>}
        {open}
      </Box>
    )
  })
}
