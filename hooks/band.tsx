import type { EngineInterface, On } from 'claude-code'

import type { Desk, Run } from '../types'
import { openPane } from './desk'
import { ago, clip, gist, isFresh, MARKS, needsYou, span, hostNow, until } from './format'
import { getDesk, getIsOpen, getMoved, getNow, getSeenAt } from './state'

type Part = { icon: string; color: string; name: string; text: string; run?: Run }

/** The one thing most worth the person's eye, or nothing. */
function lead(known: Desk, seen: number, time: number, isAlways: boolean): Part | undefined {
  const waiting = known.runs.filter(needsYou)
  const working = known.runs.filter(run => run.state === 'working')
  const fresh = known.runs.filter(run => isFresh(run, seen))
  if (known.phase === 'offline') {
    if (!waiting.length && !working.length && !isAlways) return undefined

    return { icon: '■', color: 'inactive', name: known.host || 'nightshift', text: `is out of reach. Last seen ${ago(span((time - known.at) / 1000))}` }
  }
  if (!known.isSignedIn) return { icon: '✻', color: 'warning', name: known.host, text: 'Claude is signed out there. /ns login' }
  if (waiting.length) return { ...MARKS.blocked, name: waiting[0]!.name, text: `needs you: ${gist(waiting[0]!)}`, run: waiting[0]! }
  if (fresh.length) return { ...MARKS[fresh[0]!.state], name: fresh[0]!.name, text: gist(fresh[0]!) || 'finished', run: fresh[0]! }
  if (working.length) return { ...MARKS.working, name: working[0]!.name, text: `${gist(working[0]!)} · ${span(hostNow(known, time) - working[0]!.started)}`, run: working[0]! }
  const next = known.tasks.find(task => task.enabled && task.next)
  if (isAlways && next) return { icon: '○', color: 'inactive', name: next.name, text: until(next, known, time) }

  return undefined
}

export function drawBand(on: On, mode: string): void {
  on('ui.render', { component: 'AbovePrompt' }, async ($: EngineInterface, e, next) => {
    const known = await getDesk($)
    const seen = await getSeenAt($)
    const time = (await getNow($)) || known.at
    const here = await getMoved($)
    if (mode === 'off' || e.props.hasSurvey || e.props.view.agentId || (await getIsOpen($)) || !known.at) return next(e)
    const first = lead(known, seen, time, mode === 'always')
    if (!first) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const isLead = (run: Run) => run.id === first.run?.id
    const rest = known.phase === 'offline' ? [] : [
      { ...MARKS.blocked, n: known.runs.filter(run => needsYou(run) && !isLead(run)).length, word: (n: number) => (n === 1 ? 'needs you' : 'need you') },
      { ...MARKS.done, n: known.runs.filter(run => isFresh(run, seen) && !isLead(run)).length, word: () => 'finished' },
      { ...MARKS.working, n: known.runs.filter(run => run.state === 'working' && !isLead(run)).length, word: () => 'working' },
    ].filter(part => part.n > 0)
    const tail = rest.map(part => `${part.icon} ${part.n} ${part.word(part.n)}`)
    const isHere = first.run !== undefined && first.run.name === here
    const name = isHere ? `${first.name} (moved from here)` : first.name
    const room = e.props.bodyColumns - tail.join('  ').length - name.length - 14
    const { run } = first

    return (
      <Box gap={2}>
        <Box flexShrink={1}>
          <Text wrap="truncate-end">
            <Text color={first.color}>{first.icon}</Text> {name} <Text dimColor>{clip(first.text, Math.max(12, room))}</Text>
          </Text>
        </Box>
        {rest.map((part, i) => (
          <Box flexShrink={0}>
            <Text dimColor>
              <Text color={part.color}>{part.icon}</Text> {tail[i]!.slice(2)}
            </Text>
          </Box>
        ))}
        <Box flexShrink={0}>
          <Button key="open" plain dimColor label="/ns" onPress={() => openPane($, run && needsYou(run) ? { at: 'run', id: run.id } : { at: 'list' })} />
        </Box>
      </Box>
    )
  })
}

