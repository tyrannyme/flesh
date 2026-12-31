import { maths } from "../../kernel.ts";
import { png, unpng } from "../../png.ts";
import { Scene, field, int, properties, property } from "./binary.ts";
import { embedded, Input, type Material, type TextureInfo } from "./input.ts";

const pow = maths("pow");

// IEC 61966-2-1. glTF vertex colours and tint factors are linear. FBX
// consumers including FBXLoader read the colour layer as sRGB.
export const srgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * pow(v, 1 / 2.4) - 0.055);

export type Decode = (bytes: Uint8Array, mimeType: string) => {
  width: number;
  height: number;
  pixels: Uint8Array;
};

function tinted(data: Uint8Array, mime: string, factor: number[], decode?: Decode) {
  const image = mime === "image/png" ? unpng(data) : decode!(data, mime);
  const rgba = "rgba" in image ? image.rgba : new Uint8Array(image.pixels);
  if (rgba.length !== image.width * image.height * 4)
    throw new Error("Return four RGBA bytes per pixel from decode.");
  const tables = factor.map((by, c) =>
    Uint8Array.from({ length: 256 }, (_, i) => {
      const v = i / 255;
      const linear = v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4);
      return Math.round(255 * (c === 3 ? v * by : srgb(linear * by)));
    }),
  );
  for (let i = 0; i < rgba.length; i++) rgba[i] = tables[i % 4]![rgba[i]!]!;
  return png({ width: image.width, height: image.height, rgb: rgba });
}

// KHR_texture_transform is applied before changing the V origin to the bottom.
function placement(info?: TextureInfo) {
  const transform = info?.extensions?.KHR_texture_transform;
  const [u = 0, v = 0] = transform?.offset ?? [],
    [x = 1, y = 1] = transform?.scale ?? [];
  const angle = transform?.rotation ?? 0;
  return { set: transform?.texCoord ?? info?.texCoord ?? 0, u, v, x, y, angle };
}
type Placement = ReturnType<typeof placement>;
export function materials(
  scene: Scene,
  input: Input,
  leftOut: string[],
  missingTextures: Set<string>,
  decode?: Decode,
) {
  const { model } = input;
  const videos = new Map<string, { id: bigint; file: string; baked: boolean }>();
  const made = new Map<number, { id: bigint; uv: Placement; textured: boolean }>();
  function texture(info: TextureInfo, factor: number[], slot: string, id: bigint, material: string) {
    const texture = model.textures?.[info.index];
    const source = texture?.source ?? texture?.extensions?.EXT_texture_webp?.source;
    const image = model.images?.[source!];
    const external = image?.uri && !image.uri.startsWith("data:") ? image.uri : undefined;
    const label = (external ?? image?.name)?.split(/[\\/]/).pop() || `${material}: ${slot}`;
    if (!image || external || (image.bufferView === undefined && !image.uri)) {
      missingTextures.add(label);
      return;
    }
    const key = JSON.stringify([source, ...factor]);
    let video = videos.get(key);
    if (!video) {
      let data: Uint8Array = image.uri ? embedded(image.uri) : input.view(image.bufferView!);
      let format = data[0] === 137 ? "png" : data[0] === 255 ? "jpg" : data[0] === 82 ? "webp" : "";
      const mime = image.mimeType ?? image.uri?.split(";")[0]?.slice(5) ?? "image/" + format;
      const tint = factor.some((value) => value !== 1);
      if (format !== "png" && format !== "jpg" && !decode) {
        missingTextures.add(label);
        return;
      }
      // Preserve JPEG bytes. For those pictures the material carries the tint.
      const baked = format !== "jpg";
      if (baked && (tint || format !== "png")) {
        data = tinted(data, mime, factor, decode);
        format = "png";
      }
      const file = `image-${videos.size + 1}.${format}`;
      video = {
        file, baked,
        id: scene.object(
          "Video",
          file,
          "Clip",
          field("Type", "Clip"),
          properties(property("Path", "KString", file)),
          field("UseMipMap", int(0)),
          field("Filename", file),
          field("RelativeFilename", file),
          field("Content", Buffer.from(data)),
        ),
      };
      videos.set(key, video);
    }
    const sampler = texture?.sampler === undefined ? undefined : model.samplers?.[texture.sampler];
    const name = slot + "_" + id;
    const map = scene.object(
      "Texture",
      name,
      "",
      field("Type", "TextureVideoClip"),
      field("Version", int(202)),
      field("TextureName", name + "\0\x01Texture"),
      field("Media", video.file + "\0\x01Video"),
      field("FileName", video.file),
      field("RelativeFilename", video.file),
      properties(
        property("UVSet", "KString", "Textures"),
        property("WrapModeU", "enum", int(Number(sampler?.wrapS === 33071))),
        property("WrapModeV", "enum", int(Number(sampler?.wrapT === 33071))),
      ),
    );
    scene.connect(video.id, map);
    scene.connect(map, id, slot);
    return { map, baked: video.baked };
  }
  return (index = -1) => {
    const existing = made.get(index);
    if (existing) return existing;
    const material: Material = index === -1 ? {} : model.materials![index]!;
    const name = material.name || `Material ${index + 1}`;
    const pbr = material.pbrMetallicRoughness;
    const base = pbr?.baseColorTexture;
    const alpha = !!material.alphaMode && material.alphaMode !== "OPAQUE";
    const colour = pbr?.baseColorFactor ?? [1, 1, 1, 1];
    const glow = material.emissiveFactor ?? [0, 0, 0];
    const strength = Number(
      material.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1,
    );
    const settings = properties();
    const id = scene.object(
      "Material",
      name,
      "",
      field("Version", int(102)),
      field("ShadingModel", "Phong"),
      field("MultiLayer", int(0)),
      settings,
    );
    const missing: string[] = [];
    if (pbr?.metallicRoughnessTexture) missing.push("metallic", "roughness");
    if (material.occlusionTexture) missing.push("occlusion");
    for (const extension of Object.values(material.extensions ?? {}))
      for (const key of Object.keys(extension)) if (key.endsWith("Texture")) missing.push(key);
    if (missing.length) leftOut.push(`${name}: ${missing.join(", ")}`);
    const uv = placement(base ?? material.emissiveTexture ?? material.normalTexture);
    const other: string[] = [];
    let textured = false;
    function attach(info: TextureInfo | undefined, factor: number[], slot: string, label: string) {
      if (!info) return;
      if (JSON.stringify(placement(info)) !== JSON.stringify(uv)) {
        other.push(label);
        return;
      }
      const result = texture(info, factor, slot, id, name);
      if (!result) return;
      textured = true;
      if (slot === "DiffuseColor" && alpha) scene.connect(result.map, id, "TransparencyFactor");
      return result.baked;
    }
    const baked = attach(base, [...colour.slice(0, 3), alpha ? colour[3]! : 1], "DiffuseColor", "Base Color");
    const lit = attach(material.emissiveTexture, [...glow, 1], "EmissiveColor", "Emission Color");
    attach(material.normalTexture, [1, 1, 1, 1], "NormalMap", "Normal");
    const diffuse = baked ? [1, 1, 1] : colour.slice(0, 3);
    const opacity = alpha && !baked ? colour[3]! : 1;
    const emission = lit ? [1, 1, 1] : glow;
    settings.children.push(
      property("DiffuseColor", "Color", ...diffuse),
      property("Diffuse", "Color", ...diffuse.map(srgb)),
      property("Opacity", "Number", opacity),
      property("TransparencyFactor", "Number", 1 - opacity),
      property("EmissiveColor", "Color", ...emission),
      property("Emissive", "Color", ...emission.map(srgb)),
      property("EmissiveFactor", "Number", strength),
      property("Shininess", "Number", 100 * (1 - (pbr?.roughnessFactor ?? 1)) ** 2),
      property("ReflectionFactor", "Number", pbr?.metallicFactor ?? 1),
    );
    if (other.length) leftOut.push(`${name}: ${other.join(", ")}, on other UVs than its colour`);
    const result = {
      id,
      uv,
      textured,
    };
    made.set(index, result);
    return result;
  };
}
