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

function conversationRequest(address) {
  const [, origin, token] = HELPER_ADDRESS.exec(address);
  return [`${origin}${CONVERSATION_PATH}`, { headers: { [TOKEN_HEADER]: token } }];
}

const KINDS = new Set(["user", "answer", "output"]);
const isRow = (row) => typeof row?.id === "string" && KINDS.has(row.kind) && typeof row.text === "string";

function parseConversation(text) {
  const rows = JSON.parse(text)?.rows;
  if (!Array.isArray(rows)) throw new Error("keine Zeilen in der Antwort");
  const read = rows.filter(isRow);
  return { rows: read, dropped: rows.length - read.length };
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

export async function askHelper(address) {
  try {
    const response = await fetch(...conversationRequest(address));
    const body = await response.text();
    return response.ok ? { status: "ready", ...parseConversation(body) } : { status: "failed", reason: helperFailure(response.status, body) };
  } catch (e) {
    return { status: "failed", reason: e.message };
  }
}
