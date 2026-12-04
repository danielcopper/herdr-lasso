// What each mod's tests run the mod under. herdr gives a mod only its own
// global names (HERDR_GLOBALS) and the modules "gpui-kit", "gpui-base" and
// "herdr": fakeHerdr deletes every other global, and a resolve/load hook
// hands node a stand-in for each of those modules that exports every name
// the importing module asks for: View as an empty class, everything else as
// a function (with `.new` and any other member) that calls the fake host a
// test puts in globalThis[hostName], and throws when there is none. The
// global fetch calls that host's fetch too. element, fakeCx and deferred are
// the fake gpui's elements, a fake cx under herdr's rule for one, and a
// promise a test settles.
//
// The themes are lib/themes/'s, as herdr's theme() gives them.

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { setImmediate } from "node:timers";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STUBBED = new Set(["gpui-kit", "gpui-base", "herdr"]);

// herdr 0.1.18's globals (engine/quickjs: mod.rs install_globals, standard/mod.rs install, sandbox.rs), without its throwing stubs.
export const HERDR_GLOBALS = new Set([
  "AggregateError", "Array", "ArrayBuffer", "AsyncDisposableStack", "Atomics", "BigInt", "BigInt64Array", "BigUint64Array",
  "Boolean", "DOMException", "DataView", "Date", "DisposableStack", "Error", "EvalError", "FinalizationRegistry",
  "Float16Array", "Float32Array", "Float64Array", "Function", "Infinity", "Int16Array", "Int32Array", "Int8Array",
  "Iterator", "JSON", "Map", "Math", "NaN", "Number", "Object", "Promise", "Proxy", "RangeError", "ReferenceError",
  "Reflect", "RegExp", "Set", "SharedArrayBuffer", "String", "SuppressedError", "Symbol", "SyntaxError", "TypeError",
  "URIError", "Uint16Array", "Uint32Array", "Uint8Array", "Uint8ClampedArray", "WeakMap", "WeakRef", "WeakSet", "atob",
  "btoa", "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent", "escape", "globalThis", "isFinite",
  "isNaN", "parseFloat", "parseInt", "performance", "queueMicrotask", "undefined", "unescape",
  "Blob", "Buffer", "File", "URL", "URLSearchParams", "Crypto", "CryptoKey", "SubtleCrypto", "crypto",
  "console", "process", "fetch", "window", "localStorage", "sessionStorage",
]);

export function fakeHerdr(hostName) {
  for (const name of Object.getOwnPropertyNames(globalThis)) if (!HERDR_GLOBALS.has(name)) delete globalThis[name];
  const notGranted = (name) => () => {
    throw new TypeError(`process.${name}() is not granted`);
  };
  globalThis.process = { run: notGranted("run"), nextTick: process.nextTick, exit: notGranted("exit"), platform: process.platform, arch: process.arch };
  globalThis.fetch = (...args) => {
    const fetch = globalThis[hostName]?.fetch;
    if (!fetch) throw new Error("fetch is not available under node");
    return fetch(...args);
  };
  registerHooks({
    resolve(specifier, context, next) {
      if (!STUBBED.has(specifier)) return next(specifier, context);
      const parent = context.parentURL ? readFileSync(fileURLToPath(context.parentURL), "utf8") : "";
      const clause = parent.match(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*["']${specifier}["']`))?.[1] ?? "";
      const names = clause.split(",").map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      return { url: `stub:${specifier}?${names.join(",")}`, shortCircuit: true };
    },
    load(url, context, next) {
      if (!url.startsWith("stub:")) return next(url, context);
      const [specifier, list] = url.slice(5).split("?");
      const source = [
        `const call = (name) => (...a) => {
          const h = globalThis[${JSON.stringify(hostName)}]?.[name];
          if (!h) throw new Error(\`${specifier} \${name} is not available under node\`);
          return h(...a);
        };`,
        ...list.split(",").filter(Boolean).map((n) =>
          n === "View"
            ? "export class View {}"
            : `export const ${n} = new Proxy(call("${n}"), { get: (t, p) => (typeof p === "string" ? call("${n}." + p) : t[p]) });`
        ),
      ].join("\n");
      return { format: "module", source, shortCircuit: true };
    },
  });
}

export async function settle() {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
}

export function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

// herdr's words for a handler registered from a virtual list's item renderer
// (engine/quickjs/mod.rs, herdr-app 0.1.20, which refuses it while the rows
// are laid out).
const ROW_HANDLERS = new Set([
  "on_click", "on_link_click", "on_selection_change", "on_resize", "on_size_change", "on_change", "token", "on_token_click",
  "on_token_hover", "on_open_change", "on_confirm", "on_dismiss", "on_step", "on_item_click", "on_item_secondary_click",
  "on_mouse_move", "on_window_mouse_move", "on_hover", "on_key_down", "on_key_up", "on_modifiers_changed",
  "on_mouse_down_out", "on_drop", "on_scroll_wheel", "on_pinch", "tab_bar", "empty_group", "drop_indicator", "dock",
]);
const PLAIN_ROW_HANDLERS = new Set(["on_action", "on_mouse_down", "on_mouse_up", "on_window_mouse_up"]);
const piledUp = (method) =>
  `\`${method}\` cannot be registered from a virtual list's item renderer: the rows are rebuilt every frame, so a handler registered there would pile up for as long as the view stood`;
export const rowHandlerRefused = (method) =>
  PLAIN_ROW_HANDLERS.has(method)
    ? piledUp(method)
    : `${piledUp(method)}. Use \`on_item_click((key, cx) => ...)\` or \`on_item_secondary_click((key, event, cx) => ...)\` on the list itself, and read the row out of your own data with the stable key it gives you`;
let layingOutRows = false;

// v_virtual_list as an element "vlist" that keeps its arguments; its
// render(range) runs the item renderer as herdr lays out the rows.
export function virtualList(id, count, sizes, getKey, render) {
  return Object.assign(element("vlist"), {
    listId: id,
    count,
    sizes,
    getKey,
    render: (range) => {
      const outer = layingOutRows;
      layingOutRows = true;
      try {
        return render(range);
      } finally {
        layingOutRows = outer;
      }
    },
  });
}

// An element of the fake gpui: it records the styling calls by name (each
// one's last arguments in `with`, every call in `calls`) and keeps its
// children; when(cond, fn) applies fn when cond holds, map(fn) applies fn.
// What fills a slot (a Popup's `trigger` and `content`) is drawn, so it is
// kept with the children too; a second filling replaces the first, as in
// herdr. A Popup draws its slots only: herdr drops the ordinary children
// given to it (kept in `dropped`). The methods named in `lacks` it does
// not have. A handler registered while a virtual list's rows are laid out
// throws herdr's TypeError.
const SLOTS = ["trigger", "content"];
export function element(kind, lacks = []) {
  const el = { kind, styles: [], with: {}, calls: [], kids: [], dropped: [] };
  const slots = new Map();
  const proxy = new Proxy(el, {
    get(target, p) {
      if (p in target) return target[p];
      if (lacks.includes(p)) return undefined;
      return (...args) => {
        if (layingOutRows && (ROW_HANDLERS.has(p) || PLAIN_ROW_HANDLERS.has(p))) throw new TypeError(rowHandlerRefused(p));
        const kids = kind === "popup" ? target.dropped : target.kids;
        if (p === "child") kids.push(args[0]);
        else if (p === "children") kids.push(...args[0]);
        else if (SLOTS.includes(p)) {
          if (slots.has(p)) target.kids[target.kids.indexOf(slots.get(p))] = args[0];
          else target.kids.push(args[0]);
          slots.set(p, args[0]);
          target.with[p] = args;
          target.calls.push([p, ...args]);
        }
        else if (p === "when") return args[0] ? args[1](proxy) : proxy;
        else if (p === "map") return args[0](proxy);
        else {
          target.styles.push(p);
          target.with[p] = args;
          target.calls.push([p, ...args]);
        }
        return proxy;
      };
    },
  });
  return proxy;
}

// herdr's words for a cx used after the call it came with returned
// (gpui-kit, crates/shell/src/scope.rs, StaleContext).
export const STALE_CX = "cx is no longer valid: it was captured during an earlier call and used later. Use cx.spawn or take cx from the callback arguments instead.";

// A fake cx; its timers run when a test calls fire(), tick() or look() (the
// every-timers of `watchMs`, then what they queued), and a sleep ends when
// it calls wake(). bind_keys records the bindings in `bound` and gives what
// `bindKeys` (by default: how many it got) gives or throws; focus_handle
// gives what `focusHandle` gives.
//
// herdr's rule for a cx (gpui-kit, crates/shell/src/typings.rs,
// AsyncContext; scope.rs, with_context): a handler (a key, a click, an
// action, an input's event) gets a cx for that one call, which is stale
// once the call returns; init, cx.spawn's body and a cx.timer callback get
// an AsyncContext, which names no call and stays valid. So call(fn) runs a
// handler `fn` with a cx of its own that goes stale when it returns, and
// every use of a stale cx throws herdr's words; the timers fire(), tick()
// and look() run, and every spawn, get a lasting one, as does the cx this
// returns, which init gets.
export function fakeCx({ bindKeys = (bindings) => bindings.length, focusHandle = notAvailable("focus_handle"), watchMs } = {}) {
  const cx = { later: [], every: [], sleeping: [], bound: [], stopped: 0 };
  // A cx for one call; `lasting`: an AsyncContext, which never goes stale.
  const scope = (lasting) => {
    let valid = true;
    const live = (fn) => (...args) => {
      if (!valid) throw new Error(STALE_CX);
      return fn(...args);
    };
    return {
      end: () => {
        if (!lasting) valid = false;
      },
      bind_keys: live((bindings) => (cx.bound.push(...bindings), bindKeys(bindings))),
      focus_handle: live(() => focusHandle()),
      spawn: live((fn) => Promise.resolve().then(() => fn(scope(true)))),
      sleep: live((ms) => {
        const d = deferred();
        cx.sleeping.push({ ms, ...d });
        return d.promise;
      }),
      timer: {
        after: live((ms, fn) => cx.later.push(fn)),
        // A task whose cancel() takes it out of `every`.
        every: live((ms, fn) => {
          cx.every.push(Object.assign(fn, { ms }));
          return { cancel: () => (cx.every = cx.every.filter((f) => f !== fn)) };
        }),
      },
      notify: live(() => {}),
      stop_propagation: live(() => {
        cx.stopped++;
      }),
      open_url: live((url) => {
        (cx.opened ??= []).push(url);
      }),
    };
  };
  Object.assign(cx, scope(true), {
    // Runs the handler fn with a cx of its own, stale once fn returns.
    call(fn) {
      const own = scope(false);
      try {
        return fn(own);
      } finally {
        own.end();
      }
    },
    async fire() {
      for (const fn of cx.later.splice(0)) fn(scope(true));
      await settle();
    },
    async tick() {
      for (const fn of cx.every) fn(scope(true));
      await settle();
    },
    async look() {
      for (const fn of cx.every.filter((f) => f.ms === watchMs)) fn(scope(true));
      for (const fn of cx.later.splice(0)) fn(scope(true));
      await settle();
    },
    async wake() {
      for (const s of cx.sleeping.splice(0)) s.resolve();
      await settle();
    },
  });
  return cx;
}

function notAvailable(name) {
  return () => {
    throw new Error(`cx.${name} is not available under node`);
  };
}

export const themeFile = (name) => JSON.parse(readFileSync(join(repo, "lib/themes", name), "utf8"));

// A copper theme as theme() gives it, for the colors the tests read: its
// file's ansi0..ansi15 and background, and its colors (foreground among
// them) over them. herdr's resolve (src/settings.rs, herdr 0.1.17) derives
// the panel colors from the background first and lays a file's colors over
// them, so a color the file sets is the file's. What it derives beyond them
// (hover, ring, solid_foreground and the terminals' own colors) is left out
// here: no test of colors reads it. The file's top-level foreground is the
// terminals' (herdr's terminal_foreground), which no mod draws with.
export function copperTheme(mode) {
  const file = themeFile(`copper-${mode}.json`);
  const ansi = Object.fromEntries(file.ansi.map((c, i) => [`ansi${i}`, c]));
  return { ...ansi, background: file.background, ...file.colors };
}

// catppuccin-mocha as theme() gives it, for the colors the tests read. Its
// file sets only the accent beside its terminal colors, so herdr derives the
// rest from its background: resolve in src/settings.rs, herdr 0.1.17, with
// its 32-bit float mix (as copper-design's herdr.py ports it).
const f32 = Math.fround;
const byte = (hex, i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
const mix = (a, b, t) => `#${[0, 1, 2].map((i) => Math.floor(f32(f32(byte(a, i) * f32(1 - f32(t))) + f32(byte(b, i) * f32(t))) + 0.5).toString(16).padStart(2, "0")).join("")}`;
const isLight = (hex) => {
  const [r, g, b] = [0.2126, 0.7152, 0.0722].map((w, i) => f32(f32(w) * f32(byte(hex, i) / 255)));
  return f32(f32(r + g) + b) > 0.5;
};
export function catppuccinTheme() {
  const file = themeFile("catppuccin-mocha.json");
  const bg = file.background;
  const light = isLight(bg);
  const fg = light ? "#1b1b1e" : "#eeeeef";
  const panels = light
    ? { raised: mix(bg, "#000000", 0.035), selected: "#00000012", border: "#00000017", chrome: mix(bg, "#e8e8e2", 0.6) }
    : { raised: mix(bg, "#ffffff", 0.09), selected: "#ffffff17", border: "#ffffff18", chrome: mix(bg, "#000000", 0.32) };
  const ansi = Object.fromEntries(file.ansi.map((c, i) => [`ansi${i}`, c]));
  return { ...ansi, background: bg, surface: bg, foreground: fg, ...panels, muted: mix(bg, fg, light ? 0.66 : 0.6), dim: mix(bg, fg, light ? 0.46 : 0.38), accent: file.ansi[4], ...file.colors };
}
