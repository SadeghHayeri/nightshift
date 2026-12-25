/** What a report means for the person: silence, news that is shown once, or something they have to decide or do. */
export type Level = 'nothing' | 'fyi' | 'action'

/** What a session may use before it is stopped. The service refuses a limit it does not know. */
export type Limits = { minutes?: number }

/** A session on the host, as the service reports it. Times are Unix seconds on the host's clock. */
export type Run = {
  id: string
  name: string
  prompt: string
  dir: string
  model: string
  kind: 'once' | 'scheduled' | 'manual' | 'moved'
  task: string | null
  state: 'working' | 'blocked' | 'untrusted' | 'done' | 'failed' | 'stopped'
  started: number
  ended: number | null
  /** When it came into this state. */
  since: number
  /** Null while it works. */
  level: Level | null
  /** Short answers to offer for an `action`. */
  choices: string[]
  /** Who closed an `action` without answering it: `you`, or a newer run of the same schedule. */
  closed: string | null
  limits: Limits
  session?: string | null
  waiting?: string | null
  summary?: string
  activity?: string
}

/** One of the latest runs of a schedule, or one that did not happen, and why. */
export type Past = { at: number; result: Run['state'] | 'skipped'; level?: Level | null; id?: string; why?: string }

export type Task = {
  name: string
  prompt: string
  dir: string
  model: string
  mode: string
  limits: Limits
  quiet: boolean
  send_report: boolean
  when: string
  tz: string
  once: boolean
  enabled: boolean
  next: number | null
  archived?: boolean
  error?: string | null
  /** Oldest first. */
  recent: Past[]
}

/** What this computer knows about the host. */
export type Desk = {
  phase: 'loading' | 'setup' | 'offline' | 'ready'
  problem: string
  /** When the host last answered, in ms on this computer's clock. */
  at: number
  /** When it was last asked, answered or not. */
  asked: number
  /** The host's clock minus this computer's, in seconds. */
  skew: number
  rev: string
  host: string
  work: string
  isSignedIn: boolean
  runs: Run[]
  tasks: Task[]
}

export type Event = { who: 'you' | 'claude' | 'tool'; text: string }
export type Log = { id: string; events: Event[] }

export type Tab = 'inbox' | 'schedules' | 'tasks'

export type View =
  | { at: 'list'; isAll?: boolean }
  | { at: 'run'; id: string; isFull?: boolean; isFromTask?: boolean }
  | { at: 'task'; name: string }
  | { at: 'new' }

export type Draft = {
  prompt: string
  name: string
  /** The person wrote the name, so no suggestion may replace it. */
  isNamed: boolean
  when: string
  /** '' for the shared folder, 'here' for this project, or a folder on the host. */
  where: string
  model: string
  isQuiet: boolean
  /** The task being changed, or '' for a new one. */
  editing: string
  preview: string
  /** What the text fields are drawn with. Typing changes the values above, not these: a new value here replaces what was typed. */
  first: { prompt: string; name: string; when: string }
  /** Goes up to draw the fields afresh, after a submit that failed. */
  round: number
}

export type Note = { text: string; isError: boolean } | null

declare module 'claude-code' {
  interface PluginState {
    nightshift: {
      desk: Shaped<Desk>
      view: Shaped<View>
      tab: Tab
      draft: Shaped<Draft>
      log: Shaped<Log>
      note: Shaped<Note>
      busy: string
      confirm: string
      isOpen: boolean
      now: number
      seenAt: number
      moved: string
    }
  }
}
