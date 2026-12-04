// A length herdr measured, or a wheel's move, in the script's pixels: herdr
// reports them in the window's pixels and scales a script's lengths by its
// zoom (gpui-kit's crates/shell/src/value.rs, scaled_px).

import { settings } from "herdr";

export const unzoomed = (px) => px / (Number(settings()?.zoom) || 1);
