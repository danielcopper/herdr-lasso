import { View, div } from "gpui-kit";
import { Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { focused, props, terminals, theme } from "herdr";
import { askHelper, helperAddress } from "./conversation.js";
import { drawRow, shownText } from "./rows.js";
import { unzoomed } from "../../lib/zoom.js";

export const COLUMN = 760;
export const LIST_PADDING = 24;
export const ROW_GAP = 12;
export const MEASURE_BATCH = 12;
export const MEASURE_REPORTS = 8;
export const NEAR_END = 12;
export const ESTIMATED_HEIGHT = 44;
export const WATCH_MS = 1000;
export const FETCH_TIMEOUT_MS = 15000;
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
};

const measureKey = (row) => `${row.id}:${row.text.length}`;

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
    this.rows = [];
    this.late = new Set();
    this.dropped = 0;
    this.heights = {};
    this.lastHeight = {};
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
    if (!this.terminal) return;
    const address = helperAddress(terminals(), this.terminal);
    if (address === this.address) return;
    this.address = address;
    if (address) this.load(address, cx);
    else this.show({ status: "noHelper" }, cx);
  }

  load(address, cx) {
    this.status = "loading";
    cx.notify();
    cx.spawn(async (cx) => {
      const late = cx.sleep(FETCH_TIMEOUT_MS).then(() => ({ status: "failed", reason: `keine Antwort nach ${FETCH_TIMEOUT_MS / 1000} s` }));
      const next = await Promise.race([askHelper(address), late]);
      if (this.address === address) this.show(next, cx);
    });
  }

  show({ status, rows = [], dropped = 0, reason = "" }, cx) {
    this.status = status;
    this.reason = reason;
    this.rows = rows;
    this.late = new Set(rows.filter(parsesLate).map((row) => row.id));
    this.dropped = dropped;
    this.heights = {};
    this.lastHeight = {};
    this.reports = {};
    this.shown = false;
    this.follow = true;
    this.scroll.scroll_to_bottom();
    cx.notify();
  }

  trackFollow() {
    const at = this.scroll.offset().y;
    if (at < this.lastOffset - 4) this.follow = false;
    else if (at + this.scroll.viewport_size().height >= this.scroll.content_size().height - 2) this.follow = true;
    this.lastOffset = at;
  }

  resize(size, cx) {
    const width = unzoomed(size.width);
    if (Math.abs(width - this.listWidth) <= 1) return;
    this.listWidth = width;
    cx.notify();
  }

  // herdr reports window pixels: scaling by the given width over the reported
  // one undoes the zoom.
  measured(row, column, width, size, cx) {
    const key = measureKey(row);
    if (column !== this.measuredColumn) return;
    const height = (size.width > 0 ? (size.height * width) / size.width : size.height) - ROW_GAP;
    const last = this.reports[key];
    const count = (last?.count ?? 0) + 1;
    this.reports[key] = { height, round: ++this.reported, count };
    const agreed = last && Math.abs(last.height - height) <= 0.5;
    if (key in this.heights || agreed || count >= MEASURE_REPORTS) {
      this.heights[key] = height;
      this.lastHeight[row.id] = height;
      if (this.follow) this.scroll.scroll_to_bottom();
    }
    cx.notify();
  }

  width() {
    return this.listWidth || COLUMN + 2 * LIST_PADDING;
  }

  wrap(row, t, prefix = "row") {
    return h_flex().w_full().justify_center().px(LIST_PADDING).py(ROW_GAP / 2)
      .child(div().w_full().max_w(COLUMN).child(drawRow(row, t, prefix)));
  }

  // herdr-shell materialize.rs SizeObserver (v0.1.20) reports a size only when it changes under the id: a new id asks again.
  measure(row, t, column, width) {
    const key = measureKey(row);
    const observer = key in this.heights ? "watched" : (this.reports[key]?.round ?? 0);
    return div().id(`measure-${key}`).relative().w(width).flex_none()
      .child(this.wrap(row, t, "measure"))
      .child(div().id(`measure-${key}:${observer}`).absolute().inset_0()
        .on_size_change((size, cx) => this.measured(row, column, width, size, cx)));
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
    const pending = new Set(rows.filter((row) => !(measureKey(row) in this.heights)).slice(-MEASURE_BATCH));
    const measured = rows.filter((row) => pending.has(row) || (this.late.has(row.id) && measureKey(row) in this.heights));
    const ready = this.shown || rows.slice(-NEAR_END).every((row) => measureKey(row) in this.heights);
    this.shown = ready;
    const sizes = rows.map((row) => (this.heights[measureKey(row)] ?? this.lastHeight[row.id] ?? ESTIMATED_HEIGHT) + ROW_GAP);
    let body = v_flex().id("campfire-list").relative().flex_1().min_h(0).w_full()
      .when(!ready, (el) => el.invisible())
      .child(v_virtual_list("campfire-rows", rows.length, sizes, (i) => rows[i].id, (range) => rows.slice(range.start, range.end).map((row) => this.wrap(row, t)))
        .track_scroll(this.scroll).size_full())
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

  droppedLine(t) {
    return h_flex().id("campfire-dropped").w_full().justify_center().px(LIST_PADDING).py(6).flex_none()
      .child(div().max_w(COLUMN).text_size(12).text_color(t.muted).child(NOTICES.dropped(this.dropped)));
  }

  render() {
    const t = theme();
    const shown = this.status === "ready" && this.rows.length > 0;
    return v_flex().id("campfire").size_full().bg(t.surface)
      .on_size_change((size, cx) => this.resize(size, cx))
      .child(shown ? this.list(t) : this.notice(t))
      .when(shown && this.dropped > 0, (el) => el.child(this.droppedLine(t)));
  }
}
