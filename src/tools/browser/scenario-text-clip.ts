/** CSS clipping in document coordinates. A bounding box can reject a match,
 * but only an interval inside all the shapes can confirm an overlap. */
export type Area = { left: number; top: number; right: number; bottom: number };
type Span = [number, number];
type Point = { x: number; y: number };
type Edge = { a: Point; b: Point };
export type Shape = { box: Area; uncertain?: boolean; rectangular?: boolean; edges?: Edge[]; spans: (y: number) => Span[]; levels: (area: Area) => number[] };

// Only the outer bound participates in rejection. A surviving candidate
// still needs human review, even alongside another visible occurrence.
function estimate(box: Area): Shape {
  return { box, uncertain: true, levels: () => [], spans: () => [] };
}

function length(token: string, size: number) {
  if (token === "0") return 0;
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px|%)$/.test(token)) return NaN;
  return Number.parseFloat(token) * (token.endsWith("%") ? size / 100 : 1);
}

// Keep separators inside CSS math local to that function.
function partsOf(css: string, separator = " ") {
  const parts: string[] = [];
  let start = 0, depth = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "(") depth++;
    if (css[i] === ")") depth--;
    if (depth < 0 || depth > 16) return [];
    if (!depth && css[i] === separator) {
      parts.push(css.slice(start, i).trim());
      start = i + 1;
    }
  }
  return depth ? [] : [...parts, css.slice(start).trim()];
}

// Resolve computed px/% sums against the actual axis. A broad estimate
// alone cannot witness an interval inside the clip.
function dimension(token: string, size: number): number {
  const math = /^(calc|min|max|clamp)\((.*)\)$/.exec(token);
  if (!math) return length(token, size);
  const args = partsOf(math[2]!, ",").map(arg => {
    const terms = partsOf(arg);
    if (terms.length % 2 !== 1) return NaN;
    let value = dimension(terms[0]!, size);
    for (let i = 1; i < terms.length; i += 2) {
      const sign = terms[i] === "+" ? 1 : terms[i] === "-" ? -1 : NaN;
      value += sign * dimension(terms[i + 1]!, size);
    }
    return value;
  });
  if (!args.length || args.length > 128 || !args.every(Number.isFinite)) return NaN;
  if (math[1] === "min") return Math.min(...args);
  if (math[1] === "max") return Math.max(...args);
  if (math[1] === "clamp" && args.length === 3) return Math.max(args[0]!, Math.min(args[1]!, args[2]!));
  return math[1] === "calc" && args.length === 1 ? args[0]! : NaN;
}

function four(css: string) {
  const values = partsOf(css.trim().replace(/\s+/g, " "));
  if (!values.length || values.length > 4) return;
  const [a, b = a, c = a, d = b] = values as [string, ...string[]];
  return [a, b, c, d] as const;
}

export function intersect(area: Area, box: Area) {
  area.left = Math.max(area.left, box.left);
  area.top = Math.max(area.top, box.top);
  area.right = Math.min(area.right, box.right);
  area.bottom = Math.min(area.bottom, box.bottom);
  return Object.values(area).every(Number.isFinite);
}

export function legacyClip(area: Area, box: Area, css: string) {
  const parts = /^rect\(([^()]+)\)$/.exec(css)?.[1]?.trim().split(/[\s,]+/);
  if (parts?.length !== 4) return false;
  function edge(i: number, start: number, end: number, fallback: number) {
    return parts![i] === "auto" ? fallback : start + length(parts![i]!, end - start);
  }
  const { left, top, right, bottom } = box;
  return intersect(area, { top: edge(0, top, bottom, top), right: edge(1, left, right, right),
    bottom: edge(2, top, bottom, bottom), left: edge(3, left, right, left) });
}

// Rounded insets and ellipses both have one horizontal interval per row.
// The radius never changes the outer bounds used for the 2px threshold.
function rounded(box: Area, rx: number[], ry: number[]): Shape {
  const { left, right, top, bottom } = box;
  const levels = [top + ry[0]!, top + ry[1]!, bottom - ry[2]!, bottom - ry[3]!];
  function cut(y: number, i: number) {
    const dy = (y - levels[i]!) * (i < 2 ? -1 : 1);
    if (dy <= 0 || !ry[i]) return 0;
    return rx[i]! * (1 - Math.sqrt(Math.max(0, 1 - (dy / ry[i]!) ** 2)));
  }
  return {
    box,
    rectangular: rx.every((r, i) => !r || !ry[i]),
    levels(area) {
      // Include where each quarter ellipse meets a vertical side of the
      // candidate. Between these levels a corner cannot enter or leave it.
      const result = [...levels];
      for (let i = 0; i < 4; i++) {
        const gap = i === 0 || i === 3 ? area.right - left : right - area.left;
        if (gap < rx[i]!) {
          const dy = ry[i]! * Math.sqrt(1 - (1 - gap / rx[i]!) ** 2);
          result.push(levels[i]! + (i < 2 ? -dy : dy));
        }
      }
      return result;
    },
    spans: y => [[left + cut(y, 0) + cut(y, 3), right - cut(y, 1) - cut(y, 2)]],
  };
}

function inset(css: string, reference: Area): Shape | undefined {
  const [edges, radius, extra] = css.split(/\s+round\s+/);
  const parts = four(edges!);
  if (!parts || extra !== undefined) return;
  const w = reference.right - reference.left, h = reference.bottom - reference.top;
  const box = { top: reference.top + dimension(parts[0], h), right: reference.right - dimension(parts[1], w),
    bottom: reference.bottom - dimension(parts[2], h), left: reference.left + dimension(parts[3], w) };
  if (!Object.values(box).every(Number.isFinite)) {
    for (const side of ["top", "right", "bottom", "left"] as const) {
      if (!Number.isFinite(box[side])) box[side] = reference[side];
    }
    return estimate(box);
  }
  const [horizontal, vertical = horizontal, rest] = partsOf(radius ?? "0", "/");
  if (!horizontal) return;
  const x = four(horizontal!), y = four(vertical!);
  if (!x || !y || rest !== undefined) return;
  const width = Math.max(0, box.right - box.left), height = Math.max(0, box.bottom - box.top);
  const rx = x.map(t => dimension(t, width)), ry = y.map(t => dimension(t, height));
  if (![...rx, ...ry].every(Number.isFinite)) return estimate(box);
  if ([...rx, ...ry].some(r => r < 0)) return;
  // CSS reduces all radii by the same factor if adjacent corners overlap.
  const horizontalSum = Math.max(rx[0]! + rx[1]!, rx[2]! + rx[3]!);
  const verticalSum = Math.max(ry[0]! + ry[3]!, ry[1]! + ry[2]!);
  const scale = Math.min(1, horizontalSum ? width / horizontalSum : 1, verticalSum ? height / verticalSum : 1);
  return rounded(box, rx.map(r => r * scale), ry.map(r => r * scale));
}

function ellipse(css: string, box: Area, circle: boolean): Shape | undefined {
  const [radii, at = "center", extra] = css.split(/\bat\b/);
  const pos = partsOf(at.trim());
  if (extra !== undefined || !pos.length || pos.length > 2) return;
  if (pos.length === 2 && (["top", "bottom"].includes(pos[0]!) || ["left", "right"].includes(pos[1]!))) pos.reverse();
  if (pos.length === 1 && ["top", "bottom"].includes(pos[0]!)) pos.unshift("center");
  function offset(token: string, size: number, start: string, end: string) {
    return token === "center" ? size / 2 : token === start ? 0 : token === end ? size : dimension(token, size);
  }
  const w = box.right - box.left, h = box.bottom - box.top;
  const x = offset(pos[0]!, w, "left", "right"), y = offset(pos[1] ?? "center", h, "top", "bottom");
  const parts = radii!.trim() ? partsOf(radii!.trim()) : Array<string>(circle ? 1 : 2).fill("closest-side");
  if (parts.length !== (circle ? 1 : 2)) return;
  function radius(token: string, size: number, distances: number[]) {
    if (token === "closest-side") return Math.min(...distances.map(Math.abs));
    if (token === "farthest-side") return Math.max(...distances.map(Math.abs));
    return dimension(token, size);
  }
  const rx = circle ? radius(parts[0]!, Math.hypot(w, h) / Math.SQRT2, [x, w - x, y, h - y])
    : radius(parts[0]!, w, [x, w - x]);
  const ry = circle ? rx : radius(parts[1]!, h, [y, h - y]);
  // An unknown radius may reach either side of the reference box.
  if (![x, y, rx, ry].every(Number.isFinite)) return estimate(box);
  if (rx < 0 || ry < 0) return;
  const cx = box.left + x, cy = box.top + y;
  return rounded({ left: cx - rx, top: cy - ry, right: cx + rx, bottom: cy + ry },
    [rx, rx, rx, rx], [ry, ry, ry, ry]);
}

function polygon(css: string, box: Area): Shape | undefined {
  const parts = partsOf(css, ",");
  const evenOdd = parts[0] === "evenodd";
  if (evenOdd || parts[0] === "nonzero") parts.shift();
  if (!parts.length || parts.length > 128) return;
  const points: Point[] = [];
  for (const pair of parts) {
    const xy = partsOf(pair);
    if (xy.length !== 2) return;
    points.push({ x: box.left + dimension(xy[0]!, box.right - box.left), y: box.top + dimension(xy[1]!, box.bottom - box.top) });
  }
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  if (![...xs, ...ys].every(Number.isFinite)) {
    const axis = (values: number[], edge: number) => values.map(v => Number.isFinite(v) ? v : edge);
    return estimate({ left: Math.min(...axis(xs, box.left)), right: Math.max(...axis(xs, box.right)),
      top: Math.min(...axis(ys, box.top)), bottom: Math.max(...axis(ys, box.bottom)) });
  }
  const edges = points.map((a, i) => ({ a, b: points[(i + 1) % points.length]! })).filter(({ a, b }) => a.y !== b.y);
  return {
    edges,
    box: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) },
    levels(area) {
      // Split at vertices and crossings of the final text rectangle's sides.
      const levels = [...ys];
      for (const { a, b } of edges) {
        for (const x of [area.left, area.right]) {
          const t = (x - a.x) / (b.x - a.x);
          if (t > 0 && t < 1) levels.push(a.y + t * (b.y - a.y));
        }
      }
      return levels;
    },
    spans(y) {
      const crossings = edges.filter(({ a, b }) => (a.y > y) !== (b.y > y)).map(({ a, b }) =>
        ({ x: a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x), direction: Math.sign(b.y - a.y) }))
        .sort((a, b) => a.x - b.x);
      const spans: Span[] = [];
      let winding = 0, start = 0;
      for (const { x, direction } of crossings) {
        if (evenOdd ? winding % 2 !== 0 : winding !== 0) spans.push([start, x]);
        winding += direction;
        start = x;
      }
      return spans;
    },
  };
}

// Chromium returns the used shorthand values in CSS pixels. Apply the
// geometry box before resolving percentages, including for off-centre shapes.
function adjust(box: Area, css: string | undefined, sign: number) {
  const values = css && four(css);
  if (!values) return false;
  box.top += sign * length(values[0], NaN);
  box.right -= sign * length(values[1], NaN);
  box.bottom -= sign * length(values[2], NaN);
  box.left += sign * length(values[3], NaN);
  return Object.values(box).every(Number.isFinite);
}

export function parseShape(css: string, bounds: Area, border?: string, padding?: string, margin?: string): Shape | undefined {
  const reference = /^(border-box|padding-box|content-box|margin-box)(?: |$)| (border-box|padding-box|content-box|margin-box)$/.exec(css);
  const kind = reference?.[1] ?? reference?.[2];
  const box = { ...bounds };
  if (kind === "margin-box" && !adjust(box, margin, -1)) return;
  if ((kind === "padding-box" || kind === "content-box") && !adjust(box, border, 1)) return;
  if (kind === "content-box" && !adjust(box, padding, 1)) return;
  const path = reference ? css.replace(reference[0], "") : css;
  if (!path && reference) return inset("0", box);
  const match = /^(inset|circle|ellipse|polygon)\((.*)\)$/.exec(path.replace(/\s+/g, " "));
  if (!match) return;
  const args = match[2]!.trim();
  if (!partsOf(args).length || /\b(url|path)\(/.test(args)) return;
  const shape = match[1] === "inset" ? inset(args, box) : match[1] === "polygon" ? polygon(args, box)
    : ellipse(args, box, match[1] === "circle");
  if (shape?.uncertain && !/\b(calc|min|max|clamp)\(/.test(args)) return;
  return shape;
}

// Also split at crossings of polygon edges, including self-intersections.
// Their order is then constant throughout each open horizontal strip.
function crossing(first: Edge, second: Edge) {
  const { a, b } = first, { a: c, b: d } = second;
  const dx = b.x - a.x, dy = b.y - a.y, ex = d.x - c.x, ey = d.y - c.y;
  const det = dx * ey - dy * ex;
  if (!det) return;
  const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / det;
  const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / det;
  if (t > 0 && t < 1 && u > 0 && u < 1) return a.y + t * dy;
}

export function overlaps(area: Area, shapes: Shape[]): boolean | undefined {
  if (!shapes.length) return true;
  if (shapes.some(shape => shape.uncertain)) return;
  const levels = new Set([area.top, area.bottom]);
  const edges: Edge[] = [];
  for (const shape of shapes) {
    for (const y of shape.levels(area)) if (y > area.top && y < area.bottom) levels.add(y);
    for (const edge of shape.edges ?? []) {
      if (edges.length >= 128) return;
      for (const previous of edges) {
        const y = crossing(edge, previous);
        if (y !== undefined && y > area.top && y < area.bottom) levels.add(y);
      }
      edges.push(edge);
    }
    if (levels.size > 512) return;
  }
  const sorted = [...levels].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    const y = (sorted[i - 1]! + sorted[i]!) / 2;
    let spans: Span[] = [[area.left, area.right]];
    for (const shape of shapes) {
      const clips = shape.spans(y);
      spans = spans.flatMap(([l, r]) => clips.map(([a, b]): Span => [Math.max(a, l), Math.min(b, r)])
        .filter(([a, b]) => b - a > 1e-9));
      if (!spans.length) break;
    }
    if (spans.length) return true;
  }
  // With multiple curved boundaries a narrow common slice may lie between
  // samples. Never silently discard a possible duplicate in another frame.
  if (shapes.length === 1 || shapes.every(shape => shape.edges)) return false;
}
