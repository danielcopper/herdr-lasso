export const LABEL = "campfire";
export const CONVERSATION_PATH = "/conversation";
export const TOKEN_HEADER = "x-campfire-token";
const HELPER_ADDRESS = /^(http:\/\/127\.0\.0\.1:\d{1,5})#([0-9a-f]{32})$/;

// A terminal of another machine (a machine/ prefix) is not served yet.
export function helperAddress(list, terminal) {
  if (!terminal || terminal.includes("/")) return null;
  const label = list.find((t) => t.address === terminal)?.labels?.[LABEL];
  return typeof label === "string" && HELPER_ADDRESS.test(label) ? label : null;
}

function conversationRequest(address, version) {
  const [, origin, token] = HELPER_ADDRESS.exec(address);
  const asked = version === null ? "" : `?version=${version}`;
  return [`${origin}${CONVERSATION_PATH}${asked}`, { headers: { [TOKEN_HEADER]: token } }];
}

const KINDS = new Set(["user", "answer", "output", "thinking"]);
const STATES = new Set(["busy", "waiting", "idle"]);
const isRow = (row) =>
  typeof row?.id === "string" && KINDS.has(row.kind) && typeof row.text === "string" && (row.ms === undefined || (row.kind === "thinking" && Number.isFinite(row.ms)));

function readRows(rows) {
  const read = rows.filter(isRow);
  return { rows: read, dropped: rows.length - read.length };
}

// Asked with the version it holds, the helper leaves the rows out: the
// answer then has no rows of its own.
function parseConversation(text, asked) {
  const answer = JSON.parse(text);
  const version = Number.isInteger(answer?.version) ? answer.version : null;
  const rows = answer?.rows;
  if (!Array.isArray(rows) && (version === null || version !== asked)) throw new Error("keine Zeilen in der Antwort");
  const live = answer?.live;
  const liveRows = readRows(Array.isArray(live?.rows) ? live.rows : []);
  return {
    version,
    ...(Array.isArray(rows) ? readRows(rows) : {}),
    live: { connected: live?.connected === true, state: STATES.has(live?.state) ? live.state : "idle", rows: liveRows.rows, dropped: liveRows.dropped },
  };
}

function helperError(body) {
  try {
    const error = JSON.parse(body)?.error;
    return typeof error === "string" ? error.trim() : "";
  } catch {
    return "";
  }
}

const helperFailure = (status, body) => helperError(body) || `der Helper-Prozess antwortete mit ${status}`;

export async function askHelper(address, version = null) {
  try {
    const response = await fetch(...conversationRequest(address, version));
    const body = await response.text();
    return response.ok ? { status: "ready", ...parseConversation(body, version) } : { status: "failed", reason: helperFailure(response.status, body) };
  } catch (e) {
    return { status: "failed", reason: e.message };
  }
}
