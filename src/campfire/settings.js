import { readSettings, unreadableFile } from "../../lib/settings.js";
import { orJoined } from "../../lib/text.js";

export const SETTINGS_FOLDER = "campfire";
export const THINKING = ["shown", "folds", "hidden"];
export const CHAT_DEFAULTS = { thinking: "folds" };

export function chatSettings(read, name) {
  if ("error" in read) return { chosen: CHAT_DEFAULTS, problem: unreadableFile(name, read.error) };
  const { settings, errors } = readSettings(read.text, name);
  if (!settings) return { chosen: CHAT_DEFAULTS, problem: errors[0] };
  const thinking = settings.thinking ?? CHAT_DEFAULTS.thinking;
  if (!THINKING.includes(thinking)) {
    const allowed = orJoined(THINKING.map((v) => `"${v}"`));
    return { chosen: CHAT_DEFAULTS, problem: `„thinking“ in ${name} ist ${JSON.stringify(thinking)}, nicht ${allowed}; es gilt "${CHAT_DEFAULTS.thinking}"` };
  }
  return { chosen: { thinking }, problem: "" };
}
