const lastJoined = (texts, word) => (texts.length > 1 ? `${texts.slice(0, -1).join(", ")} ${word} ${texts.at(-1)}` : texts.join(""));

export const firstLine = (text) => String(text ?? "").trim().split("\n")[0];
export const andJoined = (texts) => lastJoined(texts, "und");
export const orJoined = (texts) => lastJoined(texts, "oder");
