import { binary } from "./glb.ts";
import { png } from "./png.ts";
import { embedded, mapping, opened, textureMaps, transformed } from "./read.ts";

type Decode = (bytes: Uint8Array, mimeType: string) => { width: number; height: number; pixels: Uint8Array };

/** Embed decoded pictures as PNGs and put texture transforms into the UVs. All indices into the original file stay valid. */
export function prepareGlb(file: Uint8Array, { decode }: { decode?: Decode } = {}): Uint8Array {
  const { json, view, numbers, data } = opened(file);
  const chunks = [data];
  json.bufferViews ??= [];
  json.buffers ??= [{ byteLength: 0 }];
  let size = data.length;
  let changed = false;
  const add = (bytes: Uint8Array, target?: number) => {
    const index = json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, target }) - 1;
    const pad = new Uint8Array(-bytes.length & 3);
    chunks.push(bytes, pad);
    size += bytes.length + pad.length;
    changed = true;
    return index;
  };
  const remove = (name: string) => {
    for (const list of ["extensionsUsed", "extensionsRequired"]) {
      if (!json[list]?.includes(name)) continue;
      json[list] = json[list].filter((s: string) => s !== name);
      if (!json[list].length) delete json[list];
      changed = true;
    }
  };
  const forget = (item: any, name: string) => {
    delete item.extensions[name];
    if (!Object.keys(item.extensions).length) delete item.extensions;
    changed = true;
  };

  // An EXT_texture_webp texture may have a second, fallback source. Choose the extension before replacing any pictures.
  for (const t of json.textures ?? []) if (t.extensions?.EXT_texture_webp) {
    t.source = t.extensions.EXT_texture_webp.source;
    forget(t, "EXT_texture_webp");
  }
  remove("EXT_texture_webp");
  const decoded = new Map<number | string, number>();
  for (const [i, image] of (json.images ?? []).entries()) {
    const { bufferView } = image;
    const name = `prepareGlb: picture "${image.name ?? i}"`;
    const { bytes, mimeType } = embedded(image, (at) => {
      const v = json.bufferViews?.[at];
      if (!v || (v.buffer ?? 0) !== 0 || (v.byteOffset ?? 0) < 0 || view(at).bytes.length !== v.byteLength)
        throw new Error(`${name} is missing or cut short. Embed the pictures when exporting.`);
      return view(at).bytes;
    });
    if (mimeType === "image/png") {
      if (bufferView === undefined) {
        image.mimeType = mimeType;
        image.bufferView = add(bytes);
        delete image.uri;
      }
      continue;
    }
    if (mimeType !== "image/jpeg" && mimeType !== "image/webp")
      throw new Error(`${name} is ${mimeType}. Export it as PNG, JPEG or WebP.`);
    if (!decode) throw new Error(`${name} is ${mimeType}. Supply prepareGlb(bytes, { decode }) or embed a PNG.`);
    const key = bufferView ?? image.uri;
    if (!decoded.has(key)) {
      const { width, height, pixels } = decode(new Uint8Array(bytes), mimeType) ?? {};
      if (!Number.isSafeInteger(width) || width < 1 || width > 32768 || !Number.isSafeInteger(height) || height < 1 || height > 32768 ||
          !(pixels instanceof Uint8Array) || pixels.length !== width * height * 4)
        throw new Error(`${name} needs a synchronous decoder returning width and height from 1 to 32768 and pixels with four bytes per pixel (RGBA8).`);
      decoded.set(key, add(png({ width, height, rgb: pixels })));
    }
    image.bufferView = decoded.get(key);
    delete image.uri;
    image.mimeType = "image/png";
  }

  // Each distinct mapping gets a set. Put the common one in TEXCOORD_0 for the mesh editor.
  const byMaterial = (json.materials ?? []).map((m: any) => {
    const { slots, sets, unique } = textureMaps(m);
    if (!slots.some((t, i) => t && (t.extensions?.KHR_texture_transform || (t.texCoord ?? 0) !== sets[i]))) return [];
    const maps = unique.map(mapping);
    slots.forEach((t, i) => {
      if (!t) return;
      if (sets[i]) t.texCoord = sets[i];
      else delete t.texCoord;
      if (t.extensions?.KHR_texture_transform) forget(t, "KHR_texture_transform");
    });
    changed = true;
    return maps;
  });
  const made = new Map<string, number>();
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) {
    const maps: ReturnType<typeof mapping>[] = byMaterial[p.material] ?? [];
    if (!maps.length) continue;
    const before = { ...p.attributes };
    for (const [k, map] of maps.entries()) {
      const at = before[`TEXCOORD_${map.set}`];
      const a = json.accessors[at];
      if (a?.type !== "VEC2" || a.count !== json.accessors[before.POSITION].count)
        throw new Error(`prepareGlb: mesh "${mesh.name ?? ""}" needs TEXCOORD_${map.set} for each point. Export its UVs with the mesh.`);
      if (map.identity) {
        p.attributes[`TEXCOORD_${k}`] = at;
        continue;
      }
      const key = `${at} ${map.key}`;
      if (!made.has(key)) {
        const bufferView = add(transformed(numbers(at), map), 34962);
        made.set(key, json.accessors.push({ bufferView, componentType: 5126, type: "VEC2", count: a.count }) - 1);
      }
      p.attributes[`TEXCOORD_${k}`] = made.get(key);
    }
  }
  remove("KHR_texture_transform");
  if (!changed) return file;
  if (json.buffers.length !== 1 || json.buffers[0].uri)
    throw new Error("prepareGlb: export one embedded buffer with all the mesh data and pictures.");
  json.buffers[0].byteLength = size;
  return binary(json, chunks, size);
}
