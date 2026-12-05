import { div } from "gpui-kit";
import { TextView, h_flex } from "gpui-base";
import { shownDescription } from "../../lib/description.js";

export const BUBBLE_WIDTH = 560;
export const TEXT_SIZE = 13.5;

export const shownText = (row) => shownDescription(row.text, "markdown") ?? "";

export function drawRow(row, t, prefix) {
  if (row.kind === "user") {
    return h_flex().w_full().justify_end()
      .child(div().max_w(BUBBLE_WIDTH).px(13).py(8).rounded(14).bg(t.raised).text_size(TEXT_SIZE).text_color(t.foreground).child(row.text));
  }
  return div().w_full().text_size(TEXT_SIZE).text_color(t.foreground)
    .child(TextView.markdown(`${prefix}-${row.id}`, shownText(row)).selectable(true));
}
