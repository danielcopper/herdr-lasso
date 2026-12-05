// The chat mod campfire against a fake herdr (tests/herdr-host.mjs), whose
// host a test puts in globalThis.__chatHost. MOD_MAIN points the tests at
// another copy of main.js (src/campfire/main.js, or a broken one to see a test
// fail). The helper process's answers are a recorded sequence (GLOSSARY.md).

import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SAVED_CONVERSATION } from "../../plugins/campfire-claude/tests/sequences/saved-conversation.ts";
import { HERDR_GLOBALS, catppuccinTheme, copperTheme, deferred, element, fakeCx, fakeHerdr, rowHandlerRefused, settle, virtualList } from "../herdr-host.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const mainPath = process.env.MOD_MAIN ? resolve(process.env.MOD_MAIN) : join(repo, "mods/campfire/main.js");

fakeHerdr("__chatHost");

const chat = await import(pathToFileURL(mainPath).href);

// The fake herdr: fetch calls wait until a test answers them; terminals() is
// `terminalList`, focused() `focus`, props() `copyProps`, theme()
// `colors`, settings() `{ zoom }`; each a test may change.
function fakeHost({ props = { terminal: SAVED_CONVERSATION.terminal }, terminal = SAVED_CONVERSATION.terminal, focus = { terminal: "t9" }, labels = {}, zoom = 1, colors = copperTheme("dark") } = {}) {
  const calls = [];
  const host = {
    calls,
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
    v_virtual_list: virtualList,
    scroll: { y: 0, viewport: 0, content: 0 },
    "VirtualListScrollHandle.new": () => ({
      offset: () => ({ x: 0, y: host.scroll.y }),
      viewport_size: () => ({ width: 0, height: host.scroll.viewport }),
      content_size: () => ({ width: 0, height: host.scroll.content }),
      scroll_to_bottom: () => host.scrolledToBottom++,
    }),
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
const listOf = (tree) => find(tree, (e) => e.kind === "vlist");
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
  assert.deepEqual(host.calls.map(asked), [askOf(ADDRESS)], "nothing asked of t9's helper");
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
  for (const [name, colors] of [["copper-dark", copperTheme("dark")], ["catppuccin-mocha", catppuccinTheme()], ["copper-light", copperTheme("light")]]) {
    host.colors = colors;
    const tree = view.render();
    const drawn = [tree, ...drawnRows(listOf(tree))].flatMap((el) => findAll(el, () => true));
    const used = drawn.flatMap((e) => ["bg", "text_color", "border_color"].filter((p) => e.with[p]).map((p) => e.with[p][0]));
    assert.ok(used.length > 0);
    const named = new Set(["surface", "raised", "foreground", "muted"].map((n) => colors[n]));
    assert.deepEqual(used.filter((c) => !named.has(c)), [], name);
    assert.ok(used.every((c) => /^#[0-9a-f]{6,8}$/.test(c)), name);
  }
});
