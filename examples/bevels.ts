import { box, drum, plate, rock, star } from "modeler";

export default {
  one: box(1, 1, 1).round(0.15, 1).left(3).color("#e0574f"),
  two: box(1, 1, 1).round(0.15, 2).left(1.5).color("#e0574f"),
  five: box(1, 1, 1).round(0.25, 5).color("#e0574f"),
  drum: drum(0.5, 1).round(0.12, 3).right(1.5).color("#4f86e0"),
  star: star(5, 0.7, 0.32, 0.4).round(0.06, 2).right(3).color("#e8b93c"),
  notch: plate([[-0.5, -0.5], [0.5, -0.5], [0.5, 0], [0, 0], [0, 0.5], [-0.5, 0.5]], 0.6).round(0.1, 3).left(1.5).front(1.6).color("#5fae6b"),
  rock: rock(0.6, 1).round(0.1, 2).front(1.6).color("#8a8f99"),
  cut: box(1, 1, 1).chamfer(0.15).right(1.5).front(1.6).color("#b06fd0"),
};
