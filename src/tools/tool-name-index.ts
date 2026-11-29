/** Catalog-owned spelling index. Lookup cost depends on the emitted name, not catalog size. */
export class ToolNameIndex {
  private readonly exact = new Set<string>();
  private readonly builtin = new Map<string, Set<string>>();
  private readonly routes = new Map<string, Set<string>>();
  private readonly tools = new Map<string, Map<string, Set<string>>>();

  constructor(names: Iterable<string>) {
    for (const name of names) {
      if (/[^\x00-\x7f]/.test(name)) continue;
      this.exact.add(name);
      const mcp = /^mcp\.([^.]+)\.(.+)$/i.exec(name);
      if (!mcp) {
        if (!/^mcp\./i.test(name)) add(this.builtin, shape(name), name);
        continue;
      }
      const server = mcp[1]!;
      for (const separator of [".", "__"]) add(this.routes, `mcp${separator}${server}${separator}`.toLowerCase(), server);
      let tools = this.tools.get(server);
      if (!tools) this.tools.set(server, tools = new Map());
      add(tools, rawKey(mcp[2]!), name);
    }
  }

  resolve(name: string): string | null {
    if (/[^\x00-\x7f]/.test(name) || name.includes("<|") || name.includes("&lt;|")) return null;
    if (this.exact.has(name)) return name;
    const value = unwrap(name);
    const key = shape(value);
    const matches = new Set(this.builtin.get(key));
    if (key.startsWith("functions.")) for (const tool of this.builtin.get(key.slice(10)) ?? []) matches.add(tool);
    const forms = [value];
    const wrapper = /^functions(?:\.|__)/i.exec(value);
    if (wrapper) forms.push(value.slice(wrapper[0].length));
    const routes: { server: string; raw: string; escaped: boolean }[] = [];
    for (const form of forms) {
      for (let i = 0; i < form.length; i++) {
        const separator = form[i] === "." ? "." : form.slice(i, i + 2) === "__" ? "__" : "";
        if (!separator || i + separator.length === form.length) continue;
        for (const server of this.routes.get(form.slice(0, i + separator.length).toLowerCase()) ?? []) {
          routes.push({ server, raw: form.slice(i + separator.length), escaped: separator === "__" });
        }
      }
    }
    if (new Set(routes.map(route => route.server)).size === 1) {
      for (const route of routes) {
        const tools = this.tools.get(route.server)!;
        for (const raw of [route.raw, ...(route.escaped ? [route.raw.replaceAll("__", ".")] : [])]) {
          for (const tool of tools.get(rawKey(raw)) ?? []) matches.add(tool);
        }
      }
    }
    return matches.size === 1 ? matches.values().next().value! : null;
  }
}

function add(map: Map<string, Set<string>>, key: string, name: string): void {
  const names = map.get(key);
  if (names) names.add(name); else map.set(key, new Set([name]));
}
function shape(name: string): string { return name.toLowerCase().replace(/[._-]+/g, ".").replace(/^\.+|\.+$/g, ""); }
function rawKey(name: string): string { return name.toLowerCase().replace(/[_-]+/g, "_"); }
function unwrap(name: string): string {
  let value = name.trim();
  for (let pass = 0; pass < 2; pass++) value = value.replace(/[:;,.!?]+$/, "").replace(/^["'`]+|["'`]+$/g, "").replace(/\(\s*\)$/, "").trim();
  return value;
}
