// No import of herdr: scripts/check-private.mjs loads lasso's config.js, and
// with it this module, in plain node.

import { firstLine } from "./text.js";

export const settingsFileOf = (appHome, folder) => `${appHome}/${folder}/settings.json`;

export function shownPath(path, own) {
  return own && path.startsWith(`${own}/`) ? `~${path.slice(own.length)}` : path;
}

export const unreadableFile = (name, error) => `${name} ließ sich nicht lesen: ${error}`;

export const readSettingsFile = (readTextFile, path) => readTextFile(path).then((text) => ({ text }), (e) => ({ error: firstLine(e?.message ?? e) }));

export function readSettings(text, name) {
  if (text === null || text === undefined) return { settings: {}, errors: [] };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { settings: null, errors: [`${name} ist kein gültiges JSON: ${e.message}`] };
  }
  const object = raw !== null && typeof raw === "object" && !Array.isArray(raw);
  return object ? { settings: raw, errors: [] } : { settings: null, errors: [`${name}: Oben muss ein Objekt stehen`] };
}
