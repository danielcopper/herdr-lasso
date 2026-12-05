import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { SAVED_CONVERSATION } from './sequences/saved-conversation'

const TRANSCRIPT = '/home/sample-user/.claude/projects/-home-sample-user-Repos-tender/0b6c1f2e.jsonl'
const SESSION_ENV = { CLAUDE_PID: '4242', CLAUDE_CODE_SESSION_ID: '0b6c1f2e' }

type Spawned = { argv: readonly string[]; env: Readonly<Record<string, string>> | undefined; ended: boolean }
// How a spawned child goes: `refused`, node does not start; `exits`, it
// writes `stderr` and ends with `code` (and `signal`); else it runs until ended.
type Child = { refused?: string; exits?: { stderr: string; code: number | null; signal?: string } }
type Engine = { spawned: Spawned[]; logged: { text: string; to: string }[]; transcript: { path: string }; settle: () => Promise<void> }

// The engine beneath the mod: a session in `variables`' environment, its
// transcript at `transcript.path`, `hookEnv` answering for the environment
// of a hook's process, and spawns that go as `child` says.
function session(on: On, variables: Record<string, string>, child: Child = {}, hookEnv: () => unknown = () => ({ value: SESSION_ENV })): Engine {
  const spawned: Spawned[] = []
  const logged: { text: string; to: string }[] = []
  const transcript = { path: TRANSCRIPT }
  const clock = mock.clock(on)
  mock.env(on, variables)
  on('session.info', () => ({ value: { transcriptPath: transcript.path } }) as never)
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
  return { spawned, logged, transcript, settle: clock.settle }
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
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { exits: { stderr: 'campfire-helper: hc label: no terminal t7\n', code: 1 } })
  await $.session.start(start)
  await settle()
  await $.classic.SessionStart({ source: 'compact', session_id: '0b6c1f2e', transcript_path: TRANSCRIPT })
  await settle()
  expect(spawned.length).toBe(1)
})

test('/resume of the conversation whose helper process ended with an error starts a new one for it', async ($, on) => {
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { exits: { stderr: 'campfire-helper: hc label: no terminal t7\n', code: 1 } })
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
  const { logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { refused: 'spawn node ENOENT' })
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
  const { logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { exits: { stderr, code: 1 } })
  await $.session.start(start)
  await settle()
  expect(shown(logged)).toEqual(['campfire-claude: Der Helper-Prozess endete mit Exit-Code 1: campfire-helper: hc label: no terminal t7'])
})

test('where the session gives no environment for the helper process, the terminal shows one line saying so, and no helper process starts', async ($, on) => {
  const { spawned, logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, {}, () => ({ deny: 'x' }))
  await $.session.start(start)
  await settle()
  expect(spawned).toEqual([])
  expect(shown(logged)).toEqual(['campfire-claude: Der Helper-Prozess startete nicht (Sitzung lesen): campfire-claude: $.process.hookEnv: x'])
})

test('where a signal ends the helper process, the terminal shows one line with the signal and its last words', async ($, on) => {
  const { logged, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, { exits: { stderr: 'boom\n', code: null, signal: 'SIGKILL' } })
  await $.session.start(start)
  await settle()
  expect(shown(logged)).toEqual(['campfire-claude: Der Helper-Prozess endete durch SIGKILL: boom'])
})

test('a new conversation while the helper process for the one before still waits for its environment starts only the new one', async ($, on) => {
  let release = (): void => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const { spawned, settle } = session(on, { HC_TERMINAL_ID: SAVED_CONVERSATION.terminal }, {}, async () => (await held, { value: SESSION_ENV }))
  await $.session.start(start)
  await $.classic.SessionStart({ source: 'fork', session_id: NEXT_SESSION, transcript_path: NEXT_TRANSCRIPT })
  release()
  await settle()
  expect(spawned.map((c) => [c.ended, c.argv.at(-1)])).toEqual([[false, NEXT_TRANSCRIPT]])
})
