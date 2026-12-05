import { View, div } from "gpui-kit";
import { Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { appHome, focused, home, props, readTextFile, terminals, theme } from "herdr";
import { askHelper, helperAddress } from "./conversation.js";
import { WORKING_HEIGHT, drawRow, drawWorking, shownText } from "./rows.js";
import { CHAT_DEFAULTS, SETTINGS_FOLDER, chatSettings } from "./settings.js";
import { unzoomed } from "../../lib/zoom.js";
import { readSettingsFile, settingsFileOf, shownPath } from "../../lib/settings.js";

export const COLUMN = 760;
export const LIST_PADDING = 24;
export const ROW_GAP = 12;
export const MEASURE_BATCH = 12;
export const MEASURE_REPORTS = 8;
export const NEAR_END = 12;
export const ESTIMATED_HEIGHT = 44;
export const WATCH_MS = 1000;
export const FETCH_TIMEOUT_MS = 15000;
export const LIVE_MS = 50;
export const WORKING_ID = "campfire-working";
// herdr's scroll_to_bottom brings the last item's top on screen: a last row taller than the list would show its start.
export const END_ID = "campfire-end";
const MEASURE_OFFSET = -20000;
// gpui-kit text/state.rs MAX_SYNC_FULL_REPLACE_BYTES (v0.1.20): a longer Markdown text parses in the background.
const SYNC_MARKDOWN_BYTES = 4096;

export const NOTICES = {
  noTerminal: "Kein Terminal: öffne den Chat neben dem Terminal einer Claude-Code-Sitzung.",
  noHelper: "Dieses Terminal hat keinen Helper-Prozess von campfire-claude.",
  loading: "Lädt das Gespräch …",
  empty: "Noch keine Nachrichten.",
  failed: (reason) => `Das Gespräch ist nicht erreichbar: ${reason}`,
  dropped: (n) => (n === 1 ? "1 Zeile des Gesprächs war nicht lesbar und fehlt." : `${n} Zeilen des Gesprächs waren nicht lesbar und fehlen.`),
  noLive: "Live-Updates fehlen: campfire-claude meldet sich nicht. Das Gespräch zeigt den gespeicherten Stand.",
};

const NO_LIVE = { connected: false, state: "idle", rows: [], dropped: 0 };

function utf8Length(code) {
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return code < 0x10000 ? 3 : 4;
}

function utf8Bytes(text) {
  let bytes = 0;
  for (const ch of text) bytes += utf8Length(ch.codePointAt(0));
  return bytes;
}
const parsesLate = (row) => row.kind !== "user" && utf8Bytes(shownText(row)) > SYNC_MARKDOWN_BYTES;

export default class Campfire extends View {
  init(_props, cx) {
    this.terminal = props()?.terminal ?? focused()?.terminal ?? null;
    this.address = null;
    this.status = this.terminal ? "noHelper" : "noTerminal";
    this.reason = "";
    this.unreachable = "";
    this.rows = [];
    this.saved = [];
    this.savedDropped = 0;
    this.version = null;
    this.live = NO_LIVE;
    this.polling = 0;
    this.flipped = new Set();
    this.chosen = CHAT_DEFAULTS;
    this.settingsProblem = "";
    this.readingSettings = false;
    this.late = new Set();
    this.heights = {};
    this.lastHeight = {};
    this.drawn = {};
    this.reports = {};
    this.reported = 0;
    this.listWidth = 0;
    this.shown = false;
    this.measuredColumn = 0;
    this.follow = true;
    this.lastOffset = 0;
    this.scroll = VirtualListScrollHandle.new();
    cx.timer.every(WATCH_MS, (cx) => this.watch(cx));
    this.watch(cx);
  }

  watch(cx) {
    this.trackFollow();
    this.readSettings(cx);
    if (!this.terminal) return;
    const address = helperAddress(terminals(), this.terminal);
    if (address === this.address) return this.poll(address, cx);
    this.address = address;
    if (address) this.load(address, cx);
    else this.show({ status: "noHelper" }, cx);
  }

  readSettings(cx) {
    if (this.readingSettings) return;
    this.readingSettings = true;
    const path = settingsFileOf(appHome(), SETTINGS_FOLDER);
    cx.spawn(async (cx) => {
      const read = await readSettingsFile(readTextFile, path);
      this.readingSettings = false;
      const { chosen, problem } = chatSettings(read, shownPath(path, home()));
      if (chosen.thinking === this.chosen.thinking && problem === this.settingsProblem) return;
      this.chosen = chosen;
      this.settingsProblem = problem;
      this.takeRows();
      cx.notify();
    });
  }

  poll(address, cx) {
    if (!address || address !== this.address || this.status !== "ready") return;
    const started = Date.now();
    if (this.polling && started - this.polling < FETCH_TIMEOUT_MS) return;
    this.polling = started;
    cx.spawn(async (cx) => {
      const next = await askHelper(address, this.version);
      if (this.polling !== started) return;
      this.polling = 0;
      if (this.address !== address) return;
      if (next.status === "ready") this.update(next, cx);
      else this.lost(next.reason, cx);
      this.pollSoon(address, cx);
    });
  }

  pollSoon(address, cx) {
    if (this.live.state === "busy") cx.timer.after(LIVE_MS, (cx) => this.poll(address, cx));
  }

  load(address, cx) {
    this.status = "loading";
    cx.notify();
    cx.spawn(async (cx) => {
      const late = cx.sleep(FETCH_TIMEOUT_MS).then(() => ({ status: "failed", reason: `keine Antwort nach ${FETCH_TIMEOUT_MS / 1000} s` }));
      const next = await Promise.race([askHelper(address), late]);
      if (this.address !== address) return;
      this.show(next, cx);
      this.pollSoon(address, cx);
    });
  }

  show({ status, rows = [], dropped = 0, reason = "", version = null, live = NO_LIVE }, cx) {
    this.status = status;
    this.reason = reason;
    this.unreachable = "";
    this.saved = rows;
    this.savedDropped = dropped;
    this.version = version;
    this.live = live;
    this.polling = 0;
    this.flipped = new Set();
    this.heights = {};
    this.lastHeight = {};
    this.drawn = {};
    this.reports = {};
    this.takeRows();
    this.shown = false;
    this.follow = true;
    this.scroll.scroll_to_bottom();
    cx.notify();
  }

  update({ rows, dropped, version, live }, cx) {
    if (!rows && !this.unreachable && version === this.version && JSON.stringify(live) === JSON.stringify(this.live)) return;
    this.unreachable = "";
    if (rows) {
      this.saved = rows;
      this.savedDropped = dropped;
    }
    this.version = version;
    this.live = live;
    this.takeRows();
    this.keepAtEnd();
    cx.notify();
  }

  lost(reason, cx) {
    this.unreachable = reason;
    this.live = { ...NO_LIVE, connected: this.live.connected };
    this.takeRows();
    cx.notify();
  }

  get dropped() {
    return this.savedDropped + this.live.dropped;
  }

  // A row that takes the place of one gone with its kind and text (a live
  // answer once saved) keeps that one's height.
  takeRows() {
    const before = this.rows;
    const all = [...this.saved, ...this.live.rows];
    this.rows = this.chosen.thinking === "hidden" ? all.filter((row) => row.kind !== "thinking") : all;
    this.late = new Set(this.rows.filter(parsesLate).map((row) => row.id));
    const ids = new Set(this.rows.map((row) => row.id));
    const gone = before.filter((row) => !ids.has(row.id));
    if (!gone.length) return;
    for (const row of this.rows) {
      if (row.id in this.lastHeight) continue;
      const was = gone.find((g) => g.kind === row.kind && g.text === row.text);
      if (!was || !(was.id in this.lastHeight)) continue;
      this.lastHeight[row.id] = this.lastHeight[was.id];
      const drawn = this.drawn[was.id];
      if (drawn) this.drawn[row.id] = { ...drawn, row: { ...drawn.row, id: row.id } };
      const key = this.measureKey(was);
      if (key in this.heights) this.heights[this.measureKey(row)] = this.heights[key];
    }
  }

  folded(row) {
    return row.kind === "thinking" && row.ms !== undefined && (this.chosen.thinking === "folds") !== this.flipped.has(row.id);
  }

  toggle(id, cx) {
    const row = this.rows.find((r) => r.id === id);
    if (row?.kind !== "thinking" || row.ms === undefined) return;
    if (this.flipped.has(id)) this.flipped.delete(id);
    else this.flipped.add(id);
    cx.notify();
  }

  measureKey(row) {
    const key = `${row.id}:${row.text.length}`;
    if (row.kind !== "thinking") return key;
    if (row.ms === undefined) return `${key}:now`;
    return `${key}:${this.folded(row) ? "folded" : "open"}`;
  }

  working() {
    return this.status === "ready" && this.live.connected && this.live.state === "busy";
  }

  trackFollow() {
    const at = this.scroll.offset().y;
    if (at + this.scroll.viewport_size().height >= this.scroll.content_size().height - 2) this.follow = true;
    else if (at < this.lastOffset - 4) this.follow = false;
    this.lastOffset = at;
  }

  keepAtEnd() {
    this.trackFollow();
    if (!this.follow) return;
    this.scroll.scroll_to_bottom();
    // The request runs before the next frame: an offset above this end after it is the reader's own scrolling.
    this.lastOffset = Math.max(this.lastOffset, this.scroll.content_size().height - this.scroll.viewport_size().height);
  }

  resize(size, cx) {
    const width = unzoomed(size.width);
    if (Math.abs(width - this.listWidth) <= 1) return;
    this.listWidth = width;
    cx.notify();
  }

  // herdr reports window pixels: scaling by the given width over the reported
  // one undoes the zoom.
  measured(row, key, folded, column, width, size, cx) {
    if (column !== this.measuredColumn) return;
    const height = (size.width > 0 ? (size.height * width) / size.width : size.height) - ROW_GAP;
    const last = this.reports[key];
    const count = (last?.count ?? 0) + 1;
    this.reports[key] = { height, round: ++this.reported, count };
    const agreed = last && Math.abs(last.height - height) <= 0.5;
    if (key in this.heights || agreed || count >= MEASURE_REPORTS) {
      this.heights[key] = height;
      this.lastHeight[row.id] = height;
      this.drawn[row.id] = { row, folded };
      this.keepAtEnd();
    }
    cx.notify();
  }

  width() {
    return this.listWidth || COLUMN + 2 * LIST_PADDING;
  }

  wrap(row, t, prefix = "row", folded = this.folded(row)) {
    return h_flex().w_full().justify_center().px(LIST_PADDING).py(ROW_GAP / 2)
      .child(div().w_full().max_w(COLUMN).child(row.id === WORKING_ID ? drawWorking(t) : drawRow(row, t, prefix, folded)));
  }

  item({ row, folded }, t) {
    return row.id === END_ID ? div() : this.wrap(row, t, "row", folded);
  }

  // herdr-shell materialize.rs SizeObserver (v0.1.20) reports a size only when it changes under the id: a new id asks again.
  measure(row, t, column, width) {
    const key = this.measureKey(row);
    const folded = this.folded(row);
    const observer = key in this.heights ? "watched" : (this.reports[key]?.round ?? 0);
    return div().id(`measure-${key}`).relative().w(width).flex_none()
      .child(this.wrap(row, t, "measure", folded))
      .child(div().id(`measure-${key}:${observer}`).absolute().inset_0()
        .on_size_change((size, cx) => this.measured(row, key, folded, column, width, size, cx)));
  }

  // Until its new height is known a changed row draws as last measured, so text and height change in one frame.
  placed(row, key) {
    if (key in this.heights) return { row, folded: this.folded(row), size: this.heights[key] + ROW_GAP };
    const drawn = this.drawn[row.id] ?? { row, folded: this.folded(row) };
    return { ...drawn, size: (this.lastHeight[row.id] ?? ESTIMATED_HEIGHT) + ROW_GAP };
  }

  list(t) {
    const rows = this.rows;
    const width = this.width();
    const column = Math.min(COLUMN, width - 2 * LIST_PADDING);
    if (column !== this.measuredColumn) {
      this.heights = {};
      this.reports = {};
      this.measuredColumn = column;
    }
    const keys = new Map(rows.map((row) => [row, this.measureKey(row)]));
    const pending = new Set(rows.filter((row) => !(keys.get(row) in this.heights)).slice(-MEASURE_BATCH));
    const measured = rows.filter((row) => pending.has(row) || (this.late.has(row.id) && keys.get(row) in this.heights));
    const ready = this.shown || rows.slice(-NEAR_END).every((row) => keys.get(row) in this.heights);
    this.shown = ready;
    const items = rows.map((row) => this.placed(row, keys.get(row)));
    if (this.working()) items.push({ row: { id: WORKING_ID }, size: WORKING_HEIGHT + ROW_GAP });
    items.push({ row: { id: END_ID }, size: 0 });
    let body = v_flex().id("campfire-list").relative().flex_1().min_h(0).w_full()
      .when(!ready, (el) => el.invisible())
      .child(v_virtual_list("campfire-rows", items.length, items.map((item) => item.size), (i) => items[i].row.id, (range) => items.slice(range.start, range.end).map((item) => this.item(item, t)))
        .track_scroll(this.scroll).on_item_click((id, cx) => this.toggle(id, cx)).size_full())
      .child(Scrollbar.vertical("campfire-rows").absolute().inset_0());
    if (measured.length) {
      body = body.child(v_flex().id("campfire-measure").absolute().top(0).left(MEASURE_OFFSET).w(width)
        .children(measured.map((row) => this.measure(row, t, column, width))));
    }
    return body;
  }

  noticeText() {
    if (this.status === "failed") return NOTICES.failed(this.reason);
    if (this.status !== "ready") return NOTICES[this.status];
    return this.dropped ? NOTICES.dropped(this.dropped) : NOTICES.empty;
  }

  notice(t) {
    return v_flex().id("campfire-notice").flex_1().items_center().justify_center().px(LIST_PADDING)
      .child(div().max_w(COLUMN).text_size(13).text_color(t.muted).child(this.noticeText()));
  }

  line(id, text, t) {
    return h_flex().id(id).w_full().justify_center().px(LIST_PADDING).py(6).flex_none()
      .child(div().max_w(COLUMN).text_size(12).text_color(t.muted).child(text));
  }

  noLiveStrip(t) {
    return h_flex().id("campfire-no-live").w_full().px(LIST_PADDING).py(8).flex_none().bg(t.raised).border_t(1).border_color(t.border)
      .text_size(12.5).text_color(t.muted).child(NOTICES.noLive);
  }

  render() {
    const t = theme();
    const ready = this.status === "ready";
    const shown = ready && (this.rows.length > 0 || this.working());
    return v_flex().id("campfire").size_full().bg(t.surface)
      .on_size_change((size, cx) => this.resize(size, cx))
      .child(shown ? this.list(t) : this.notice(t))
      .when(shown && this.dropped > 0, (el) => el.child(this.line("campfire-dropped", NOTICES.dropped(this.dropped), t)))
      .when(ready && Boolean(this.unreachable), (el) => el.child(this.line("campfire-unreachable", NOTICES.failed(this.unreachable), t)))
      .when(Boolean(this.settingsProblem), (el) => el.child(this.line("campfire-settings", this.settingsProblem, t)))
      .when(ready && !this.live.connected, (el) => el.child(this.noLiveStrip(t)));
  }
}
