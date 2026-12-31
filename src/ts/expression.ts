import { call, op } from "./kernel.ts";
import { material, Shape, type Flat, type Texture } from "./shape.ts";

interface Expression {
  /** Middle as seen from +Z and the width and height of the open picture, in metres. */
  at: Flat;
  size: Flat;
  /** A cutout PNG, or a shape to draw from the front as a card. */
  image: Texture | Shape;
  /** Start shut and open at 1. Otherwise start open and shut at 1. */
  opens?: boolean;
  /** Fraction of the picture's height left in the shut line. */
  shut?: number;
  /** How far above the middle the ends of the shut line lie, in metres. */
  bend?: number;
  /** Clearance in front of the skin, in metres. */
  out?: number;
}

/** A painted eye or mouth on the front of a head. Give its name to a clip's mood. Returns the patch alone. */
export function expression(head: Shape, name: string, options: Expression): Shape {
  if (typeof name !== "string" || !name.trim()) throw new Error('expression: name the morph, as in "blink".');
  const who = `expression ${name}`;
  if (!(head instanceof Shape) || !head.mesh.corners.length) throw new Error(`${who}: give it a head with a surface.`);
  if (!options || typeof options !== "object") throw new Error(`${who}: give { at, size, image } after the name.`);
  const { at, size, image, opens = false, shut = 0.12, bend = 0, out } = options;
  const odd = Object.keys(options).find((k) => !["at", "size", "image", "opens", "shut", "bend", "out"].includes(k));
  if (odd) throw new Error(`${who}: there is no "${odd}". Use at, size, image, opens, shut, bend or out.`);
  if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) throw new Error(`${who}: give at as [x, y] seen from the front.`);
  if (!Array.isArray(size) || size.length !== 2 || !size.every((x) => Number.isFinite(x) && x > 0)) throw new Error(`${who}: give size as [width, height], both above 0.`);
  if (typeof opens !== "boolean" || !Number.isFinite(shut) || !(shut > 0 && shut < 1)) throw new Error(`${who}: opens is true or false. Give shut between 0 and 1, such as 0.12, so the line keeps some height.`);
  const lift = out ?? Math.max(...size) * 0.01;
  if (!Number.isFinite(bend) || !Number.isFinite(lift) || lift <= 0) throw new Error(`${who}: give bend and out in metres, with out above 0.`);
  if (image instanceof Shape ? !image.mesh.corners.length : !(image?.name && image.png instanceof Uint8Array && image.png.length)) throw new Error(`${who}: give image as a shape or a picture with a name and PNG bytes.`);

  const r = call(op.expression, [...at, ...size, shut, bend, lift], [], [{ ...head.mesh, layers: [] }]);
  if (!r.int()) throw new Error(`${who}: part of the picture at [${at}] misses the head. Move it inward, reduce size or bend it less.`);
  const mesh = r.mesh();
  const open = new Shape(mesh);
  const closed = new Shape({ ...mesh, co: r.rest().f });
  const patch = opens ? closed.morph(name, open) : open.morph(name, closed);
  const ink = image instanceof Shape ? image.card({ name, size: 128 }).materials[0]!.image! : image;
  return patch.smooth().of(material(name, "#fff", { image: ink, cut: true }));
}
