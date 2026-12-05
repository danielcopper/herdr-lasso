import type { EngineInterface, Register } from 'claude-code'

const helpers = new Set<() => void>()
let servedTerminal: string | null = null
let servedTranscript: string | null = null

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

async function runHelper($: EngineInterface, terminal: string, transcript: string): Promise<void> {
  let stopped = false
  let child: ReturnType<EngineInterface['process']['spawn']> | null = null
  const stop = (): void => {
    stopped = true
    if (child) void child.return(undefined as never)
  }
  helpers.add(stop)
  let stderr = ''
  let ended: { code: number | null; signal: string | null }
  try {
    let env: Record<string, string>
    try {
      env = { ...(await $.process.hookEnv()) }
    } catch (e) {
      $.ui.log(failedToStart('Sitzung lesen', e))
      return
    }
    if (stopped) return
    child = $.process.spawn({
      argv: ['node', `${$.plugin.root}/helper/campfire-helper.mjs`, '--terminal', terminal, '--transcript', transcript],
      env,
    })
    for (;;) {
      const piece = await child.next()
      if (piece.done) {
        ended = piece.value
        break
      }
      if (piece.value.stream === 'stderr') stderr = (stderr + piece.value.text).slice(-4096)
      $.ui.log(piece.value.text, { to: 'debug' })
    }
  } catch (e) {
    if (!stopped) $.ui.log(failedToStart('node ausführen', e))
    return
  } finally {
    helpers.delete(stop)
    if (!stopped && servedTranscript === transcript) servedTranscript = null
  }
  if (stopped || ended.code === 0) return
  const how = ended.code === null ? `durch ${ended.signal ?? 'ein Signal'}` : `mit Exit-Code ${ended.code}`
  $.ui.log(`campfire-claude: Der Helper-Prozess endete ${how}: ${lastLine(stderr) || 'ohne Ausgabe'}`)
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
}
