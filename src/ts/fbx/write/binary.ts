import { deflateSync } from "node:zlib";

// FBX 7.4 records and property tags: Blender Foundation's public binary format
// specification (code.blender.org/2013/08/fbx-binary-file-format-specification/).
// Object names, class suffixes and the footer follow files read by ufbx and FBXLoader.
type ArrayValue = Int32Array | Float32Array | Float64Array | BigInt64Array;
type Value = number | bigint | string | boolean | Buffer | ArrayValue | { int: number };
export const int = (value: number) => ({ int: value });
export interface Element {
  name: string;
  values: Value[];
  children: Element[];
}
export function field(name: string, ...values: Value[]): Element {
  return { name, values, children: [] };
}
export function section(name: string, children: Element[], ...values: Value[]): Element {
  return { name, values, children };
}
export const property = (name: string, type: string, ...values: Value[]) =>
  field(
    "P",
    name,
    type,
    type === "KTime" ? "Time" : type === "double" ? "Number" : type === "int" ? "Integer" : "",
    type.startsWith("Lcl ") || type === "Number" || type === "Color" ? "A" : "",
    ...values,
  );
export const properties = (...items: Element[]) => section("Properties70", items);

function encode(roots: Element[]) {
  let bytes = Buffer.allocUnsafe(4096);
  let cursor = 0;
  function reserve(size: number) {
    const position = cursor;
    cursor += size;
    if (cursor > 0xffffffff)
      throw new Error(
        "This scene exceeds the 4 GB limit of FBX 7.4. Split it into smaller models.",
      );
    if (cursor > bytes.length) {
      const next = Buffer.allocUnsafe(Math.max(cursor, bytes.length * 2));
      bytes.copy(next, 0, 0, position);
      bytes = next;
    }
    return position;
  }
  function write(data: Uint8Array) {
    const start = reserve(data.length);
    bytes.set(data, start);
  }
  function value(item: Value) {
    const tag = reserve(1);
    function type(letter: string, size: number) {
      bytes[tag] = letter.charCodeAt(0);
      return reserve(size);
    }
    if (typeof item === "number") {
      if (!Number.isFinite(item)) throw new Error("Invalid FBX number.");
      const at = type("D", 8);
      bytes.writeDoubleLE(item, at);
    } else if (typeof item === "bigint") {
      const at = type("L", 8);
      bytes.writeBigInt64LE(item, at);
    } else if (typeof item === "boolean") {
      const at = type("C", 1);
      bytes[at] = Number(item);
    } else if (typeof item === "string" || Buffer.isBuffer(item)) {
      const data = typeof item === "string" ? Buffer.from(item) : item;
      const at = type(typeof item === "string" ? "S" : "R", 4);
      bytes.writeUInt32LE(data.length, at);
      write(data);
    } else if ("int" in item) {
      const at = type("I", 4);
      bytes.writeInt32LE(item.int, at);
    } else {
      const at = type(
        item instanceof Float64Array
          ? "d"
          : item instanceof Float32Array
            ? "f"
            : item instanceof BigInt64Array
              ? "l"
              : "i",
        12,
      );
      const raw = new Uint8Array(item.buffer, item.byteOffset, item.byteLength);
      // A zlib stream cannot improve an empty array or a single 64-bit value.
      const packed = raw.length > 8 ? deflateSync(raw) : raw;
      const compressed = packed.length < raw.length;
      const payload = compressed ? packed : raw;
      bytes.writeUInt32LE(item.length, at);
      bytes.writeUInt32LE(compressed ? 1 : 0, at + 4);
      bytes.writeUInt32LE(payload.length, at + 8);
      write(payload);
    }
  }
  const end = Buffer.alloc(13);
  function emit({ name, values, children }: Element) {
    const start = reserve(13);
    bytes[start + 12] = name.length;
    write(Buffer.from(name));
    const begin = cursor;
    for (const item of values) value(item);
    bytes.writeUInt32LE(values.length, start + 4);
    bytes.writeUInt32LE(cursor - begin, start + 8);
    for (const child of children) emit(child);
    if (children.length || !values.length) write(end);
    bytes.writeUInt32LE(cursor, start);
  }
  write(Buffer.from("Kaydara FBX Binary  \0\x1a\0"));
  const version = Buffer.alloc(4);
  version.writeUInt32LE(7400);
  write(version);
  for (const root of roots) emit(root);
  write(end);
  write(Buffer.from("fabcab09d0c8d466b176fb831cf7267e", "hex"));
  write(Buffer.alloc(16 - (cursor % 16) + 4));
  write(version);
  write(Buffer.alloc(120));
  write(Buffer.from("f85a8c6adef5d97eece90ce3758f290b", "hex"));
  return new Uint8Array(bytes.subarray(0, cursor));
}

export class Scene {
  objects: Element[] = [];
  connections: Element[] = [];
  takes: Element[] = [];
  stop = 0n;
  durations: number[] = [];
  object(kind: string, name: string, type: string, ...children: Element[]) {
    const id = BigInt(this.objects.length + 2);
    const suffix =
      type === "Cluster" || type === "BlendShapeChannel"
        ? "SubDeformer"
        : kind.replace(/^Animation/, "Anim");
    this.objects.push(section(kind, children, id, name + "\0\x01" + suffix, type));
    return id;
  }
  connect(child: bigint, parent: bigint, slot?: string) {
    this.connections.push(
      slot ? field("C", "OP", child, parent, slot) : field("C", "OO", child, parent),
    );
  }
  finish() {
    const counts = new Map([["GlobalSettings", 1]]);
    for (const { name } of this.objects) counts.set(name, (counts.get(name) ?? 0) + 1);
    // Keep glTF coordinates. FBX counts centimetres per file unit and names
    // the positive Z axis facing the viewer (the view looks along -Z).
    // Interchange samples whole frames. Prefer 24 fps when it fits every take,
    // otherwise try the other standard FBX rates before rounding a clip short.
    const rates = [[24, 11], [30, 6], [25, 10], [60, 3], [120, 1]] as const;
    const rate = rates.find(([fps]) => this.durations.every((t) => Math.abs(t * fps - Math.round(t * fps)) < 0.0001));
    const settings = properties(
      ...Object.entries({
        UpAxis: 1,
        UpAxisSign: 1,
        FrontAxis: 2,
        FrontAxisSign: 1,
        CoordAxis: 0,
        CoordAxisSign: 1,
        OriginalUpAxis: 1,
        OriginalUpAxisSign: 1,
      }).map(([key, v]) => property(key, "int", int(v))),
      property("UnitScaleFactor", "double", 100),
      property("OriginalUnitScaleFactor", "double", 100),
      property("TimeMode", "enum", int(rate?.[1] ?? 1)),
      property("TimeSpanStart", "KTime", 0n),
      property("TimeSpanStop", "KTime", this.stop),
    );
    return encode([
      section("FBXHeaderExtension", [
        field("FBXHeaderVersion", int(1003)),
        field("FBXVersion", int(7400)),
        field("EncryptionType", int(0)),
      ]),
      // Matched records observed in a binary 7.4 file exported by Blender 4.5.
      // Unreal Interchange needs both with this footer. Neither uses the wall clock.
      field("FileId", Buffer.from("28b32aebb624ccc2bfc8b02aa92bfcf1", "hex")),
      field("CreationTime", "1970-01-01 10:00:00:000"),
      section("GlobalSettings", [field("Version", int(1000)), settings]),
      section("Documents", [
        field("Count", int(1)),
        section(
          "Document",
          [
            properties(
              property("SourceObject", "object"),
              property("ActiveAnimStackName", "KString", ""),
            ),
            field("RootNode", 0n),
          ],
          1n,
          "Scene",
          "Scene",
        ),
      ]),
      section("References", []),
      section("Definitions", [
        field("Version", int(100)),
        field("Count", int(this.objects.length + 1)),
        ...Array.from(counts, ([name, count]) =>
          section("ObjectType", [field("Count", int(count))], name),
        ),
      ]),
      section("Objects", this.objects),
      section("Connections", this.connections),
      section("Takes", [field("Current", ""), ...this.takes]),
    ]);
  }
}
