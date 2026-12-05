// The chat's settings file, campfire/settings.json in herdr's configuration
// folder. Its one setting, thinking: "shown" (a thinking stays open),
// "folds" (it folds to one line once it ends) or "hidden" (left out).

import { readSettings } from "../../lib/settings.js";

export const SETTINGS_FOLDER = "campfire";
export const THINKING = ["shown", "folds", "hidden"];
export const CHAT_DEFAULTS = { thinking: "folds" };

// `read`: { text } (null: no file) or { error }; `name`: the file as the
// user reads it. A problem leaves the defaults in force.
export function chatSettings(read, name) {
  if ("error" in read) return { chosen: CHAT_DEFAULTS, problem: `${name} ließ sich nicht lesen: ${read.error}` };
  const { settings, errors } = readSettings(read.text, name);
  if (!settings) return { chosen: CHAT_DEFAULTS, problem: errors[0] };
  const thinking = settings.thinking ?? CHAT_DEFAULTS.thinking;
  if (!THINKING.includes(thinking)) {
    const allowed = THINKING.map((v) => `"${v}"`).join(", ").replace(/, ([^,]*)$/, " oder $1");
    return { chosen: CHAT_DEFAULTS, problem: `„thinking“ in ${name} ist ${JSON.stringify(thinking)}, nicht ${allowed}; es gilt "${CHAT_DEFAULTS.thinking}"` };
  }
  return { chosen: { thinking }, problem: "" };
}
