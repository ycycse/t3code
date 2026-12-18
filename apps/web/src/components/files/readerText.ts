import { createScanner, SyntaxKind } from "jsonc-parser";

export const PAGE_BYTES = 64 * 1024;
const LOOK_BEHIND = PAGE_BYTES / 2;
export const JSON_LINES = /\.(?:jsonl|ndjson)$/i;

export function needsTextPages(name: string, bytes: number) {
  return bytes > 8 * 1024 * 1024 || JSON_LINES.test(name) || /\.json$/i.test(name);
}

// All pages choose the same cut for a shared edge. Prefer whole records, but a
// multi-megabyte line must still be readable without fetching the whole line.
function cut(bytes: Uint8Array, index: number) {
  for (let i = index - 1; i >= index - LOOK_BEHIND; i--) {
    if (bytes[i] === 10) return i + 1;
  }
  while ((bytes[index]! & 0xc0) === 0x80) index--;
  return index;
}

export function textPageRange(size: number, page: number) {
  const start = page * PAGE_BYTES;
  const from = Math.max(0, start - LOOK_BEHIND);
  const end = Math.min(start + PAGE_BYTES, size);
  const through = Math.min(end, size - 1);
  return { start, from, end, length: through - from + 1 };
}

export function decodeTextPage(bytes: Uint8Array, size: number, page: number) {
  const { start, from, end, length: expected } = textPageRange(size, page);
  if (bytes.length !== expected) throw new Error("Incomplete range");
  const left = start === 0 ? 0 : cut(bytes, start - from);
  const right = end === size ? expected : cut(bytes, end - from);
  return {
    text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: start !== 0 }).decode(
      bytes.subarray(left, right),
    ),
    partial: (left > 0 && bytes[left - 1] !== 10) || (end !== size && bytes[right - 1] !== 10),
  };
}

export async function readTextPage(src: string, size: number, page: number, signal: AbortSignal) {
  const { from, length: expected } = textPageRange(size, page);
  const through = from + expected - 1;
  const response = await fetch(src, {
    headers: { Range: `bytes=${from}-${through}` },
    cache: "no-store",
    signal,
  });
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty range response");
  const bytes = new Uint8Array(expected);
  let offset = 0;
  try {
    // Older cross-origin hosts expose only Content-Length.
    const range = response.headers.get("content-range");
    const matches =
      range !== null
        ? range === `bytes ${from}-${through}/${size}`
        : Number(response.headers.get("content-length")) === expected;
    if (response.status !== 206 || !matches) {
      throw new Error("Range unavailable or file changed");
    }
    while (offset < expected) {
      const { done, value } = await reader.read();
      if (done) throw new Error("Incomplete range");
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return decodeTextPage(bytes, size, page);
}

// Re-spacing source tokens retains 64-bit IDs, duplicate keys and escape sequences.
// Cap expansion before allocating indentation for deeply nested inputs.
function prettyRecord(text: string, budget: number) {
  try {
    JSON.parse(text);
  } catch {
    return text;
  }
  const scanner = createScanner(text, true);
  let result = "";
  let depth = 0;
  let previous = "";
  while (scanner.scan() !== SyntaxKind.EOF) {
    const token = text.slice(scanner.getTokenOffset(), scanner.getPosition());
    const close = token === "}" || token === "]";
    const opened = previous === "{" || previous === "[";
    if (close) depth--;
    if (previous === "," || close !== opened) result += "\n" + "  ".repeat(depth);
    if (previous === ":") result += " ";
    result += token;
    if (token === "{" || token === "[") depth++;
    if (depth > 64 || result.length > budget) return text;
    previous = token;
  }
  return result;
}

export function formatJsonText(text: string, lines: boolean) {
  const limit = 2 * 1024 * 1024;
  if (!lines) return prettyRecord(text, limit);
  const output = [];
  let remaining = limit;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const record = prettyRecord(line, remaining);
    output.push(record);
    remaining -= record.length + 2;
    if (remaining < 0 || output.length > 10_000) return text;
  }
  return output.join("\n\n");
}
