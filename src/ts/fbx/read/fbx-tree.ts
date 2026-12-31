import { inflateSync } from "node:zlib";
import { check } from "./glb.ts";

type Value = number | string | Buffer;
const broken = "Damaged or truncated FBX record.";
const tooLarge = "FBX contains too much data. Split it into smaller files.";

/** Both encodings store named records with an ordered property list and children.
 * Keep 64-bit object identifiers exact even when they do not fit a JS number. */
export class RecordNode {
  key: string;
  values: Value[] = [];
  children: RecordNode[] = [];
  // Charge repeated visits, including instances and shared object links.
  // A small graph can expand into much more work than its file size suggests.
  budget: { visits: number };
  constructor(key: string, budget = { visits: 120_000_000 }) {
    this.budget = budget;
    this.key = key;
  }
  spend(n: number) {
    this.budget.visits -= n;
    check(this.budget.visits >= 0, tooLarge);
  }
  all(key: string) {
    this.spend(this.children.length);
    return this.children.filter((n) => n.key === key);
  }
  get(key: string) {
    this.spend(this.children.length);
    return this.children.find((n) => n.key === key);
  }
  text(key: string) {
    const value = this.get(key)?.values[0] ?? "";
    check(!Buffer.isBuffer(value) && String(value).length <= 16384, broken);
    return String(value);
  }
  numbers(key: string) {
    const values = this.get(key)?.values ?? [];
    this.spend(values.length);
    check(
      values.every((n) => typeof n === "number" && Number.isFinite(n)),
      "Invalid numbers in " + key + ".",
    );
    return values as number[];
  }
}

// Binary layout: Blender Foundation's "FBX binary file format specification".
// 7500 widened the three header fields. The endian flag applies inside arrays too.
function binary(bytes: Buffer) {
  let pos = 23,
    records = 0,
    values = 0;
  check(bytes[22] === 0 || bytes[22] === 1, broken);
  const le = bytes[22] === 0;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  function take(size: number) {
    const at = pos;
    pos += size;
    check(pos <= bytes.length, broken);
    return at;
  }
  const u32 = () => data.getUint32(take(4), le);
  const version = u32();
  const wide = version >= 7500;
  const field = () => (wide ? Number(data.getBigUint64(take(8), le)) : u32());
  function property(out: Value[]) {
    const type = String.fromCharCode(bytes[take(1)]!);
    if (type === "R" || type === "S") {
      const n = u32(),
        start = take(n);
      if (type === "R") out.push(bytes.subarray(start, pos));
      else {
        const text = bytes.toString("utf8", start, pos);
        const i = text.indexOf("\0\x01");
        out.push(i < 0 ? text : text.slice(i + 2) + "::" + text.slice(0, i));
      }
    } else if (type === "L") {
      const n = data.getBigInt64(take(8), le);
      out.push(Number.isSafeInteger(Number(n)) ? Number(n) : String(n));
    } else if (type === "I") out.push(data.getInt32(take(4), le));
    else if (type === "C" || type === "B") out.push(bytes[take(1)]!);
    else if (type === "Y") out.push(data.getInt16(take(2), le));
    else if (type === "D") out.push(data.getFloat64(take(8), le));
    else if (type === "F") out.push(data.getFloat32(take(4), le));
    else {
      check("fdlibc".includes(type), broken);
      const n = u32(),
        encoding = u32(),
        length = u32(),
        start = take(length);
      values += n;
      check(values <= 16000000, tooLarge);
      const stride = "dl".includes(type) ? 8 : "if".includes(type) ? 4 : 1;
      const size = n * stride;
      check(encoding === 0 || encoding === 1, broken);
      let buffer = bytes.subarray(start, pos);
      if (encoding) {
        try {
          buffer = inflateSync(buffer, { maxOutputLength: Math.max(1, size) });
        } catch {
          throw new Error("Damaged compressed FBX array.");
        }
      }
      check(buffer.length === size, broken);
      const view = new DataView(buffer.buffer, buffer.byteOffset, size);
      for (let i = 0; i < size; i += stride) {
        out.push(
          type === "d"
            ? view.getFloat64(i, le)
            : type === "f"
              ? view.getFloat32(i, le)
              : type === "i"
                ? view.getInt32(i, le)
                : type === "l"
                  ? Number(view.getBigInt64(i, le))
                  : view.getUint8(i),
        );
      }
    }
  }
  function group(parent: RecordNode, limit: number, depth: number) {
    check(depth < 128, broken);
    while (pos < limit) {
      const end = field(),
        count = field(),
        length = field(),
        name = bytes[take(1)]!;
      if (!end) {
        check(!count && !length && !name && (depth === 0 || pos === limit), broken);
        return;
      }
      check(end <= limit && end >= pos + name + length && count <= length, broken);
      values += count;
      check(++records <= 400000 && values <= 16000000, tooLarge);
      const n = new RecordNode(bytes.toString("utf8", take(name), pos), parent.budget);
      parent.children.push(n);
      const finish = pos + length;
      for (let i = 0; i < count; i++) property(n.values);
      check(pos === finish, broken);
      if (pos < end) group(n, end, depth + 1);
      check(pos === end, broken);
    }
    check(depth > 0, broken);
  }
  const root = new RecordNode("");
  group(root, bytes.length, 0);
  // Some writers omit the optional footer altogether.
  check(
    pos === bytes.length ||
      (bytes.length - pos >= 160 &&
        bytes.subarray(-16).toString("hex") === "f85a8c6adef5d97eece90ce3758f290b"),
    broken,
  );
  return { root, version };
}

// FBX ASCII arrays may wrap before or after a comma. In 6.x they have no count.
function ascii(source: string) {
  const lexer = /\s+|;[^\n\r]*|"[^"]*"|[{}:,*]|[^\s{}:,*";]+/y;
  let position = 0,
    records = 0,
    values = 0;
  function next() {
    while (position < source.length) {
      lexer.lastIndex = position;
      const match = lexer.exec(source);
      check(match, broken);
      position = lexer.lastIndex;
      if (!/^[\s;]/.test(match[0])) return match[0];
    }
    return "";
  }
  let token = next(),
    look = next();
  function shift() {
    const was = token;
    token = look;
    look = next();
    return was;
  }
  function expect(s: string) {
    check(shift() === s, broken);
  }
  function group(parent: RecordNode, depth: number) {
    check(depth < 128, broken);
    while (token && token !== "}") {
      check(++records <= 400000, tooLarge);
      const n = new RecordNode(shift(), parent.budget);
      parent.children.push(n);
      expect(":");
      if (token === "*") {
        shift();
        const count = Number(shift());
        expect("{");
        expect("a");
        expect(":");
        list(n);
        expect("}");
        check(n.values.length === count, broken);
      } else {
        list(n);
        if (String(token) === "{") {
          shift();
          group(n, depth + 1);
          expect("}");
        }
      }
    }
  }
  function list(n: RecordNode) {
    while (token && token !== "}" && token !== "{" && look !== ":") {
      check(++values <= 16000000, tooLarge);
      const word = shift();
      if (word === ",") continue;
      if (word.startsWith('"')) n.values.push(word.slice(1, -1).replaceAll("&quot;", '"'));
      else if (/^[+-]?\d{16,}$/.test(word) && !Number.isSafeInteger(Number(word)))
        n.values.push(word);
      else n.values.push(Number.isNaN(Number(word)) ? word : Number(word));
    }
  }
  const root = new RecordNode("");
  group(root, 0);
  check(!token, broken);
  const version = Number(root.get("FBXHeaderExtension")?.text("FBXVersion") || 0);
  return { root, version };
}

export class FbxObject extends RecordNode {
  id: string;
  name: string;
  kind: string;
  links: { object: FbxObject; property: string }[] = [];
  properties = new Map<string, Value[]>();
  constructor(node: RecordNode) {
    super(node.key, node.budget);
    this.children = node.children;
    this.values = node.values;
    this.id = String(node.values[0]);
    const start = node.values.length >= 3 ? 1 : 0;
    this.name = String(node.values[start] ?? "").replace(/^[^:]*::/, "");
    this.kind = String(node.values[start + 1] ?? "");
    for (const p of (node.get("Properties70") ?? node.get("Properties60"))?.children ?? []) {
      this.properties.set(String(p.values[0]), p.values.slice(p.key === "P" ? 4 : 3));
    }
  }
  connected(key: string) {
    this.spend(this.links.length);
    return this.links.filter((l) => l.object.key === key).map((l) => l.object);
  }
  number(key: string, fallback = 0) {
    const n = Number(this.properties.get(key)?.[0] ?? this.get(key)?.values[0] ?? fallback);
    check(Number.isFinite(n), "Invalid FBX property " + key + ".");
    return n;
  }
  vector(key: string, fallback = 0) {
    const p = this.properties.get(key) ?? this.get(key)?.values;
    const v = [0, 1, 2].map((i) => Number(p?.[i] ?? fallback));
    check(v.every(Number.isFinite), "Invalid FBX vector " + key + ".");
    return v;
  }
}

export function readFbx(input: Uint8Array) {
  check(input.length <= 256 * 1024 * 1024, tooLarge);
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const isAscii = bytes.toString("latin1", 0, 22) !== "Kaydara FBX Binary  \0\x1a";
  const { root, version } = isAscii ? ascii(bytes.toString()) : binary(bytes);
  check(
    (!version || (version >= 6100 && version <= 7700)) && root.get("Objects"),
    "Expected an FBX from version 6.1 to 7.7.",
  );
  const objects = new Map<string, FbxObject>();
  for (const node of root.get("Objects")!.children) {
    const obj = new FbxObject(node);
    check(obj.name.length < 4096 && obj.id.length < 4096 && objects.size < 100000, tooLarge);
    if (["Geometry", "Model", "Material", "Deformer", "Texture", "Video"].includes(obj.key))
      check(!objects.has(obj.id), "Duplicate FBX object identifier.");
    objects.set(obj.id, obj);
  }
  for (const c of root.get("Connections")?.children ?? []) {
    const [, from, to, property] = c.values;
    const child = objects.get(String(from)),
      parent = objects.get(String(to));
    if (child && parent) parent.links.push({ object: child, property: String(property ?? "") });
  }
  const all = (key: string) => [...objects.values()].filter((o) => o.key === key);
  const settings = new FbxObject(
    root.get("GlobalSettings") ?? root.get("Objects")!.get("GlobalSettings") ?? new RecordNode(""),
  );
  return { root, version, objects, all, settings, isAscii };
}
export type Fbx = ReturnType<typeof readFbx>;
