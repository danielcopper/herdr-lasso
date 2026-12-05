// The chat mod campfire against a fake herdr (tests/herdr-host.mjs), whose
// host a test puts in globalThis.__chatHost. MOD_MAIN points the tests at
// another copy of main.js (src/campfire/main.js, or a broken one to see a test
// fail). The helper process's answers are a recorded sequence (GLOSSARY.md).

import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LIVE_ANSWER, SAVED_CONVERSATION } from "../../plugins/campfire-claude/tests/sequences/conversation.ts";
import { HERDR_GLOBALS, catppuccinTheme, copperTheme, deferred, element, fakeCx, fakeHerdr, rowHandlerRefused, settle, virtualList } from "../herdr-host.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const mainPath = process.env.MOD_MAIN ? resolve(process.env.MOD_MAIN) : join(repo, "mods/campfire/main.js");

fakeHerdr("__chatHost");

const chat = await import(pathToFileURL(mainPath).href);

// The fake herdr: fetch calls wait until a test answers them; terminals() is
// `terminalList`, focused() `focus`, props() `copyProps`, theme()
// `colors`, settings() `{ zoom }`, readTextFile() of the chat's settings
// file `settingsText` (an Error: it rejects with it); each a test may change.
const APP_HOME = "/home/sample-user/.config/herdr-app";
const CHAT_SETTINGS = `${APP_HOME}/campfire/settings.json`;
function fakeHost({ props = { terminal: SAVED_CONVERSATION.terminal }, terminal = SAVED_CONVERSATION.terminal, focus = { terminal: "t9" }, labels = {}, zoom = 1, colors = copperTheme("dark"), settingsText = null } = {}) {
  const calls = [];
  const host = {
    calls,
    settingsText,
    appHome: () => APP_HOME,
    home: () => "/home/sample-user",
    readTextFile: async (path) => {
      assert.equal(path, CHAT_SETTINGS);
      if (host.settingsText instanceof Error) throw host.settingsText;
      return host.settingsText;
    },
    image: (path) => Object.assign(element("image"), { path }),
    copyProps: props,
    focus,
    zoom,
    colors,
    terminalList: [
      { address: terminal, labels: { ...labels } },
      { address: "t9", labels: {} },
    ],
    scrolledToBottom: 0,
    fetch: (url, options) => {
      const d = deferred();
      calls.push({ url, options, ...d });
      return d.promise;
    },
    terminals: () => host.terminalList,
    focused: () => host.focus,
    props: () => host.copyProps,
    settings: () => ({ zoom: host.zoom }),
    theme: () => host.colors,
    div: () => element("div"),
    h_flex: () => element("h_flex"),
    v_flex: () => element("v_flex"),
    "TextView.markdown": (id, text) => Object.assign(element("textview"), { viewId: id, source: text }),
    "Scrollbar.vertical": (id) => Object.assign(element("scrollbar"), { listId: id }),
    v_virtual_list: (...args) => host.laidOut(virtualList(...args)),
    scroll: { y: 0, viewport: 0, content: 0 },
    "VirtualListScrollHandle.new": () => ({
      offset: () => ({ x: 0, y: host.scroll.y }),
      viewport_size: () => ({ width: 0, height: host.scroll.viewport }),
      content_size: () => ({ width: 0, height: host.scroll.content }),
      scroll_to_bottom: () => {
        host.scrolledToBottom++;
        if (host.scroll.drawn) host.scroll.toBottom = true;
        else host.scroll.y = Math.max(0, host.scroll.content - host.scroll.viewport);
      },
    }),
  };
  // With scroll.drawn, as herdr lays a list out (gpui-base virtual_list.rs, herdr 0.1.20): its content is its items'
  // sizes, and a scroll_to_bottom waits for the next list drawn, then brings its last item on screen with the least
  // scroll, its top to the viewport's top where it starts above it, else its bottom to the viewport's bottom.
  host.laidOut = (list) => {
    const scroll = host.scroll;
    if (!scroll.drawn) return list;
    const sizes = Array.isArray(list.sizes) ? list.sizes : Array(list.count).fill(list.sizes);
    scroll.content = sizes.reduce((sum, size) => sum + size, 0);
    if (scroll.toBottom && sizes.length) {
      const top = scroll.content - sizes.at(-1);
      if (top < scroll.y) scroll.y = top;
      else if (scroll.content > scroll.y + scroll.viewport) scroll.y = scroll.content - scroll.viewport;
    }
    scroll.toBottom = false;
    scroll.y = Math.max(0, Math.min(scroll.y, scroll.content - scroll.viewport));
    return list;
  };
  host.answer = async (result) => {
    const call = calls.find((c) => !c.done);
    assert.ok(call, "no open fetch call");
    call.done = true;
    if (result instanceof Error) call.reject(result);
    else call.resolve({ status: result.status, ok: result.status >= 200 && result.status < 300, url: call.url, text: async () => result.body });
    await settle();
  };
  return host;
}

const ok = (body) => ({ status: 200, body });
const { label: LABEL, address: ADDRESS, path: PATH, tokenHeader: TOKEN_HEADER } = SAVED_CONVERSATION;
const OTHER = "http://127.0.0.1:43124#fedcba9876543210fedcba9876543210";
// A fetch call as `<url> <token>`, and what a call to the helper at `address` reads as.
const asked = (call) => `${call.url} ${call.options.headers[TOKEN_HEADER]}`;
const askOf = (address) => address.replace("#", `${PATH} `);

async function openChat(options = {}) {
  const host = fakeHost({ labels: { [LABEL]: ADDRESS }, ...options });
  globalThis.__chatHost = host;
  const view = new chat.default();
  const cx = fakeCx();
  view.init(host.copyProps, cx);
  await settle();
  return { view, cx, host };
}
async function loadedChat(options = {}) {
  const opened = await openChat(options);
  await opened.host.answer(ok(JSON.stringify(SAVED_CONVERSATION.conversation)));
  return opened;
}

// The elements under `el` (itself included) that `test` takes.
const findAll = (el, test) => (el && typeof el === "object" ? [...(test(el) ? [el] : []), ...el.kids.flatMap((k) => findAll(k, test))] : []);
const find = (el, test) => findAll(el, test)[0] ?? null;
const byId = (el, id) => find(el, (e) => e.with.id?.[0] === id);
const textOf = (el) => (typeof el === "string" ? el : el.kids.map(textOf).join(""));
// The list's rows, without the zero-high item that ends the list.
function listOf(tree) {
  const list = find(tree, (e) => e.kind === "vlist");
  if (list?.getKey(list.count - 1) !== chat.END_ID) return list;
  assert.equal(list.sizes.at(-1), 0);
  return { ...list, count: list.count - 1, sizes: list.sizes.slice(0, -1) };
}
const drawnRows = (list) => list.render({ start: 0, end: list.count });
const measuring = (tree) => findAll(byId(tree, "campfire-measure"), (e) => e.with.on_size_change && e.with.id?.[0]?.startsWith("measure-"));
const measureWidth = (tree) => byId(tree, "campfire-measure").with.w[0];
const rowIdOf = (el) => el.with.id[0].slice("measure-".length).split(":")[0];
// herdr calling an element's on_size_change with `size`, and a cx for that call.
const resized = (el, size, cx) => cx.call((own) => el.with.on_size_change[0](size, own));
// One frame of herdr's SizeObserver (herdr-shell materialize.rs, 0.1.20):
// each element being measured reports its size when it differs from the
// last one reported under its id, and an id not drawn in a frame loses that
// state. A row whose heightOf(el) is a number has that height in script
// pixels, its wrapper's row gap added, at `zoom`. Gives how many reported.
const observed = new WeakMap();
function frame(view, cx, heightOf, zoom = 1) {
  const tree = view.render();
  const width = measuring(tree).length ? measureWidth(tree) : 0;
  const last = observed.get(view) ?? new Map();
  const next = new Map();
  let reported = 0;
  for (const el of measuring(tree)) {
    const id = el.with.id[0];
    const height = heightOf(el);
    if (typeof height !== "number") {
      if (last.has(id)) next.set(id, last.get(id));
      continue;
    }
    const size = { width: width * zoom, height: (height + chat.ROW_GAP) * zoom };
    next.set(id, size);
    if (last.get(id)?.width === size.width && last.get(id)?.height === size.height) continue;
    resized(el, size, cx);
    reported++;
  }
  observed.set(view, next);
  return reported;
}
function measureAll(view, cx, heightOf, zoom = 1) {
  for (let i = 0; i < 100; i++) {
    if (!measuring(view.render()).length) return;
    if (!frame(view, cx, heightOf, zoom)) assert.fail("rows still being measured, and none reports again");
  }
  assert.fail("rows still being measured");
}

test("a handler registered from a row of a virtual list throws herdr's words, as herdr refuses it there; outside the rows it is taken", () => {
  const host = fakeHost();
  for (const method of ["on_size_change", "on_click", "on_hover", "on_mouse_down", "on_action"]) {
    const list = host.v_virtual_list("rows", 1, [10], () => "r", () => [element("div")[method](() => {})]);
    assert.throws(() => list.render({ start: 0, end: 1 }), { name: "TypeError", message: rowHandlerRefused(method) }, method);
  }
  assert.doesNotThrow(() => element("div").on_size_change(() => {}));
});

test("the mod and the tests run with only the global names herdr gives a mod", () => {
  assert.deepEqual(Object.getOwnPropertyNames(globalThis).filter((n) => !HERDR_GLOBALS.has(n) && n !== "__chatHost"), []);
});

test("the chat asks the helper process its terminal's label names for the conversation with fetch, its token in a header and not in the address", async () => {
  const { host } = await openChat();
  assert.match(ADDRESS, SAVED_CONVERSATION.addressShape);
  assert.deepEqual(host.calls.map((c) => [c.url, c.options]), [[`http://127.0.0.1:43123${PATH}`, { headers: { [TOKEN_HEADER]: "0123456789abcdef0123456789abcdef" } }]]);
});

test("the recorded sequence's conversation draws as bubbles for the person's messages and commands, and Markdown for the answers and the commands' output, lists, tables and a shell command's output as a code block included", async () => {
  const { view } = await loadedChat();
  const rows = drawnRows(listOf(view.render()));
  const { rows: expected } = SAVED_CONVERSATION.conversation;
  assert.equal(rows.length, expected.length);
  rows.forEach((row, i) => {
    const want = expected[i];
    if (want.kind === "user") {
      const bubble = find(row, (e) => e.with.bg && e.with.rounded);
      assert.ok(find(row, (e) => e.calls.some(([p]) => p === "justify_end")), "a bubble stands at the right");
      assert.equal(textOf(bubble), want.text);
      assert.equal(find(row, (e) => e.kind === "textview"), null);
    } else {
      const text = find(row, (e) => e.kind === "textview");
      assert.equal(text.source, want.text);
      assert.equal(find(row, (e) => e.with.bg), null);
    }
  });
  assert.match(expected[1].text, /\n- `src\/time\.js` rechnet falsch um/);
  assert.match(expected[2].text, /\n\|---\|---\|---\|/);
  assert.deepEqual(expected.filter((r) => r.kind === "output").map((r) => r.id), ["k3", "k5", "b2"]);
  assert.match(expected.find((r) => r.id === "b1").text, /^! npm test/);
  assert.match(expected.find((r) => r.id === "b2").text, /^```\n[\s\S]+\n```$/);
});

test("text in an answer and in a command's output can be selected", async () => {
  const { view } = await loadedChat();
  const answers = drawnRows(listOf(view.render())).flatMap((row) => findAll(row, (e) => e.kind === "textview"));
  assert.equal(answers.length, SAVED_CONVERSATION.conversation.rows.filter((r) => r.kind !== "user").length);
  for (const text of answers) assert.deepEqual(text.with.selectable, [true]);
});

test("an answer's images, inline Markdown or raw <img>, are drawn as links and never loaded", async () => {
  const { view, host } = await openChat();
  const text = 'Sieh ![Diagramm](https://example.com/plan.png) und <img src="https://example.com/foto.png" alt="Foto">.';
  await host.answer(ok(JSON.stringify({ rows: [{ id: "a1", kind: "answer", text }] })));
  const tree = view.render();
  const drawn = [...drawnRows(listOf(tree)), byId(tree, "campfire-measure")].flatMap((el) => findAll(el, (e) => e.kind === "textview"));
  assert.equal(drawn.length, 2);
  for (const t of drawn) assert.equal(t.source, "Sieh [Bild: Diagramm](<https://example.com/plan.png>) und [Bild: Foto](<https://example.com/foto.png>).");
});

test("the list opens at its newest row, and stays hidden until the rows near its end are measured", async () => {
  const { view, cx, host } = await loadedChat();
  const before = host.scrolledToBottom;
  const list = byId(view.render(), "campfire-list");
  assert.ok(list.with.invisible, "hidden while measuring");
  assert.deepEqual(measuring(view.render()).map((e) => e.with.id[0].split(":")[0]), SAVED_CONVERSATION.conversation.rows.map((r) => `measure-${r.id}`));
  measureAll(view, cx, () => 60);
  const shown = view.render();
  assert.equal(byId(shown, "campfire-list").with.invisible, undefined, "shown once measured");
  assert.ok(host.scrolledToBottom > before, "kept at its newest row while measured");
  assert.equal(listOf(shown).with.track_scroll[0], view.scroll);
});

test("of a long conversation the rows near its end are measured first, and the list shows once they are", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, kind: i % 2 ? "answer" : "user", text: `Zeile ${i}` }));
  const { view, cx, host } = await openChat();
  await host.answer(ok(JSON.stringify({ rows })));
  const first = measuring(view.render());
  assert.deepEqual(first.map((e) => e.with.id[0].split(":")[0]), rows.slice(-12).map((r) => `measure-${r.id}`));
  const oldest = rowIdOf(first[0]);
  const newest = (el) => (rowIdOf(el) === oldest ? null : 30);
  frame(view, cx, newest);
  frame(view, cx, newest);
  assert.ok(byId(view.render(), "campfire-list").with.invisible, "hidden while one of the newest rows is not measured");
  frame(view, cx, () => 30);
  assert.equal(frame(view, cx, (el) => (rowIdOf(el) === oldest ? 30 : null)), 1);
  const next = view.render();
  assert.equal(byId(next, "campfire-list").with.invisible, undefined);
  assert.deepEqual(measuring(next).map((e) => e.with.id[0].split(":")[0]), rows.slice(-24, -12).map((r) => `measure-${r.id}`));
});

const HEIGHTS = { u1: 38, a2: 96, a4: 140, c1: 38, u2: 38, a5: 44, k1: 38, k3: 180, k4: 38, k5: 22, b1: 38, b2: 110 };
const heightOf = (el) => HEIGHTS[rowIdOf(el)];
const placedAsMeasured = () => SAVED_CONVERSATION.conversation.rows.map((r) => HEIGHTS[r.id] + 12);

test("a row's measured height follows the zoom, so the list places its rows the same at every zoom: no overlap, no gap", async () => {
  const placed = [];
  for (const zoom of [1, 1.5, 2]) {
    const { view, cx, host } = await loadedChat();
    host.zoom = zoom;
    resized(view.render(), { width: 500 * zoom, height: 800 * zoom }, cx);
    assert.equal(measureWidth(view.render()), 500, `measured at the list's width at zoom ${zoom}`);
    measureAll(view, cx, heightOf, zoom);
    placed.push(listOf(view.render()).sizes);
  }
  for (const sizes of placed) assert.deepEqual(sizes, placedAsMeasured());
});

test("a zoom change on an open chat measures its rows anew, and places them as before", async () => {
  const { view, cx, host } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, heightOf);
  assert.deepEqual(listOf(view.render()).sizes, placedAsMeasured());
  host.zoom = 2;
  resized(view.render(), { width: 500, height: 800 }, cx);
  const again = view.render();
  assert.equal(measuring(again).length, SAVED_CONVERSATION.conversation.rows.length);
  assert.equal(measureWidth(again), 250);
  measureAll(view, cx, heightOf, 2);
  assert.deepEqual(listOf(view.render()).sizes, placedAsMeasured());
});

test("a width change after the list first showed keeps it shown, its rows at their last heights while they are measured anew", async () => {
  const { view, cx } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, heightOf);
  resized(view.render(), { width: 700, height: 800 }, cx);
  const tree = view.render();
  assert.equal(measuring(tree).length, SAVED_CONVERSATION.conversation.rows.length, "measured anew");
  assert.equal(byId(tree, "campfire-list").with.invisible, undefined);
  assert.deepEqual(listOf(tree).sizes, placedAsMeasured());
});

test("a row is measured in the shape it is drawn in: the drawn row's wrappers, at the list's width", async () => {
  const { view, cx } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  const tree = view.render();
  const shape = (el) => (typeof el === "string" ? el : { kind: el.kind, calls: el.calls.filter(([p]) => p !== "id"), kids: el.kids.map(shape) });
  const drawn = drawnRows(listOf(tree));
  const { rows } = SAVED_CONVERSATION.conversation;
  assert.equal(measuring(tree).length, rows.length);
  rows.forEach((row, i) => {
    const measured = byId(byId(tree, "campfire-measure"), `measure-${row.id}:${row.text.length}`);
    assert.deepEqual(measured.with.w, [500], row.id);
    assert.deepEqual(shape(measured.kids[0]), shape(drawn[i]), row.id);
  });
});

test("a row stays measured until two reports in a row agree, and is placed at the height they agree on", async () => {
  const { view, cx } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  const seen = new Set();
  const firstTaller = (el) => (seen.has(rowIdOf(el)) ? heightOf(el) : (seen.add(rowIdOf(el)), heightOf(el) + 50));
  frame(view, cx, firstTaller);
  const { rows } = SAVED_CONVERSATION.conversation;
  assert.deepEqual(measuring(view.render()).map(rowIdOf), rows.map((r) => r.id), "still measured after a first report");
  measureAll(view, cx, firstTaller);
  assert.deepEqual(listOf(view.render()).sizes, placedAsMeasured());
});

test("a report from a row measured at the column's former width does not count toward its height at the new one", async () => {
  const { view, cx } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  const [former] = measuring(view.render());
  resized(view.render(), { width: 700, height: 800 }, cx);
  const [current] = measuring(view.render());
  resized(former, { width: 500, height: 50 }, cx);
  resized(current, { width: 700, height: 50 }, cx);
  assert.equal(measuring(view.render())[0].with.id[0].split(":")[0], current.with.id[0].split(":")[0], "still measured");
  assert.equal(listOf(view.render()).sizes[0], chat.ESTIMATED_HEIGHT + chat.ROW_GAP);
});

test("a row of Markdown over 4 KiB, which herdr parses after its first layout, stays measured once placed, and a later report replaces its height", async () => {
  const { view, cx, host } = await openChat();
  const rows = [{ id: "kept", kind: "answer", text: "x".repeat(4096) }, { id: "late", kind: "answer", text: "ü".repeat(2049) }];
  await host.answer(ok(JSON.stringify({ rows })));
  const frames = {};
  const unparsedThenSettled = (el) => {
    const id = rowIdOf(el);
    frames[id] = (frames[id] ?? 0) + 1;
    return id === "late" && frames[id] > 3 ? 400 : 100;
  };
  for (let i = 0; i < 6; i++) frame(view, cx, unparsedThenSettled);
  const tree = view.render();
  assert.equal(byId(tree, "campfire-list").with.invisible, undefined);
  assert.deepEqual(listOf(tree).sizes, [100 + chat.ROW_GAP, 400 + chat.ROW_GAP]);
  assert.deepEqual(measuring(tree).map(rowIdOf), ["late"], "4096 bytes parse at once; 4098 do not");
});

test(`a row whose reports keep alternating is placed at its last one after ${chat.MEASURE_REPORTS} reports, so the list does not stay hidden`, async () => {
  const { view, cx } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  const reports = {};
  const alternating = (el) => {
    const id = rowIdOf(el);
    reports[id] = (reports[id] ?? 0) + 1;
    return id === "a2" ? [96, 120][reports[id] % 2] : heightOf(el);
  };
  measureAll(view, cx, alternating);
  const tree = view.render();
  assert.equal(byId(tree, "campfire-list").with.invisible, undefined);
  assert.equal(listOf(tree).sizes[1], [96, 120][chat.MEASURE_REPORTS % 2] + chat.ROW_GAP);
});

test("a new conversation in the terminal, its rows' ids and texts as before, is measured afresh", async () => {
  const { view, cx, host } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, heightOf);
  host.terminalList[0].labels[LABEL] = OTHER;
  await cx.tick();
  await host.answer(ok(JSON.stringify(SAVED_CONVERSATION.conversation)));
  const tree = view.render();
  const { rows } = SAVED_CONVERSATION.conversation;
  assert.deepEqual(measuring(tree).map(rowIdOf), rows.map((r) => r.id));
  assert.deepEqual(listOf(tree).sizes, rows.map(() => chat.ESTIMATED_HEIGHT + chat.ROW_GAP), "no height kept from before");
  assert.ok(byId(tree, "campfire-list").with.invisible);
  measureAll(view, cx, (el) => heightOf(el) + 4);
  assert.deepEqual(listOf(view.render()).sizes, placedAsMeasured().map((h) => h + 4));
});

test("a later conversation, from a new helper process of the terminal, stays hidden until its newest rows are measured", async () => {
  const { view, cx, host } = await loadedChat();
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, heightOf);
  assert.equal(byId(view.render(), "campfire-list").with.invisible, undefined);
  host.terminalList[0].labels[LABEL] = OTHER;
  await cx.tick();
  await host.answer(ok(JSON.stringify({ rows: [{ id: "n1", kind: "answer", text: "Ein neues Gespräch." }] })));
  assert.ok(byId(view.render(), "campfire-list").with.invisible, "hidden while its newest row is not measured");
  measureAll(view, cx, () => 40);
  assert.equal(byId(view.render(), "campfire-list").with.invisible, undefined);
});

test("scrolled up, the list stays where it is as rows are measured; back at its end, it follows them again", async () => {
  const { view, cx, host } = await loadedChat();
  Object.assign(host.scroll, { y: 1500, viewport: 500, content: 2000 });
  await cx.tick();
  host.scroll.y = 1000;
  await cx.tick();
  const before = host.scrolledToBottom;
  measureAll(view, cx, heightOf);
  assert.equal(host.scrolledToBottom, before, "left where it was");
  host.scroll.y = 1500;
  await cx.tick();
  resized(view.render(), { width: 700, height: 800 }, cx);
  measureAll(view, cx, heightOf);
  assert.ok(host.scrolledToBottom > before, "follows again at its end");
});

test("without a terminal in its props the chat belongs to the terminal that has the keyboard when it opens, for as long as it stays open", async () => {
  const { cx, host } = await openChat({ props: {}, focus: { terminal: SAVED_CONVERSATION.terminal } });
  assert.equal(host.calls.length, 1);
  await host.answer(ok(JSON.stringify(SAVED_CONVERSATION.conversation)));
  host.focus = { terminal: "t9" };
  host.terminalList[1].labels[LABEL] = OTHER;
  await cx.tick();
  assert.deepEqual(host.calls.map(asked), [askOf(ADDRESS), askOf(ADDRESS).replace(" ", "?version=1 ")], "nothing asked of t9's helper");
});

test("the chat says when it has no terminal, when its terminal has no helper process, while it loads, when the helper cannot be reached or does not answer in time, and when the conversation is empty", async () => {
  const said = (view) => textOf(byId(view.render(), "campfire-notice"));
  const lone = await openChat({ props: {}, focus: { terminal: null } });
  assert.equal(said(lone.view), chat.NOTICES.noTerminal);
  assert.deepEqual(lone.host.calls, []);
  const { view, cx, host } = await openChat({ labels: {} });
  assert.equal(said(view), "Dieses Terminal hat keinen Helper-Prozess von campfire-claude.");
  assert.deepEqual(host.calls, []);
  host.terminalList[0].labels[LABEL] = ADDRESS;
  await cx.tick();
  assert.equal(said(view), chat.NOTICES.loading);
  await host.answer(new Error("error sending request for url (http://127.0.0.1:43123/conversation): Connection refused (os error 111)"));
  assert.equal(said(view), chat.NOTICES.failed("error sending request for url (http://127.0.0.1:43123/conversation): Connection refused (os error 111)"));
  host.terminalList[0].labels[LABEL] = OTHER;
  await cx.tick();
  await host.answer({ status: 502, body: "" });
  assert.equal(said(view), chat.NOTICES.failed("der Helper-Prozess antwortete mit 502"));
  host.terminalList[0].labels[LABEL] = ADDRESS;
  await cx.tick();
  assert.deepEqual(cx.sleeping.map((s) => s.ms), [15000, 15000, 15000]);
  await cx.wake();
  assert.equal(said(view), chat.NOTICES.failed("keine Antwort nach 15 s"));
  await host.answer(ok(JSON.stringify(SAVED_CONVERSATION.conversation)));
  assert.equal(said(view), chat.NOTICES.failed("keine Antwort nach 15 s"), "an answer after the time is dropped");
  host.terminalList[0].labels[LABEL] = OTHER;
  await cx.tick();
  await host.answer(ok('{"rows":[]}'));
  assert.equal(said(view), chat.NOTICES.empty);
  delete host.terminalList[0].labels[LABEL];
  await cx.tick();
  assert.equal(said(view), chat.NOTICES.noHelper);
});

test("the chat takes a label only as a helper process's address, on 127.0.0.1 with a token, and no terminal of another machine yet: else its terminal has no helper process", async () => {
  const token = ADDRESS.split("#")[1];
  const refused = [
    "file:///etc/passwd", `https://127.0.0.1:43123#${token}`, `http://localhost:43123#${token}`, `http://127.0.0.1.example.com:43123#${token}`,
    `http://127.0.0.1:43123/other#${token}`, `http://127.0.0.1:43123#${token.toUpperCase()}`, `http://127.0.0.1:43123#${token.slice(1)}`,
    `http://127.0.0.1:123456#${token}`, `http://127.0.0.1:43123/${token}`, "http://127.0.0.1:43123", `${ADDRESS}\n`, `${ADDRESS} other`,
  ];
  for (const label of refused) {
    const { view, host } = await openChat({ labels: { [LABEL]: label } });
    assert.equal(textOf(byId(view.render(), "campfire-notice")), chat.NOTICES.noHelper, label);
    assert.deepEqual(host.calls, [], label);
  }
  const remote = `laptop/${SAVED_CONVERSATION.terminal}`;
  const { view, host } = await openChat({ props: { terminal: remote }, terminal: remote });
  assert.equal(textOf(byId(view.render(), "campfire-notice")), chat.NOTICES.noHelper);
  assert.deepEqual(host.calls, []);
});

test("where the helper process answers with an error, the chat gives its words as the reason", async () => {
  const { view, host } = await openChat();
  await host.answer({ status: 500, body: '{"error":"EISDIR: illegal operation on a directory, read"}' });
  assert.equal(textOf(byId(view.render(), "campfire-notice")), chat.NOTICES.failed("EISDIR: illegal operation on a directory, read"));
});

test("a new helper process of the terminal is read anew; an answer for one that is gone is dropped", async () => {
  const { view, cx, host } = await openChat();
  host.terminalList[0].labels[LABEL] = OTHER;
  await cx.tick();
  assert.deepEqual(host.calls.map(asked), [askOf(ADDRESS), askOf(OTHER)]);
  await host.answer(ok(JSON.stringify(SAVED_CONVERSATION.conversation)));
  assert.equal(textOf(byId(view.render(), "campfire-notice")), chat.NOTICES.loading);
  await host.answer(ok(JSON.stringify({ rows: [{ id: "x", kind: "answer", text: "Neu." }] })));
  assert.deepEqual(drawnRows(listOf(view.render())).map((row) => find(row, (e) => e.kind === "textview").source), ["Neu."]);
});

test("the chat says when it could not read some of the rows it received, below those it could, or in their place", async () => {
  const { view, cx, host } = await openChat();
  assert.equal(byId(view.render(), "campfire-dropped"), null);
  const rows = [{ id: "x", kind: "answer", text: "Neu." }, { id: 3, kind: "answer", text: "kaputt" }, { id: "y", kind: "tool", text: "?" }, null];
  await host.answer(ok(JSON.stringify({ rows })));
  const tree = view.render();
  assert.deepEqual(drawnRows(listOf(tree)).map((row) => find(row, (e) => e.kind === "textview").source), ["Neu."]);
  assert.equal(textOf(byId(tree, "campfire-dropped")), "3 Zeilen des Gesprächs waren nicht lesbar und fehlen.");
  host.terminalList[0].labels[LABEL] = OTHER;
  await cx.tick();
  await host.answer(ok(JSON.stringify({ rows: [{ id: 4, kind: "user", text: "kaputt" }] })));
  const alone = view.render();
  assert.equal(textOf(byId(alone, "campfire-notice")), "1 Zeile des Gesprächs war nicht lesbar und fehlt.");
  assert.equal(byId(alone, "campfire-dropped"), null);
  host.terminalList[0].labels[LABEL] = ADDRESS;
  await cx.tick();
  await host.answer(ok(JSON.stringify(SAVED_CONVERSATION.conversation)));
  assert.equal(byId(view.render(), "campfire-dropped"), null);
});

test("each draw takes its colors from the theme it draws in: copper-dark, catppuccin-mocha, copper-light", async () => {
  const { view, cx, host } = await loadedChat();
  measureAll(view, cx, () => 40);
  for (const colors of [copperTheme("dark"), catppuccinTheme(), copperTheme("light")]) for (const n of ["dim", "border", "working"]) assert.match(colors[n], /^#/, n);
  host.settingsText = '{"thinking":"shown","x":';
  await cx.tick();
  await host.answer(ok(JSON.stringify({ ...LIVE_ANSWER.served.writing, version: 1 })));
  assert.ok(drawnRows(listOf(view.render())).some((row) => find(row, (e) => e.kind === "image")), "the working line is drawn");
  for (const [name, colors] of [["copper-dark", copperTheme("dark")], ["catppuccin-mocha", catppuccinTheme()], ["copper-light", copperTheme("light")]]) {
    host.colors = colors;
    const tree = view.render();
    const drawn = [tree, ...drawnRows(listOf(tree))].flatMap((el) => findAll(el, () => true));
    const used = drawn.flatMap((e) => ["bg", "text_color", "border_color"].filter((p) => e.with[p]).map((p) => e.with[p][0]));
    assert.ok(used.length > 0);
    const named = new Set(["surface", "raised", "foreground", "muted", "dim", "border", "working"].map((n) => colors[n]));
    assert.deepEqual(used.filter((c) => !named.has(c)), [], name);
    assert.ok(used.every((c) => /^#[0-9a-f]{6,8}$/.test(c)), name);
  }
});

// A chat of LIVE_ANSWER's session, loaded as the helper first serves it.
async function liveChat(options = {}, first = LIVE_ANSWER.served.thinking) {
  const opened = await openChat(options);
  await opened.host.answer(ok(JSON.stringify(first)));
  return opened;
}
// The chat asking again, as it does LIVE_MS after a busy answer (`soon`) or at the next watch, and the helper's answer.
async function polled({ cx, host }, body, soon = true) {
  if (soon) await cx.fire();
  else await cx.tick();
  await host.answer(ok(JSON.stringify(body)));
}
// What each item of the list shows: a bubble's text, a thinking's line and text, an answer's Markdown, the working line's image and words.
function shown(view) {
  return drawnRows(listOf(view.render())).map((row) => {
    const image = find(row, (e) => e.kind === "image");
    const views = findAll(row, (e) => e.kind === "textview").map((v) => v.source);
    return [image ? `[${image.path}]` : "", textOf(row), ...views].filter(Boolean).join(" | ");
  });
}
const LIVE_ROWS = LIVE_ANSWER.served.writing.live.rows;
const ANSWERED = LIVE_ROWS.at(-1).text;
const SAVED_SHOWN = LIVE_ANSWER.served.thinking.rows.map((r) => (r.kind === "user" ? r.text : r.text));
const writing = (text) => ({ version: 1, live: { ...LIVE_ANSWER.served.writing.live, rows: [...LIVE_ROWS.slice(0, -1), { ...LIVE_ROWS.at(-1), text }] } });

test("text that arrives in pieces appears piece by piece, and ends as the row the saved conversation holds, at the height it was measured at", async () => {
  const live = await liveChat();
  const { view, cx, host } = live;
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, () => 40);
  await polled(live, writing("Ja: "));
  assert.deepEqual(shown(view).slice(-2), ["Ja: ", "[mods/campfire/fire.gif] | Arbeitet"]);
  await polled(live, writing(ANSWERED.slice(0, 20)));
  assert.equal(shown(view).at(-2), ANSWERED.slice(0, 20));
  await polled(live, writing(ANSWERED));
  assert.equal(shown(view).at(-2), ANSWERED);
  measureAll(view, cx, (el) => (rowIdOf(el) === "answer-1" ? 66 : 40));
  assert.deepEqual(host.calls.slice(1).map((c) => c.url), Array(3).fill(`http://127.0.0.1:43123${PATH}?version=1`), "asked with its version, so the rows are left out");
  await polled(live, LIVE_ANSWER.served.written);
  const { rows } = LIVE_ANSWER.served.written;
  const tree = view.render();
  assert.deepEqual(drawnRows(listOf(tree)).length, rows.length, "the live row is gone, the working line too");
  assert.equal(shown(view).at(-1), ANSWERED);
  assert.equal(listOf(tree).getKey(rows.length - 1), "a9");
  assert.equal(listOf(tree).sizes.at(-1), 66 + chat.ROW_GAP);
  assert.deepEqual(measuring(tree).map(rowIdOf), [], "the saved row takes the live row's height");
});

test("the list stays at its end while text arrives, stops following once it is scrolled up, before the next piece too, and follows again back at its end", async () => {
  const live = await liveChat();
  const { view, cx, host } = live;
  measureAll(view, cx, () => 40);
  Object.assign(host.scroll, { viewport: 500, content: 2000 });
  let before = host.scrolledToBottom;
  await polled(live, writing("Ja: "));
  assert.ok(host.scrolledToBottom > before, "kept at its end as a piece arrives");
  assert.equal(host.scroll.y, 1500);
  before = host.scrolledToBottom;
  await polled(live, writing("Ja: "));
  assert.equal(host.scrolledToBottom, before, "an answer that changes nothing leaves the list alone");
  host.scroll.y = 1000;
  await polled(live, writing(ANSWERED.slice(0, 20)));
  measureAll(view, cx, () => 60);
  await polled(live, writing(ANSWERED));
  assert.equal(host.scrolledToBottom, before, "left where it was scrolled to");
  assert.equal(host.scroll.y, 1000);
  host.scroll.y = 1500;
  await polled(live, LIVE_ANSWER.served.written);
  assert.ok(host.scrolledToBottom > before, "follows again at its end");
});

test("at its end, the list keeps following when what it holds gets shorter, as when the working line goes", async () => {
  const live = await liveChat();
  const { view, cx, host } = live;
  measureAll(view, cx, () => 40);
  Object.assign(host.scroll, { viewport: 500, content: 2000 });
  await polled(live, writing("Ja: "));
  assert.equal(host.scroll.y, 1500);
  Object.assign(host.scroll, { y: 1464, content: 1964 });
  const before = host.scrolledToBottom;
  await polled(live, writing(ANSWERED));
  assert.ok(host.scrolledToBottom > before);
});

test("when an answer ends, the list stays at its end, also where the saved answer is taller than the list", async () => {
  const live = await liveChat();
  const { view, cx, host } = live;
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, () => 40);
  Object.assign(host.scroll, { drawn: true, viewport: 200 });
  await polled(live, writing(ANSWERED));
  measureAll(view, cx, (el) => (rowIdOf(el) === "answer-1" ? 600 : 40));
  const atEnd = () => {
    view.render();
    return host.scroll.y === host.scroll.content - host.scroll.viewport;
  };
  assert.ok(atEnd(), "at its end while the answer is written");
  await polled(live, LIVE_ANSWER.served.written);
  assert.ok(atEnd(), "at the end of the saved answer, not at its start");
  const list = find(view.render(), (e) => e.kind === "vlist");
  assert.equal(list.getKey(list.count - 1), chat.END_ID);
  const end = list.render({ start: list.count - 1, end: list.count });
  assert.deepEqual([end.length, end[0].kids], [1, []], "the end draws as nothing");
});

test("a growing answer shows its new text together with the height measured for it, and until then the text it had", async () => {
  const live = await liveChat();
  const { view, cx } = live;
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, () => 40);
  await polled(live, writing("Ja: "));
  measureAll(view, cx, () => 40);
  const answer = () => [shown(view).at(-2), listOf(view.render()).sizes.at(-2)];
  assert.deepEqual(answer(), ["Ja: ", 40 + chat.ROW_GAP]);
  await polled(live, writing(ANSWERED));
  assert.deepEqual(answer(), ["Ja: ", 40 + chat.ROW_GAP], "the new text waits for its height");
  assert.equal(frame(view, cx, (el) => (rowIdOf(el) === "answer-1" ? 66 : 40)), 1, "measured meanwhile");
  assert.deepEqual(answer(), ["Ja: ", 40 + chat.ROW_GAP], "and goes on waiting while its first report is not yet its height");
  measureAll(view, cx, (el) => (rowIdOf(el) === "answer-1" ? 66 : 40));
  assert.deepEqual(answer(), [ANSWERED, 66 + chat.ROW_GAP]);
});

test("a saved answer that takes the place of a live one still being measured shows the live text last measured, at its height, until it is measured", async () => {
  const live = await liveChat();
  const { view, cx } = live;
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, () => 40);
  await polled(live, writing("Ja: "));
  measureAll(view, cx, () => 40);
  await polled(live, writing(ANSWERED));
  await polled(live, LIVE_ANSWER.served.written);
  const answer = () => [shown(view).at(-1), listOf(view.render()).sizes.at(-1)];
  assert.deepEqual(answer(), ["Ja: ", 40 + chat.ROW_GAP]);
  assert.equal(listOf(view.render()).getKey(LIVE_ANSWER.served.written.rows.length - 1), "a9");
  measureAll(view, cx, (el) => (rowIdOf(el) === "a9" ? 66 : 40));
  assert.deepEqual(answer(), [ANSWERED, 66 + chat.ROW_GAP]);
});

test('a thinking streams open, then folds to one line with its duration, by default and with "folds"; a click opens it, another folds it again', async () => {
  for (const settingsText of [null, '{"thinking":"folds"}']) {
    const live = await liveChat({ settingsText });
    const { view, cx } = live;
    assert.deepEqual(shown(view).at(-2), "Denkt … | Ich lese erst die Funktion.");
    await polled(live, LIVE_ANSWER.served.writing);
    assert.deepEqual(shown(view).slice(-4, -1), ["▸ Gedacht · 3 s", "▸ Gedacht · 9 s", ANSWERED]);
    const list = listOf(view.render());
    cx.call((own) => list.with.on_item_click[0]("thinking-1", own));
    assert.deepEqual(shown(view).slice(-4, -2), ["▾ Gedacht · 3 s | Ich lese erst die Funktion.", "▸ Gedacht · 9 s"]);
    cx.call((own) => list.with.on_item_click[0]("thinking-1", own));
    cx.call((own) => list.with.on_item_click[0]("a1", own));
    assert.deepEqual(shown(view).slice(-4, -2), ["▸ Gedacht · 3 s", "▸ Gedacht · 9 s"]);
    await polled(live, LIVE_ANSWER.served.written);
    assert.deepEqual(shown(view).slice(-3), ["▸ Gedacht · 3 s", "▸ Gedacht · 9 s", ANSWERED], "kept before the saved answer");
  }
});

test('with "shown" a thinking stays open once it has ended; with "hidden" none shows, while it lasts or after', async () => {
  const open = await liveChat({ settingsText: '{"thinking":"shown"}' });
  await polled(open, LIVE_ANSWER.served.written);
  assert.deepEqual(shown(open.view).slice(-3), ["▾ Gedacht · 3 s | Ich lese erst die Funktion.", "▾ Gedacht · 9 s | Minuten fehlen noch.", ANSWERED]);
  const hidden = await liveChat({ settingsText: '{"thinking":"hidden"}' });
  assert.deepEqual(shown(hidden.view), [...SAVED_SHOWN, "[mods/campfire/fire.gif] | Arbeitet"]);
  await polled(hidden, LIVE_ANSWER.served.writing);
  assert.deepEqual(shown(hidden.view).slice(-2), [ANSWERED, "[mods/campfire/fire.gif] | Arbeitet"]);
  await polled(hidden, LIVE_ANSWER.served.written);
  assert.deepEqual(shown(hidden.view), [...SAVED_SHOWN, ANSWERED]);
});

test("a change of the settings file shows at the next watch", async () => {
  const live = await liveChat();
  await polled(live, LIVE_ANSWER.served.written);
  live.host.settingsText = '{"thinking":"hidden"}';
  await live.cx.tick();
  assert.deepEqual(shown(live.view), [...SAVED_SHOWN, ANSWERED]);
});

test("the chat names a problem of its settings file in a line below the conversation, and thinking folds as by default", async () => {
  const name = "~/.config/herdr-app/campfire/settings.json";
  const cases = [
    ['{"thinking":"open"}', `„thinking“ in ${name} ist "open", nicht "shown", "folds" oder "hidden"; es gilt "folds"`],
    ["{", /ist kein gültiges JSON: /],
    ["[]", `${name}: Oben muss ein Objekt stehen`],
    [new Error("permission denied\nmore"), `${name} ließ sich nicht lesen: permission denied`],
  ];
  for (const [settingsText, problem] of cases) {
    const live = await liveChat({ settingsText });
    await polled(live, LIVE_ANSWER.served.written);
    const said = textOf(byId(live.view.render(), "campfire-settings"));
    if (problem instanceof RegExp) assert.match(said, problem);
    else assert.equal(said, problem);
    assert.deepEqual(shown(live.view).slice(-3, -1), ["▸ Gedacht · 3 s", "▸ Gedacht · 9 s"]);
  }
  for (const settingsText of [null, "{}", '{"thinking":"folds"}']) {
    const fine = await liveChat({ settingsText });
    assert.equal(byId(fine.view.render(), "campfire-settings"), null, String(settingsText));
  }
});

test("the working line with the fire stands below the newest row while the session is busy, and goes when it is idle", async () => {
  const live = await liveChat();
  const { view, host } = live;
  const list = listOf(view.render());
  assert.equal(list.getKey(list.count - 1), chat.WORKING_ID);
  assert.equal(shown(view).at(-1), "[mods/campfire/fire.gif] | Arbeitet");
  assert.equal(list.sizes.at(-1), 24 + 12);
  const gif = find(drawnRows(list).at(-1), (e) => e.kind === "image");
  assert.deepEqual([gif.with.w, gif.with.h], [[28], [24]]);
  assert.ok(statSync(join(repo, gif.path)).isFile(), "the GIF is in the mod folder");
  await polled(live, { ...LIVE_ANSWER.served.writing, live: { ...LIVE_ANSWER.served.writing.live, state: "waiting" } });
  assert.ok(!shown(view).some((s) => s.includes("fire.gif")), "not while it waits on the person");
  await polled(live, LIVE_ANSWER.served.written, false);
  assert.ok(!shown(view).some((s) => s.includes("fire.gif")));
});

test("while the session is busy the chat asks again after a short while; idle, at each watch", async () => {
  const live = await liveChat();
  const { cx, host } = live;
  assert.deepEqual(cx.later.length, 1, "asks again soon");
  await polled(live, LIVE_ANSWER.served.written);
  assert.deepEqual(cx.later.length, 0, "idle: no sooner than the next watch");
  await cx.tick();
  assert.equal(host.calls.filter((c) => !c.done).length, 1);
});

test("when the helper process stops answering, the chat keeps the saved conversation, names why in a line below it, drops the live rows and the working line, and asks again only at the next watch; once it answers, the line goes", async () => {
  const live = await liveChat();
  const { view, cx, host } = live;
  await polled(live, LIVE_ANSWER.served.writing);
  await cx.fire();
  await host.answer(new Error("connection refused"));
  const tree = view.render();
  assert.deepEqual(shown(view), SAVED_SHOWN);
  assert.equal(textOf(byId(tree, "campfire-unreachable")), chat.NOTICES.failed("connection refused"));
  assert.equal(byId(tree, "campfire-no-live"), null);
  assert.equal(cx.later.length, 0, "no sooner than the next watch");
  await cx.tick();
  await host.answer({ status: 500, body: JSON.stringify({ error: "boom" }) });
  assert.equal(textOf(byId(view.render(), "campfire-unreachable")), chat.NOTICES.failed("boom"));
  await polled(live, LIVE_ANSWER.served.writing, false);
  assert.equal(byId(view.render(), "campfire-unreachable"), null);
  assert.deepEqual(shown(view).slice(-2), [ANSWERED, "[mods/campfire/fire.gif] | Arbeitet"]);
});

test("an idle chat whose helper process answers again after it stopped, with nothing changed, drops the line that it stopped answering", async () => {
  const { view, cx, host } = await liveChat({}, LIVE_ANSWER.served.written);
  await cx.tick();
  await host.answer({ status: 500, body: JSON.stringify({ error: "boom" }) });
  assert.equal(textOf(byId(view.render(), "campfire-unreachable")), chat.NOTICES.failed("boom"));
  await cx.tick();
  await host.answer(ok(JSON.stringify({ version: LIVE_ANSWER.served.written.version, live: LIVE_ANSWER.served.written.live })));
  assert.equal(byId(view.render(), "campfire-unreachable"), null);
});

test("with no message from the Claude Code mod the chat shows the saved conversation, follows its changes, and says that live updates are missing", async () => {
  const { view, cx, host } = await loadedChat();
  const tree = view.render();
  assert.equal(drawnRows(listOf(tree)).length, SAVED_CONVERSATION.conversation.rows.length);
  assert.equal(textOf(byId(tree, "campfire-no-live")), chat.NOTICES.noLive);
  assert.equal(chat.NOTICES.noLive, "Live-Updates fehlen: campfire-claude meldet sich nicht. Das Gespräch zeigt den gespeicherten Stand.");
  const later = { ...SAVED_CONVERSATION.conversation, version: 2, rows: [...SAVED_CONVERSATION.conversation.rows, { id: "u9", kind: "user", text: "Noch da?" }], live: { connected: false, state: "busy", rows: [] } };
  await cx.tick();
  await host.answer(ok(JSON.stringify(later)));
  assert.equal(shown(view).at(-1), "Noch da?", "no working line without the mod");
  await cx.tick();
  await host.answer(ok(JSON.stringify({ version: 2, live: { connected: true, state: "idle", rows: [] } })));
  assert.equal(byId(view.render(), "campfire-no-live"), null);
  assert.equal(shown(view).at(-1), "Noch da?");
});

test("a click that opens or folds a thinking measures it again, and the list takes its new height", async () => {
  const live = await liveChat();
  const { view, cx } = live;
  await polled(live, LIVE_ANSWER.served.writing);
  measureAll(view, cx, () => 40);
  const sizeOf = (id) => {
    const list = listOf(view.render());
    return list.sizes[[...Array(list.count).keys()].find((i) => list.getKey(i) === id)];
  };
  const click = (id) => cx.call((own) => listOf(view.render()).with.on_item_click[0](id, own));
  const shownOf = (id) => {
    const list = listOf(view.render());
    return shown(view)[[...Array(list.count).keys()].find((i) => list.getKey(i) === id)];
  };
  assert.equal(sizeOf("thinking-1"), 40 + chat.ROW_GAP);
  click("thinking-1");
  assert.ok(measuring(view.render()).map(rowIdOf).includes("thinking-1"), "measured open");
  assert.deepEqual([shownOf("thinking-1"), sizeOf("thinking-1")], ["▸ Gedacht · 3 s", 40 + chat.ROW_GAP], "folded until its open height is known");
  measureAll(view, cx, (el) => (rowIdOf(el) === "thinking-1" ? 90 : 40));
  assert.deepEqual([shownOf("thinking-1"), sizeOf("thinking-1")], ["▾ Gedacht · 3 s | Ich lese erst die Funktion.", 90 + chat.ROW_GAP]);
  click("thinking-1");
  assert.equal(sizeOf("thinking-1"), 40 + chat.ROW_GAP, "folded, at its folded height again");
});

test("a saved answer whose text differs from the live one it replaces is measured anew, not given the live row's height", async () => {
  const live = await liveChat();
  const { view, cx } = live;
  resized(view.render(), { width: 500, height: 800 }, cx);
  measureAll(view, cx, () => 40);
  await polled(live, writing("Etwas anderes."));
  measureAll(view, cx, (el) => (rowIdOf(el) === "answer-1" ? 66 : 40));
  await polled(live, LIVE_ANSWER.served.written);
  const tree = view.render();
  assert.ok(measuring(tree).map(rowIdOf).includes("a9"));
  assert.notEqual(listOf(tree).sizes.at(-1), 66 + chat.ROW_GAP);
});

test("a busy session with no rows yet shows the working line, not the line of an empty conversation", async () => {
  const { view } = await liveChat({}, { version: 1, rows: [], live: { connected: true, state: "busy", rows: [] } });
  const tree = view.render();
  assert.equal(byId(tree, "campfire-notice"), null);
  const list = listOf(tree);
  assert.deepEqual([list.count, list.getKey(0)], [1, chat.WORKING_ID]);
});

test("the strip that live updates are missing stands only below a conversation: not without a terminal or a helper process, while it loads, or where the helper cannot be reached", async () => {
  const strip = (view) => byId(view.render(), "campfire-no-live");
  const lone = await openChat({ props: {}, focus: { terminal: null } });
  assert.equal(strip(lone.view), null, "no terminal");
  const { view, cx, host } = await openChat({ labels: {} });
  assert.equal(strip(view), null, "no helper process");
  host.terminalList[0].labels[LABEL] = ADDRESS;
  await cx.tick();
  assert.equal(strip(view), null, "loading");
  await host.answer(new Error("connection refused"));
  assert.equal(strip(view), null, "not reachable");
});

test("the chat counts the live rows it cannot read with the saved ones, a duration on a row that is no thinking among them", async () => {
  const rows = [...LIVE_ANSWER.served.thinking.rows, { id: "x1", kind: "answer", text: "Mit Dauer", ms: 5 }];
  const liveRows = [{ id: "answer-1", kind: "answer", text: "Ja", ms: 5 }, { id: "thinking-1", kind: "thinking", text: "Hm", ms: 5 }];
  const { view } = await liveChat({}, { version: 1, rows, live: { connected: true, state: "idle", rows: liveRows } });
  assert.equal(textOf(byId(view.render(), "campfire-dropped")), chat.NOTICES.dropped(2));
  assert.deepEqual(shown(view).slice(-2), [SAVED_SHOWN.at(-1), "▸ Gedacht · 1 s"]);
});

test("a request that gets no answer holds the next ones back until it is overdue; then the chat asks anew, and the late answer is dropped", async () => {
  const live = await liveChat();
  const { view, cx, host } = live;
  const open = () => host.calls.filter((c) => !c.done).length;
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    await cx.fire();
    assert.equal(open(), 1);
    await cx.tick();
    assert.equal(open(), 1, "one at a time");
    clock += chat.FETCH_TIMEOUT_MS;
    await cx.tick();
    assert.equal(open(), 2, "asked anew once overdue");
    await host.answer(ok(JSON.stringify(writing("Spät."))));
    assert.ok(!shown(view).includes("Spät."), "the late answer is dropped");
    await host.answer(ok(JSON.stringify(writing("Ja: "))));
    assert.ok(shown(view).includes("Ja: "));
  } finally {
    Date.now = realNow;
  }
});
