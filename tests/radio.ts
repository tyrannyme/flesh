import { png } from "../src/ts/png.ts";

// A radio with two feet. The side is drawn at half scale, higher on the page.
export function radio(clear = false) {
  const width = 77, height = 30;
  const rgb = new Uint8Array(width * height * 4);
  const rect = (x: number, y: number, w: number, h: number, color: number) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++)
      rgb.set([color >> 16, color >> 8, color, 255], (j * width + i) * 4);
  };
  if (!clear) {
    rect(0, 0, width, height, 0xfdfcfb);
    rect(0, 28, width, 2, 0xffffff);
  }
  for (const x of [3, 50]) {
    rect(x, 3, 24, 20, 0xdc553d);
    rect(x, 23, 4, 4, 0x27202d);
    rect(x + 20, 23, 4, 4, 0x27202d);
  }
  rect(5, 6, 20, 6, 0xffdd96);
  rect(20, 7, 1, 4, 0x27202d);
  for (let x = 6; x < 18; x += 2) rect(x, 15, 1, 5, 0x492438);
  rect(20, 15, 4, 4, 0xffdd96);
  rect(35, 6, 6, 10, 0x1f8a91);
  rect(35, 6, 2, 10, 0xdc553d);
  rect(35, 16, 6, 2, 0x27202d);
  rect(50, 3, 24, 20, 0x493253);
  rect(52, 6, 6, 3, 0xffdd96);
  return png({ width, height, rgb }).slice();
}
