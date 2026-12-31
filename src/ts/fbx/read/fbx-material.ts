import { png, unpng } from "../../png.ts";
import { check, Glb, maxModelBytes } from "./glb.ts";
import type { FbxObject } from "./fbx-tree.ts";
import type { FbxOptions } from "./index.ts";

type Size = { width: number; height: number };

const u16 = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
const u32 = (bytes: Uint8Array, at: number) => u16(bytes, at) * 65536 + u16(bytes, at + 2);
const le = (bytes: Uint8Array, at: number, length: number) =>
  Array.from({ length }).reduce<number>((sum, _, i) => sum + bytes[at + i]! * 2 ** (8 * i), 0);
const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));

type Format = "png" | "jpeg" | "webp";

function formatOf(bytes: Uint8Array): Format | undefined {
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpeg";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  return undefined;
}

function imageSize(bytes: Uint8Array): (Size & { format: Format }) | undefined {
  const format = formatOf(bytes);
  if (format === "png" && bytes.length >= 24)
    return { format, width: u32(bytes, 16), height: u32(bytes, 20) };
  if (format === "webp" && bytes.length >= 30) {
    const kind = ascii(bytes, 12, 4);
    if (kind === "VP8X")
      return { format, width: le(bytes, 24, 3) + 1, height: le(bytes, 27, 3) + 1 };
    if (kind === "VP8L") {
      const bits = le(bytes, 21, 4);
      return { format, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8 ")
      return { format, width: le(bytes, 26, 2) & 0x3fff, height: le(bytes, 28, 2) & 0x3fff };
  }
  if (format === "jpeg") {
    // Segments follow each other; the first start-of-frame marker holds the size.
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) return undefined;
      const marker = bytes[at + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { format, width: u16(bytes, at + 7), height: u16(bytes, at + 5) };
      at += marker === 0xff ? 1 : 2 + (marker === 0xd8 || marker === 0x01 ? 0 : u16(bytes, at + 2));
    }
  }
  return undefined;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
export function materials({ file, decode }: FbxOptions, glb: Glb) {
  const missing = new Set<string>(),
    images = new Map<string, number>(),
    cache = new Map<string, number>();
  let visits = 0;
  function texture(map: FbxObject, sets: string[]) {
    const video = map.connected("Video")[0] ?? map;
    const location = (
      video.text("RelativeFilename") ||
      map.text("RelativeFilename") ||
      video.text("Filename") ||
      map.text("FileName") ||
      video.name
    ).replaceAll("\\", "/");
    const name = location.split("\0")[0]!.split(/[/:]/).at(-1)!;
    const content = video.get("Content")?.values;
    const key = content?.length ? "video:" + video.id : "file:" + name;
    if (!images.has(key)) {
      let bytes: Uint8Array | undefined;
      if (content?.length)
        bytes = Buffer.isBuffer(content[0]) ? content[0] : Buffer.from(content.join(""), "base64");
      if (!bytes?.length) {
        bytes = name && name !== "." && name !== ".." ? file?.(name) : undefined;
        if (!bytes?.length) missing.add(name || "Unnamed texture");
      }
      if (bytes?.length) {
        check(bytes.length <= maxModelBytes, name + " exceeds the texture size limit.");
        const info = imageSize(bytes);
        check(
          info &&
            info.width > 0 &&
            info.height > 0 &&
            info.width * info.height <= 64000000,
          name + ": Expected a PNG, JPEG or WebP texture.",
        );
        let format = info.format;
        if (format === "png") {
          try {
            unpng(bytes);
          } catch (error) {
            if (!decode) throw error;
            bytes = decoded(bytes, format);
          }
        } else if (decode) {
          bytes = decoded(bytes, format);
          format = "png";
        }
        function decoded(data: Uint8Array, type: string) {
          const { width, height, pixels } = decode!(data, "image/" + type);
          check(
            width === info!.width && height === info!.height && pixels.length === width * height * 4,
            name + ": decode must return RGBA8 at the original size.",
          );
          return png({ width, height, rgb: pixels });
        }
        const source =
          glb.images.push({ name, bufferView: glb.view(bytes), mimeType: "image/" + format }) - 1;
        const sampler =
          glb.samplers.push({
            wrapS: map.number("WrapModeU") ? 33071 : 10497,
            wrapT: map.number("WrapModeV") ? 33071 : 10497,
          }) - 1;
        if (format === "webp") glb.extensions.add("EXT_texture_webp");
        const index =
          glb.textures.push(
            format === "webp"
              ? { sampler, extensions: { EXT_texture_webp: { source } } }
              : { sampler, source },
          ) - 1;
        images.set(key, index);
      } else images.set(key, -1);
    }
    const index = images.get(key)!;
    if (index < 0) return;
    const texCoord = Math.max(0, sets.indexOf(String(map.properties.get("UVSet")?.[0] ?? "")));
    return { index, texCoord };
  }
  function material(m: FbxObject, sets: string[]) {
    const key = JSON.stringify([m.id, sets]);
    if (cache.has(key)) return cache.get(key)!;
    const maps = new Map<string, { index: number; texCoord: number }>();
    for (const { object, property } of m.links) {
      check(++visits < 200000, "Too many texture references.");
      if (object.key !== "Texture") continue;
      const slot = /normal|bump/i.test(property)
        ? "normal"
        : /emiss/i.test(property)
          ? "glow"
          : /ambient|occlusion/i.test(property)
            ? "occlusion"
            : /transparen|opacity/i.test(property)
              ? "alpha"
              : /diffuse|base.?color|^$/i.test(property)
                ? "base"
                : undefined;
      if (!slot) {
        glb.leftOut.add("Unsupported texture property " + property + ".");
        continue;
      }
      const info = texture(object, sets);
      if (info) maps.set(slot, info);
    }
    const alpha = clamp(m.number("Opacity", 1 - m.number("TransparencyFactor")));
    const opacity = maps.get("alpha");
    const base = maps.get("base") ?? opacity;
    if (opacity && base?.index !== opacity.index)
      glb.leftOut.add(m.name + " has a separate opacity map. Combine it with the colour image before export.");
    const diffuse = m.vector(m.properties.has("DiffuseColor") ? "DiffuseColor" : "Diffuse", 0.8);
    const color = base ? [1, 1, 1] : diffuse.map((v) => clamp(v * m.number("DiffuseFactor", 1)));
    const glow = m
      .vector("EmissiveColor", maps.has("glow") ? 1 : 0)
      .map((v) => clamp(v * m.number("EmissiveFactor", 1)));
    const index =
      glb.materials.push({
        name: m.name,
        alphaMode: alpha < 1 || maps.has("alpha") ? "BLEND" : "OPAQUE",
        pbrMetallicRoughness: {
          baseColorFactor: [...color, alpha],
          metallicFactor: clamp(m.number("ReflectionFactor")),
          roughnessFactor: 1 - Math.sqrt(clamp(m.number("Shininess", 25) / 100)),
          baseColorTexture: base,
        },
        normalTexture: maps.get("normal"),
        occlusionTexture: maps.get("occlusion"),
        emissiveTexture: maps.get("glow"),
        emissiveFactor: glow,
      }) - 1;
    cache.set(key, index);
    return index;
  }
  return { material, missing };
}
