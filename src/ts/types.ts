// The types a script can name. Each is also a value, which is nothing: `import { box, Point } from "flesh"` leaves out the word `type`,
// and a script runs without a compiler that would take the name away.
import type * as Shapes from "./shape.ts";
import type * as Motion from "./motion.ts";
import type * as Finish from "./finish.ts";

const none = undefined as never;
export type Color = Shapes.Color;
export const Color = none;
export type Flat = Shapes.Flat;
export const Flat = none;
export type Here = Shapes.Here;
export const Here = none;
export type Ink = Shapes.Ink;
export const Ink = none;
export type Kind = Shapes.Kind;
export const Kind = none;
export type Material = Shapes.Material;
export const Material = none;
export type Mixed = Shapes.Mixed;
export const Mixed = none;
export type Point = Shapes.Point;
export const Point = none;
export type Texture = Shapes.Texture;
export const Texture = none;
export type Bone = Motion.Bone;
export const Bone = none;
export type Keys = Motion.Keys;
export const Keys = none;
export type Moves = Motion.Moves;
export const Moves = none;
export type Pose = Motion.Pose;
export const Pose = none;
export type Parts = Finish.Parts;
export const Parts = none;
