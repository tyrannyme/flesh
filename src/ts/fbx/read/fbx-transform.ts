import { Euler, Matrix4, Quaternion, Vector3 } from "../math.js";
import type { FbxObject } from "./fbx-tree.ts";
import { check } from "./glb.ts";

export function axes(settings: FbxObject) {
  const m = new Matrix4().makeScale(0, 0, 0);
  const unit = settings.number("UnitScaleFactor", 1) / 100;
  for (const [i, name] of ["Coord", "Up", "Front"].entries()) {
    const axis = settings.number(name + "Axis", i),
      sign = settings.number(name + "AxisSign", 1);
    check([0, 1, 2].includes(axis) && Math.abs(sign) === 1, "Invalid FBX axes.");
    m.elements[4 * axis + i] = unit * sign;
  }
  check(unit > 0 && m.determinant() !== 0, "Invalid FBX units or axes.");
  return m;
}

function rotation([x, y, z]: number[], order = 0) {
  // FBX stores the application order. Three's Euler names the matrix product.
  const sequence = (["ZYX", "YZX", "XZY", "ZXY", "YXZ", "XYZ"] as const)[order] ?? "ZYX";
  const r = Math.PI / 180;
  return new Quaternion().setFromEuler(new Euler(x! * r, y! * r, z! * r, sequence));
}

export function geometric(model: FbxObject) {
  return new Matrix4().compose(
    new Vector3(...model.vector("GeometricTranslation")),
    rotation(model.vector("GeometricRotation")),
    new Vector3(...model.vector("GeometricScaling", 1)),
  );
}

// Autodesk FBX SDK, "Transformations in a Scene". Expanding the pivot
// translations keeps the local rotation defined even on zero-scale frames.
export function localTransform(m: FbxObject) {
  const rp = new Vector3(...m.vector("RotationPivot")),
    sp = new Vector3(...m.vector("ScalingPivot"));
  const outer = rp.clone().add(new Vector3(...m.vector("RotationOffset")));
  const inner = sp
    .clone()
    .sub(rp)
    .add(new Vector3(...m.vector("ScalingOffset")));
  const pre = rotation(m.vector("PreRotation")),
    post = rotation(m.vector("PostRotation")).invert();
  const order = m.number("RotationOrder");
  const defaults = [
    m.vector("Lcl Translation"),
    m.vector("Lcl Rotation"),
    m.vector("Lcl Scaling", 1),
  ];
  function evaluate([t, r, s] = defaults) {
    const q = pre.clone().multiply(rotation(r!, order)).multiply(post).normalize();
    const scale = new Vector3(...s!);
    const position = sp
      .clone()
      .multiply(scale)
      .negate()
      .add(inner)
      .applyQuaternion(q)
      .add(outer)
      .add(new Vector3(...t!));
    return { position, q, scale };
  }
  return { defaults, evaluate };
}

// FBX SDK inheritance modes: RSrs follows the parent's full transform.
// RrSs moves the parent's scale after the child's rotation. Rrs omits it
// except when positioning the child. Split scale from rotation at these forks,
// so even an animated, non-uniform scale needs neither shear nor division.
export type Inheritance = { pivot: Map<FbxObject, number>; sources: Map<FbxObject, FbxObject[]> };
export function inherited(
  model: FbxObject,
  parents: FbxObject[],
  local: ReturnType<ReturnType<typeof localTransform>["evaluate"]>,
  scaleOf: (p: FbxObject) => Vector3,
) {
  for (const parent of parents) {
    const scale = scaleOf(parent);
    local.position.multiply(scale);
    if (model.number("InheritType") === 0) local.scale.multiply(scale);
  }
  return local;
}
