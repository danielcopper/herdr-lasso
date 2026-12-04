import { View, div } from "gpui-kit";
import { Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { focused, props, terminals, theme } from "herdr";
import { askHelper, helperAddress } from "./conversation.js";
import { drawRow } from "./rows.js";
import { unzoomed } from "../../lib/zoom.js";

export const COLUMN = 760;
export const LIST_PADDING = 24;
export const ROW_GAP = 12;
export const MIN_INNER = 200;
export const MEASURE_BATCH = 12;
export const NEAR_END = 12;
export const ESTIMATED_HEIGHT = 44;
export const WATCH_MS = 1000;
export const FETCH_TIMEOUT_MS = 15000;
const MEASURE_OFFSET = -20000;

export const NOTICES = {
  noTerminal: "Kein Terminal: öffne den Chat neben dem Terminal einer Claude-Code-Sitzung.",
  noHelper: "Dieses Terminal hat keinen Helper-Prozess von campfire-claude.",
  loading: "Lädt das Gespräch …",
  empty: "Noch keine Nachrichten.",
  failed: (reason) => `Das Gespräch ist nicht erreichbar: ${reason}`,
  dropped: (n) => (n === 1 ? "1 Zeile des Gesprächs war nicht lesbar und fehlt." : `${n} Zeilen des Gesprächs waren nicht lesbar und fehlen.`),
};

const measureKey = (row) => `${row.id}:${row.text.length}`;

export default class Campfire extends View {
  init(_props, cx) {
    this.terminal = props()?.terminal ?? focused()?.terminal ?? null;
    this.address = null;
    this.status = this.terminal ? "noHelper" : "noTerminal";
    this.reason = "";
    this.rows = [];
    this.dropped = 0;
    this.heights = {};
    this.lastHeight = {};
    this.listWidth = 0;
    this.shown = false;
    this.measuredInner = 0;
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
    this.dropped = dropped;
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

  // A row is measured at the column's width, so its height in the script's
  // pixels is its measured height scaled by that width over the measured one,
  // whatever the zoom.
  measured(row, inner, size, cx) {
    const key = measureKey(row);
    const height = size.width > 0 ? (size.height * inner) / size.width : size.height;
    if (Math.abs((this.heights[key] ?? -1) - height) <= 0.5) return;
    this.heights[key] = height;
    this.lastHeight[row.id] = height;
    if (this.follow) this.scroll.scroll_to_bottom();
    cx.notify();
  }

  inner() {
    return Math.max(MIN_INNER, Math.min(COLUMN, (this.listWidth || COLUMN + 2 * LIST_PADDING) - 2 * LIST_PADDING));
  }

  wrap(row, t) {
    return h_flex().w_full().justify_center().px(LIST_PADDING).py(ROW_GAP / 2)
      .child(div().w_full().max_w(COLUMN).child(drawRow(row, t, "row")));
  }

  list(t) {
    const rows = this.rows;
    const inner = this.inner();
    if (inner !== this.measuredInner) {
      this.heights = {};
      this.measuredInner = inner;
    }
    const pending = rows.filter((row) => !(measureKey(row) in this.heights)).slice(-MEASURE_BATCH);
    const ready = this.shown || rows.slice(-NEAR_END).every((row) => measureKey(row) in this.heights);
    this.shown = ready;
    const sizes = rows.map((row) => (this.heights[measureKey(row)] ?? this.lastHeight[row.id] ?? ESTIMATED_HEIGHT) + ROW_GAP);
    let body = v_flex().id("campfire-list").relative().flex_1().min_h(0).w_full()
      .when(!ready, (el) => el.invisible())
      .child(v_virtual_list("campfire-rows", rows.length, sizes, (i) => rows[i].id, (range) => rows.slice(range.start, range.end).map((row) => this.wrap(row, t)))
        .track_scroll(this.scroll).size_full())
      .child(Scrollbar.vertical("campfire-rows").absolute().inset_0());
    if (pending.length) {
      body = body.child(v_flex().id("campfire-measure").absolute().top(0).left(MEASURE_OFFSET).w(inner)
        .children(pending.map((row) =>
          div().id(`measure-${measureKey(row)}`).w(inner).flex_none()
            .on_size_change((size, cx) => this.measured(row, inner, size, cx))
            .child(drawRow(row, t, "measure"))
        )));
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
