/** Supported literal printf bytes; never executes a format or a program. */
export function credentialPrintfOutput(args: readonly string[]): string | undefined {
  const values = [...args];
  if (values[0] === "--") values.shift();
  const format = values.shift() ?? "";
  const escape = (text: string): string | undefined => {
    if (/^\\0[0-7]{0,3}$/.test(text)) return String.fromCharCode(parseInt(text.slice(2) || "0", 8) & 0xff);
    if (/^\\x[0-9a-fA-F]{1,2}$/.test(text)) return String.fromCharCode(parseInt(text.slice(2), 16));
    const known: Record<string, string> = { "\\n": "\n", "\\t": "\t", "\\r": "\r", "\\\\": "\\", "\\a": "\x07", "\\b": "\b", "\\f": "\f", "\\v": "\v" };
    return known[text];
  };
  let index = 0, output = "", unknown = false;
  const decode = (text: string) => text.replace(/\\(?:0[0-7]{0,3}|x[0-9a-fA-F]{1,2}|.)|\\$/g, token => {
    const value = escape(token); if (value === undefined) unknown = true; return value ?? "";
  });
  do {
    const before = index;
    for (const token of format.match(/\\(?:0[0-7]{0,3}|x[0-9a-fA-F]{1,2}|.)|%%|%[sb]|%|[^\\%]+|\\$/g) ?? []) {
      if (token === "%%") output += "%";
      else if (token === "%s") output += values[index++] ?? "";
      else if (token === "%b") output += decode(values[index++] ?? "");
      else if (token === "%") unknown = true;
      else output += token.startsWith("\\") ? decode(token) : token;
    }
    if (index === before) break;
  } while (index < values.length && output.length <= 128 * 1024);
  return unknown || output.length > 128 * 1024 ? undefined : output;
}
