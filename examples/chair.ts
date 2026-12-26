import { box, finish, rod } from "flesh";

const seat = box(0.46, 0.05, 0.44).round(0.018).up(0.45).color("#8f5f3a").wood();
const legs = rod(0.445, 0.022).taper(1.4).under(seat, 0.02).corners(0.36, 0.34).color("#5d3c26").wood();
const back = box(0.46, 0.46, 0.04).round(0.018).tilt(-8).on(seat, 0.01).back(0.22).color("#8f5f3a").wood();

export default finish({ seat, legs, back }, 0.4);
