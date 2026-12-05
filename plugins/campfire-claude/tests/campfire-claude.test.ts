import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import type { Engine as Kit } from 'claude-code/testing'
import { LIVE_ANSWER, SAVED_CONVERSATION } from './sequences/conversation'

const TRANSCRIPT = '/home/sample-user/.claude/projects/-home-sample-user-Repos-tender/0b6c1f2e.jsonl'
const SESSION_ENV = { CLAUDE_PID: '4242', CLAUDE_CODE_SESSION_ID: '0b6c1f2e' }

type Spawned = { argv: readonly string[]; env: Readonly<Record<string, string>> | undefined; ended: boolean }
// How a spawned child goes: `refused`, node does not start; else it
// writes `stdout`, its pieces in turn, then with `exits` writes `stderr`
// and ends with `code` (and `signal`), or runs until ended.
type Child = { refused?: string; exits?: { stderr: string; code: number | null; signal?: string }; stdout?: string[] }
// The test runner's own timer; the engine's types leave it out.
declare function setTimeout(handler: () => void, ms: number): unknown

type Posted = { url: string; headers: Record<string, string> | undefined; seq: unknown; events: Record<string, unknown>[] }
type Engine = {
  spawned: Spawned[]
  logged: { text: string; to: string }[]
  transcript: { path: string }
  posted: Posted[]
  settle: () => Promise<void>
}

// The engine beneath the mod: a session in `variables`' environment, in
// the state `status.now` names (idle by default; each session.state the mod
// passes on sets it), its transcript at `transcript.path`, `hookEnv`
// answering for the environment of a hook's process, spawns that go as
// `child` says, and the requests the mod sends (`posted`, each answered as
// `fetched` says). Its clock is the kit's mocked one, or with `time` that
// time, which the test moves (the kit settles a running child's session only
// after a second), and which refuses to answer while `time.fails`.
type Options = {
  child?: Child
  hookEnv?: () => unknown
  fetched?: (url: string) => unknown
  time?: { now: number; fails?: boolean }
  status?: { now: string }
}
function session(
  on: On,
  variables: Record<string, string>,
  {
    child = {},
    hookEnv = () => ({ value: SESSION_ENV }),
    fetched = () => ({ value: { status: 200, ok: true, headers: {}, text: '{}' } }),
    time,
    status = { now: 'idle' },
  }: Options = {},
): Engine {
  const spawned: Spawned[] = []
  const logged: { text: string; to: string }[] = []
  const posted: Posted[] = []
  const transcript = { path: TRANSCRIPT }
  let settle: () => Promise<void>
  if (time) {
    on('clock.now', () => (time.fails ? { deny: 'clock gone' } : { value: time.now }) as never)
    settle = async () => {
      for (let seen = -1; seen !== posted.length; ) {
        seen = posted.length
        await new Promise<void>((resolve) => setTimeout(() => resolve(), 20))
      }
    }
  } else settle = mock.clock(on).settle
  mock.env(on, variables)
  on('session.info', () => ({ value: { transcriptPath: transcript.path, state: { status: status.now } } }) as never)
  on('http.fetch', (_$, e) => {
    const { seq, events } = JSON.parse(String(e.init?.body))
    posted.push({ url: e.url, headers: e.init?.headers, seq, events })
    return fetched(e.url) as never
  })
  on('session.state', (_$, e) => {
    status.now = e.status
    return { status: e.status }
  })
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('process.hookEnv', () => hookEnv() as never)
  on('ui.log', (_$, e) => (logged.push({ text: e.text, to: e.to }), { value: null }) as never)
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  on('classic.SessionStart', () => ({}))
  on('process.spawn', async function* (_$, e, next) {
    const started: Spawned = { argv: e.argv, env: e.env, ended: false }
    spawned.push(started)
    try {
      if (child.refused) throw new Error(child.refused)
      for (const text of child.stdout ?? []) yield { stream: 'stdout', text }
      if (child.exits) {
        yield { stream: 'stderr', text: child.exits.stderr }
        return { value: { code: child.exits.code, signal: child.exits.signal ?? null } }
      }
      await new Promise<void>((resolve) => next.signal.addEventListener('abort', () => resolve()))
    } finally {
      started.ended = true
    }
    return { value: { code: null, signal: 'SIGTERM' } }
  })
  return { spawned, logged, transcript, posted, settle }
}

// A helper process that names `address` on stdout, the line in two pieces.
const serving = (address: string): Child => {
  const line = `campfire-helper: serving ${address}\n`
  return { stdout: [line.slice(0, 20), line.slice(20)] }
}
const reported = (posted: Posted[]): Record<string, unknown>[] => {
  const events: Record<string, unknown>[] = []
  for (const e of posted.flatMap((p) => p.events)) {
    const last = events.at(-1)
    const same = last && typeof e.text === 'string' && ['type', 'turn', 'step', 'index'].every((k) => last[k] === e[k])
    if (same) last.text = String(last.text) + String(e.text)
    else events.push({ ...e })
  }
  return events
}

// The model's responses of LIVE_ANSWER beneath the mod, each chunk at its time.
function model(on: On, time: { now: number }): void {
  on('turn.step', async function* (_$, e) {
    const step = LIVE_ANSWER.steps[e.index]!
    for (const { at, chunk } of step.chunks) {
      time.now = at
      yield chunk as never
    }
    return { turnId: e.turnId, index: e.index, ...step.result } as never
  })
}

// LIVE_ANSWER's turn, through the mod: the session busy, the turn's start,
// its steps (each read to its end), its end and the session idle again;
// gives what each step's stream yielded and returned.
async function liveTurn($: Kit, engine: Engine, time: { now: number }, agentId?: string): Promise<{ chunks: unknown[]; result: unknown }[]> {
  const turn = LIVE_ANSWER.turn
  const agent = agentId === undefined ? {} : { agentId }
  time.now = LIVE_ANSWER.busyAt
  await $.session.state({ status: 'busy' })
  time.now = LIVE_ANSWER.startAt
  await $.turn.start({ text: 'Und für Minuten?', turnId: turn, ...agent })
  const steps: { chunks: unknown[]; result: unknown }[] = []
  for (const index of LIVE_ANSWER.steps.keys()) {
    const stream = $.turn.step({ turnId: turn, index, model: 'claude-opus-5-5', messageCount: 2, ...agent })
    const chunks: unknown[] = []
    for (;;) {
      const piece = await stream.next()
      if (piece.done) {
        steps.push({ chunks, result: piece.value })
        break
      }
      chunks.push(piece.value)
    }
  }
  time.now = LIVE_ANSWER.endAt
  await $.turn.complete({ answer: '', durationMs: LIVE_ANSWER.endAt - LIVE_ANSWER.startAt, isAborted: false, turnId: turn, reason: 'answer', ...agent } as never)
  await $.session.state({ status: 'idle' })
  await engine.settle()
  return steps
}

const shown = (logged: Engine['logged']): string[] => logged.filter((l) => l.to === 'transcript').map((l) => l.text)

const start = { cwd: '/home/sample-user/Repos/tender', surface: 'terminal', isInteractive: true } as const
const end = { reason: 'prompt_input_exit', sessionId: '0b6c1f2e', resume: {} } as never
const NEXT_SESSION = '7d1e2f3a'
const NEXT_TRANSCRIPT = `/home/sample-user/.claude/projects/-home-sample-user-Repos-tender/${NEXT_SESSION}.jsonl`

test("in a herdr terminal the session's start starts its helper process, for that terminal and the session's transcript", async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await settle()
  expect(spawned.length).toBe(1)
  const [program, script, ...args] = spawned[0]?.argv ?? []
  expect(program).toBe('node')
  expect(script?.endsWith('/helper/campfire-helper.mjs')).toBe(true)
  expect(args).toEqual(['--terminal', SAVED_CONVERSATION.terminal, '--transcript', TRANSCRIPT])
  expect(spawned[0]?.env).toEqual(SESSION_ENV)
})

test('outside a herdr terminal the Claude Code mod starts no helper process', async ($, on) => {
  const { spawned, settle } = session(on, {})
  await $.session.start(start)
  await settle()
  expect(spawned).toEqual([])
})

test('a run with no person at the prompt starts no helper process, in a herdr terminal too', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start({ ...start, surface: null, isInteractive: false })
  await settle()
  expect(spawned).toEqual([])
})

test('/exit ends the helper process with the session, and says nothing of it in the terminal', async ($, on) => {
  const { spawned, logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([false])
  await $.session.end(end)
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([true])
  expect(shown(logged)).toEqual([])
})

test('after /clear a new helper process serves the new conversation, and the old one ends', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await settle()
  await $.session.end({ reason: 'clear', sessionId: '0b6c1f2e', resume: {} } as never)
  await $.classic.SessionStart({ source: 'clear', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([true, false])
  expect(spawned[1]?.argv.slice(2)).toEqual(['--terminal', SAVED_CONVERSATION.terminal, '--transcript', NEXT_TRANSCRIPT])
})

test('/resume in a running process starts a new helper process for the resumed conversation, and the old one ends', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await settle()
  await $.session.end({ reason: 'resume', sessionId: '0b6c1f2e', resume: {} } as never)
  await $.classic.SessionStart({ source: 'resume', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([true, false])
  expect(spawned[1]?.argv.slice(2)).toEqual(['--terminal', SAVED_CONVERSATION.terminal, '--transcript', NEXT_TRANSCRIPT])
})

test('a branch of the conversation, a fork, starts a new helper process for it, and the old one ends', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await settle()
  await $.classic.SessionStart({ source: 'fork', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([true, false])
  expect(spawned[1]?.argv.slice(2)).toEqual(['--terminal', SAVED_CONVERSATION.terminal, '--transcript', NEXT_TRANSCRIPT])
})

test('a restart of the session inside the process starts one new helper process for its conversation, whether the session starts again or only its SessionStart comes', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await settle()
  await $.session.end({ reason: 'other', sessionId: '0b6c1f2e', resume: {} } as never)
  await $.session.start(start)
  await $.classic.SessionStart({ source: 'startup', session_id: '0b6c1f2e', transcript_path: TRANSCRIPT })
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([true, false])
  await $.session.end({ reason: 'other', sessionId: '0b6c1f2e', resume: {} } as never)
  await $.classic.SessionStart({ source: 'resume', session_id: '0b6c1f2e', transcript_path: TRANSCRIPT })
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([true, true, false])
  expect(spawned[2]?.argv.slice(2)).toEqual(['--terminal', SAVED_CONVERSATION.terminal, '--transcript', TRANSCRIPT])
})

test("the session's own start, heard again as its SessionStart, starts one helper process", async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await $.classic.SessionStart({ source: 'startup', session_id: '0b6c1f2e', transcript_path: TRANSCRIPT })
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([false])
})

test('a compaction starts no further helper process', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  await $.session.start(start)
  await settle()
  await $.classic.SessionStart({ source: 'compact' })
  await settle()
  expect(spawned.map((c) => c.ended)).toEqual([false])
})

test('a compaction starts no helper process where the one before has ended either', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: { exits: { stderr: 'campfire-helper: hc label: no terminal t7\n', code: 1 } } })
  await $.session.start(start)
  await settle()
  await $.classic.SessionStart({ source: 'compact', session_id: '0b6c1f2e', transcript_path: TRANSCRIPT })
  await settle()
  expect(spawned.length).toBe(1)
})

test('/resume of the conversation whose helper process ended with an error starts a new one for it', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: { exits: { stderr: 'campfire-helper: hc label: no terminal t7\n', code: 1 } } })
  await $.session.start(start)
  await settle()
  await $.classic.SessionStart({ source: 'resume', session_id: '0b6c1f2e', transcript_path: TRANSCRIPT })
  await settle()
  expect(spawned.length).toBe(2)
})

test('outside a herdr terminal /clear starts no helper process either', async ($, on) => {
  const { spawned, settle } = session(on, {})
  await $.session.start(start)
  await $.classic.SessionStart({ source: 'clear', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  await settle()
  expect(spawned).toEqual([])
})

test('where node does not start, the terminal shows one line saying so', async ($, on) => {
  const { logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: { refused: 'spawn node ENOENT' } })
  await $.session.start(start)
  await settle()
  const lines = shown(logged)
  expect(lines.length).toBe(1)
  expect(lines[0]?.startsWith('campfire-claude: Der Helper-Prozess startete nicht (node ausführen): ')).toBe(true)
})

test('where the session keeps no transcript, the terminal shows one line saying so, and no helper process starts', async ($, on) => {
  const { spawned, logged, transcript, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal })
  transcript.path = ''
  await $.session.start(start)
  await settle()
  expect(spawned).toEqual([])
  expect(shown(logged)).toEqual(['campfire-claude: Der Helper-Prozess startete nicht (Sitzung lesen): die Sitzung führt keine Transkriptdatei'])
})

test('where the helper process ends with an error, the terminal shows one line with its exit code and its last words', async ($, on) => {
  const stderr = 'campfire-helper: hc label: no terminal t7\n'
  const { logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: { exits: { stderr, code: 1 } } })
  await $.session.start(start)
  await settle()
  expect(shown(logged)).toEqual(['campfire-claude: Der Helper-Prozess endete mit Exit-Code 1: campfire-helper: hc label: no terminal t7'])
})

test('where the session gives no environment for the helper process, the terminal shows one line saying so, and no helper process starts', async ($, on) => {
  const { spawned, logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { hookEnv: () => ({ deny: 'x' }) })
  await $.session.start(start)
  await settle()
  expect(spawned).toEqual([])
  expect(shown(logged)).toEqual(['campfire-claude: Der Helper-Prozess startete nicht (Sitzung lesen): campfire-claude: $.process.hookEnv: x'])
})

test('where a signal ends the helper process, the terminal shows one line with the signal and its last words', async ($, on) => {
  const { logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: { exits: { stderr: 'boom\n', code: null, signal: 'SIGKILL' } } })
  await $.session.start(start)
  await settle()
  expect(shown(logged)).toEqual(['campfire-claude: Der Helper-Prozess endete durch SIGKILL: boom'])
})

test('a new conversation while the helper process for the one before still waits for its environment starts only the new one', async ($, on) => {
  let release = (): void => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { hookEnv: async () => (await held, { value: SESSION_ENV }) })
  await $.session.start(start)
  await $.classic.SessionStart({ source: 'fork', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  release()
  await settle()
  expect(spawned.map((c) => [c.ended, c.argv.at(-1)])).toEqual([[false, NEXT_TRANSCRIPT]])
})

test("the mod reports a turn as it comes to the helper process that named its address on stdout: the session's state, the turn's start and end, the thinking and the answer's text piece by piece, where a tool call starts and a response stops; the answer streams on unchanged", async ($, on) => {
  const time = { now: 0 }
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: serving(SAVED_CONVERSATION.address), time })
  const { posted, settle } = engine
  model(on, time)
  await $.session.start(start)
  await settle()
  const steps = await liveTurn($, engine, time)
  const [url, token] = SAVED_CONVERSATION.address.split('#')
  expect(posted.length > 0).toBe(true)
  for (const p of posted) expect([p.url, p.headers]).toEqual([`${url}/live`, { [SAVED_CONVERSATION.tokenHeader]: token }])
  expect(reported(posted)).toEqual(LIVE_ANSWER.reported)
  expect(steps).toEqual(LIVE_ANSWER.steps.map((s, index) => ({ chunks: s.chunks.map((c) => c.chunk), result: { turnId: LIVE_ANSWER.turn, index, ...s.result } })))
})

test("the mod reports nothing of a sub-agent's turns, and their answers stream on unchanged", async ($, on) => {
  const time = { now: 0 }
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: serving(SAVED_CONVERSATION.address), time })
  const { posted, settle } = engine
  model(on, time)
  await $.session.start(start)
  await settle()
  const steps = await liveTurn($, engine, time, 'agent-1')
  expect(reported(posted)).toEqual([{ type: 'hello', state: 'idle' }, { type: 'state', state: 'busy' }, { type: 'state', state: 'idle' }])
  expect(steps.map((s) => s.chunks)).toEqual(LIVE_ANSWER.steps.map((s) => s.chunks.map((c) => c.chunk)))
})

test('before a helper process names its address the mod reports nothing, and the answer streams on unchanged', async ($, on) => {
  const time = { now: 0 }
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { time })
  const { posted, settle } = engine
  model(on, time)
  await $.session.start(start)
  await settle()
  const steps = await liveTurn($, engine, time)
  expect(posted).toEqual([])
  expect(steps.map((s) => s.chunks)).toEqual(LIVE_ANSWER.steps.map((s) => s.chunks.map((c) => c.chunk)))
})

test("a report the helper process refuses or that does not reach it goes to the debug log, and one line in the terminal says so for the whole outage; the next report starts with the session's state anew, and the reports are numbered", async ($, on) => {
  let calls = 0
  const time = { now: 0 }
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, {
    child: serving(SAVED_CONVERSATION.address),
    time,
    fetched: () => {
    calls++
    if (calls === 2) return { value: { status: 413, ok: false, headers: {}, text: '{"error":"report too large"}' } }
    if (calls === 3) return { deny: 'connection refused' }
    return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
    },
  })
  const { posted, logged, settle } = engine
  model(on, time)
  await $.session.start(start)
  await settle()
  await liveTurn($, engine, time)
  expect(shown(logged)).toEqual(['campfire-claude: Der Chat bekommt keine Live-Updates (HTTP 413); er zeigt den gespeicherten Stand.'])
  const failed = logged.filter((l) => l.to === 'debug' && l.text.startsWith('campfire-claude: report')).map((l) => l.text)
  expect(failed.length).toBe(2)
  expect(failed[0]).toBe('campfire-claude: report to the helper process failed: HTTP 413')
  expect(failed[1]?.endsWith('connection refused')).toBe(true)
  expect(posted.map((p) => p.seq)).toEqual(posted.map((_, i) => i + 1))
  expect(posted[2]?.events[0]).toEqual({ type: 'hello', state: 'busy' })
  expect(posted[3]?.events[0]).toEqual({ type: 'hello', state: 'busy' })
  expect(posted.slice(4).flatMap((p) => p.events).some((e) => e.type === 'hello')).toBe(false)
})

test('a later outage, after the helper process took a report again, gets a line of its own in the terminal', async ($, on) => {
  let down = false
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, {
    child: serving(SAVED_CONVERSATION.address),
    time: { now: 0 },
    fetched: () => ({ value: down ? { status: 503, ok: false, headers: {}, text: '{}' } : { status: 200, ok: true, headers: {}, text: '{}' } }),
  })
  await $.session.start(start)
  await engine.settle()
  for (const [status, failing] of [['busy', true], ['idle', false], ['busy', true]] as const) {
    down = failing
    await $.session.state({ status })
    await engine.settle()
  }
  const line = 'campfire-claude: Der Chat bekommt keine Live-Updates (HTTP 503); er zeigt den gespeicherten Stand.'
  expect(shown(engine.logged)).toEqual([line, line])
})

test("the mod's first report names the session's state as it is then, busy where the helper process names its address in a turn", async ($, on) => {
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: serving(SAVED_CONVERSATION.address), time: { now: 0 }, status: { now: 'busy' } })
  await $.session.start(start)
  await engine.settle()
  expect(engine.posted.map((p) => p.events)).toEqual([[{ type: 'hello', state: 'busy' }]])
})

test("where the session's clock fails, the turn and its answer go on unchanged, and the reports carry the time last read", async ($, on) => {
  const time = { now: 5000, fails: false }
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: serving(SAVED_CONVERSATION.address), time })
  model(on, time)
  await $.session.start(start)
  await engine.settle()
  await $.turn.start({ text: 'Erst einmal.', turnId: 'turn-0' })
  time.fails = true
  const steps = await liveTurn($, engine, time)
  expect(steps).toEqual(LIVE_ANSWER.steps.map((s, index) => ({ chunks: s.chunks.map((c) => c.chunk), result: { turnId: LIVE_ANSWER.turn, index, ...s.result } })))
  const timed = reported(engine.posted).filter((e) => 'at' in e && e.turn === LIVE_ANSWER.turn)
  expect(timed.map((e) => e.type)).toEqual(LIVE_ANSWER.reported.filter((e) => 'at' in e).map((e) => e.type))
  expect([...new Set(timed.map((e) => e.at))]).toEqual([5000])
  expect(engine.logged.some((l) => l.to === 'debug' && l.text.includes('clock gone'))).toBe(true)
})

test('once the helper process has ended, the mod reports nothing more, and the answer streams on unchanged', async ($, on) => {
  const time = { now: 0 }
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { child: { ...serving(SAVED_CONVERSATION.address), exits: { stderr: 'campfire-helper: the session ended\n', code: 0 } }, time })
  model(on, time)
  await $.session.start(start)
  await engine.settle()
  const before = engine.posted.length
  const steps = await liveTurn($, engine, time)
  expect(engine.posted.length).toBe(before)
  expect(steps.map((s) => s.chunks)).toEqual(LIVE_ANSWER.steps.map((s) => s.chunks.map((c) => c.chunk)))
})

test('after /clear the reports go to the new helper process alone', async ($, on) => {
  const OTHER = 'http://127.0.0.1:43124#fedcba9876543210fedcba9876543210'
  let spawns = 0
  const time = { now: 0 }
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, {
    child: {
      get stdout() {
        return serving(++spawns === 1 ? SAVED_CONVERSATION.address : OTHER).stdout
      },
    },
    time,
  })
  const { posted, settle } = engine
  model(on, time)
  await $.session.start(start)
  await settle()
  await $.session.end({ reason: 'clear', sessionId: '0b6c1f2e', resume: {} } as never)
  await $.classic.SessionStart({ source: 'clear', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  await settle()
  const before = posted.length
  await liveTurn($, engine, time)
  expect(posted.slice(before).every((p) => p.url === 'http://127.0.0.1:43124/live')).toBe(true)
  expect(reported(posted.slice(before))).toEqual(LIVE_ANSWER.reported.slice(1))
  const toNew = posted.filter((p) => p.url === 'http://127.0.0.1:43124/live')
  expect(toNew.map((p) => p.seq)).toEqual(toNew.map((_, i) => i + 1))
})

test('a report to the helper process before /clear that fails only after it says nothing in the terminal, and the reports to the new one start as they would', async ($, on) => {
  const OTHER = 'http://127.0.0.1:43124#fedcba9876543210fedcba9876543210'
  let spawns = 0
  let release = (): void => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const engine = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, {
    child: {
      get stdout() {
        return serving(++spawns === 1 ? SAVED_CONVERSATION.address : OTHER).stdout
      },
    },
    time: { now: 0 },
    fetched: async (url) => {
      if (url.startsWith('http://127.0.0.1:43124/')) return { value: { status: 200, ok: true, headers: {}, text: '{}' } }
      await held
      return { deny: 'connection refused' }
    },
  })
  const { posted, logged, settle } = engine
  await $.session.start(start)
  await settle()
  await $.session.end({ reason: 'clear', sessionId: '0b6c1f2e', resume: {} } as never)
  await $.classic.SessionStart({ source: 'clear', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  await settle()
  release()
  await settle()
  expect(shown(logged)).toEqual([])
  expect(posted.filter((p) => p.url === 'http://127.0.0.1:43124/live').map((p) => [p.seq, p.events])).toEqual([[1, [{ type: 'hello', state: 'idle' }]]])
})
