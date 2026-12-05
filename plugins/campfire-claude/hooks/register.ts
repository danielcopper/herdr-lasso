import type { EngineInterface, ProcessSpawnResult, Register, TurnStepChunk } from 'claude-code'

const helpers = new Set<() => void>()
let servedTerminal: string | null = null
let servedTranscript: string | null = null

// What the session does, reported to the helper process that serves it, in
// order, one report at a time, each numbered: what comes while one is under
// way goes in the next, a block's consecutive pieces joined. After a report
// that failed, the next starts with the session's state anew.
type Report = { type: string; turn?: string; step?: number; index?: number; text?: string; at?: number; state?: string }
type Helper = { url: string; token: string }
const SERVING = /^campfire-helper: serving (http:\/\/127\.0\.0\.1:\d{1,5})#([0-9a-f]{32})$/
const TOKEN_HEADER = 'x-campfire-token'
let reportTo: Helper | null = null
let pending: Report[] = []
let sending = false
let sent = 0
let failing = false
let resync: Report | null = null
let lastAt = 0

const sameBlock = (a: Report | undefined, b: Report): boolean =>
  a?.type === b.type && a.turn === b.turn && a.step === b.step && a.index === b.index

function report($: EngineInterface, event: Report): void {
  if (!reportTo) return
  const last = pending.at(-1)
  if (event.text !== undefined && sameBlock(last, event)) last!.text += event.text
  else pending.push(event)
  void send($)
}

function send($: EngineInterface): void {
  if (sending || !pending.length || !reportTo) return
  sending = true
  void deliver($, reportTo)
    .finally(() => {
      sending = false
    })
    .then(() => send($))
}

async function deliver($: EngineInterface, to: Helper): Promise<void> {
  const events = resync ? [resync, ...pending] : pending
  pending = []
  resync = null
  let failure: string | null = null
  try {
    const answer = await $.http.fetch(`${to.url}/live`, { method: 'POST', headers: { [TOKEN_HEADER]: to.token }, body: JSON.stringify({ seq: ++sent, events }) })
    if (!answer.ok) failure = `HTTP ${answer.status}`
  } catch (e) {
    failure = messageOf(e)
  }
  if (to === reportTo) await reported($, failure)
}

async function reported($: EngineInterface, failure: string | null): Promise<void> {
  if (failure === null) {
    failing = false
    return
  }
  $.ui.log(`campfire-claude: report to the helper process failed: ${failure}`, { to: 'debug' })
  if (!failing) $.ui.log(`campfire-claude: Der Chat bekommt keine Live-Updates (${failure}); er zeigt den gespeicherten Stand.`)
  failing = true
  resync = { type: 'hello', state: await stateOf($) }
}

async function stateOf($: EngineInterface): Promise<string> {
  try {
    return (await $.session.info()).state?.status ?? 'idle'
  } catch {
    return 'idle'
  }
}

async function now($: EngineInterface): Promise<number> {
  try {
    lastAt = await $.clock.now()
  } catch (e) {
    $.ui.log(`campfire-claude: the session's clock failed: ${messageOf(e)}`, { to: 'debug' })
  }
  return lastAt
}

async function connect($: EngineInterface, helper: Helper): Promise<void> {
  reportTo = helper
  pending = []
  sent = 0
  failing = false
  resync = null
  report($, { type: 'hello', state: await stateOf($) })
}

function reportChunk($: EngineInterface, turn: string, step: number, chunk: TurnStepChunk, at: number): void {
  if (chunk.kind === 'text' || chunk.kind === 'thinking') report($, { type: chunk.kind, turn, step, index: chunk.index, text: chunk.text, at })
  else if (chunk.kind === 'tool') report($, { type: 'tool', turn, step, index: chunk.index, at })
  else if (chunk.kind === 'stop') report($, { type: 'stop', turn, step, at })
}

const lastLine = (text: string): string => text.trim().split('\n').at(-1)?.trim() ?? ''
function messageOf(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  try {
    return JSON.stringify(e) ?? typeof e
  } catch {
    return typeof e
  }
}
const failedToStart = (step: string, e: unknown): string => `campfire-claude: Der Helper-Prozess startete nicht (${step}): ${messageOf(e)}`

function stopHelpers(): void {
  servedTranscript = null
  reportTo = null
  for (const stop of helpers) stop()
}

async function transcriptOf($: EngineInterface, given?: string): Promise<string | null> {
  try {
    const path = given || (await $.session.info()).transcriptPath
    if (!path) throw new Error('die Sitzung führt keine Transkriptdatei')
    return path
  } catch (e) {
    $.ui.log(failedToStart('Sitzung lesen', e))
    return null
  }
}

function serve($: EngineInterface, terminal: string, transcript: string): void {
  if (transcript === servedTranscript) return
  stopHelpers()
  servedTranscript = transcript
  void runHelper($, terminal, transcript)
}

// Iterates as calling next() does: leaving the loop early does not close the stream.
type Read<C, R> = AsyncIterable<C> & { returned?: R }
function reading<C, R>(stream: AsyncIterator<C, R>): Read<C, R> {
  const read: Read<C, R> = {
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        const piece = await stream.next()
        if (piece.done) read.returned = piece.value
        return piece
      },
    }),
  }
  return read
}

async function hookEnvOf($: EngineInterface): Promise<Record<string, string> | null> {
  try {
    return { ...(await $.process.hookEnv()) }
  } catch (e) {
    $.ui.log(failedToStart('Sitzung lesen', e))
    return null
  }
}

type Child = ReturnType<EngineInterface['process']['spawn']>
type Output = { ended: ProcessSpawnResult; stderr: string }

async function follow($: EngineInterface, child: Child, serving: (helper: Helper) => void): Promise<Output> {
  let stderr = ''
  let stdout = ''
  const read = reading(child)
  for await (const piece of read) {
    if (piece.stream === 'stderr') {
      stderr = (stderr + piece.text).slice(-4096)
      $.ui.log(piece.text, { to: 'debug' })
      continue
    }
    stdout += piece.text
    const lines = stdout.split('\n')
    stdout = lines.pop() ?? ''
    for (const line of lines) {
      const served = SERVING.exec(line)
      if (served) serving({ url: served[1]!, token: served[2]! })
      else $.ui.log(line, { to: 'debug' })
    }
  }
  return { ended: read.returned!, stderr }
}

function sayEnded($: EngineInterface, { ended, stderr }: Output): void {
  if (ended.code === 0) return
  const how = ended.code === null ? `durch ${ended.signal ?? 'ein Signal'}` : `mit Exit-Code ${ended.code}`
  $.ui.log(`campfire-claude: Der Helper-Prozess endete ${how}: ${lastLine(stderr) || 'ohne Ausgabe'}`)
}

async function runHelper($: EngineInterface, terminal: string, transcript: string): Promise<void> {
  let stopped = false
  let child: Child | null = null
  const stop = (): void => {
    stopped = true
    void child?.return(undefined as never)
  }
  helpers.add(stop)
  let own: Helper | null = null
  const serving = (helper: Helper): void => {
    if (stopped) return
    own = helper
    void connect($, helper)
  }
  let output: Output
  try {
    const env = await hookEnvOf($)
    if (!env || stopped) return
    child = $.process.spawn({
      argv: ['node', `${$.plugin.root}/helper/campfire-helper.mjs`, '--terminal', terminal, '--transcript', transcript],
      env,
    })
    output = await follow($, child, serving)
  } catch (e) {
    if (!stopped) $.ui.log(failedToStart('node ausführen', e))
    return
  } finally {
    helpers.delete(stop)
    if (reportTo === own) reportTo = null
    if (!stopped && servedTranscript === transcript) servedTranscript = null
  }
  if (!stopped) sayEnded($, output)
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const terminal = await $.env.get('HC_TERMINAL_ID')
    servedTerminal = terminal && e.isInteractive ? terminal : null
    if (servedTerminal) {
      const transcript = await transcriptOf($)
      if (transcript && servedTerminal) serve($, servedTerminal, transcript)
    }
    return started
  })

  // Claude Code 2.1.336 names its source startup, resume, clear, compact or fork; all but a compaction may bring another transcript.
  on('classic.SessionStart', async ($, e, next) => {
    const started = await next(e)
    if (e.source !== 'compact' && servedTerminal) {
      const transcript = await transcriptOf($, e.transcript_path)
      if (transcript && servedTerminal) serve($, servedTerminal, transcript)
    }
    return started
  }).catch((_$, e, next) => next(e))

  on('session.end', (_$, e, next) => {
    stopHelpers()
    return next(e)
  })

  on('session.state', ($, e, next) => {
    report($, { type: 'state', state: e.status })
    return next(e)
  })

  // A sub-agent's turns (agentId) are not the conversation's.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined && reportTo) report($, { type: 'turn', turn: e.turnId, at: await now($) })
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const stream = next(e)
    if (e.agentId !== undefined || !reportTo) return yield* stream
    const read = reading(stream)
    for await (const chunk of read) {
      reportChunk($, e.turnId, e.index, chunk, await now($))
      yield chunk
    }
    return read.returned!
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && reportTo) report($, { type: 'end', turn: e.turnId, at: await now($) })
    return next(e)
  })
}
