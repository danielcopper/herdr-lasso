import { div, image } from "gpui-kit";
import { TextView, h_flex, v_flex } from "gpui-base";
import { shownDescription } from "../../lib/description.js";

export const BUBBLE_WIDTH = 560;
export const TEXT_SIZE = 13.5;
export const THINKING_SIZE = 12.5;
export const FIRE = "mods/campfire/fire.gif";
export const FIRE_WIDTH = 28;
export const WORKING_HEIGHT = 24;
export const WORKING = "Arbeitet";
export const THINKING_NOW = "Denkt …";
export const thought = (ms) => `Gedacht · ${Math.max(1, Math.round(ms / 1000))} s`;

export const shownText = (row) => shownDescription(row.text, "markdown") ?? "";

function drawThinking(row, t, prefix, folded) {
  const done = row.ms !== undefined;
  const arrow = folded ? "▸" : "▾";
  const head = done ? `${arrow} ${thought(row.ms)}` : THINKING_NOW;
  return v_flex().w_full().gap(6).text_size(THINKING_SIZE).text_color(t.dim)
    .child(div().child(head))
    .when(!done || !folded, (el) =>
      el.child(div().w_full().border_l(2).border_color(t.border).pl(12).py(2).child(TextView.markdown(`${prefix}-${row.id}`, shownText(row)).selectable(true))));
}

export function drawWorking(t) {
  return h_flex().w_full().h(WORKING_HEIGHT).gap(10).items_center().text_size(THINKING_SIZE).text_color(t.working)
    .child(image(FIRE).w(FIRE_WIDTH).h(WORKING_HEIGHT).flex_none())
    .child(WORKING);
}

export function drawRow(row, t, prefix, folded = false) {
  if (row.kind === "user") {
    return h_flex().w_full().justify_end()
      .child(div().max_w(BUBBLE_WIDTH).px(13).py(8).rounded(14).bg(t.raised).text_size(TEXT_SIZE).text_color(t.foreground).child(row.text));
  }
  if (row.kind === "thinking") return drawThinking(row, t, prefix, folded);
  return div().w_full().text_size(TEXT_SIZE).text_color(t.foreground)
    .child(TextView.markdown(`${prefix}-${row.id}`, shownText(row)).selectable(true));
}
