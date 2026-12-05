// A mod's settings file: the path as the user reads it, and the JSON object
// it must hold.

import { home } from "herdr";

export function shownPath(path) {
  const own = home();
  return own && path.startsWith(`${own}/`) ? `~${path.slice(own.length)}` : path;
}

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
