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
  session?: string | null
  waiting?: string | null
  summary?: string
  activity?: string
  all_good?: boolean
}

export type Task = {
  name: string
  prompt: string
  dir: string
  model: string
  quiet: boolean
  when: string
  tz: string
  once: boolean
  enabled: boolean
  next: number | null
  error?: string | null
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

export type View =
  | { at: 'list'; isAll?: boolean }
  | { at: 'run'; id: string; isFull?: boolean }
  | { at: 'task'; name: string }
  | { at: 'new' }

export type Draft = {
  prompt: string
  when: string
  /** '' for the shared folder, 'here' for this project, or a folder on the host. */
  where: string
  model: string
  isQuiet: boolean
  /** The task being changed, or '' for a new one. */
  editing: string
  preview: string
  /** What the text fields hold when they are first drawn. Typing changes the values above, not these. */
  first: { prompt: string; when: string }
  /** Goes up to draw the fields afresh, after a submit that failed. */
  round: number
}

export type Note = { text: string; isError: boolean } | null

declare module 'claude-code' {
  interface PluginState {
    nightshift: {
      desk: Shaped<Desk>
      view: Shaped<View>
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
