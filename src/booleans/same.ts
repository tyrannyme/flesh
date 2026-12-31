// Gives the engine's WebAssembly the booleans that the native build printed, and compares the answers bit by bit:
// `same COUNT FIRST_SEED | node src/booleans/same.ts`
import { createInterface } from "node:readline";
import { call, op } from "../ts/kernel.ts";

const mask = (1n << 64n) - 1n;
let cases = 0;
let bad = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const [seed, ints, reals, want] = line.split(";") as [string, string, string, string];
  const f = new Float64Array(BigUint64Array.from(reals.split(" ").filter(Boolean), BigInt).buffer);
  const reply = call(op.boolean, f, ints.split(" ").filter(Boolean).map(Number));
  let h = 0xcbf29ce484222325n;
  for (const x of reply.i) h = ((h ^ (BigInt(x) & mask)) * 0x100000001b3n) & mask;
  for (const x of new BigUint64Array(reply.f.buffer, reply.f.byteOffset, reply.f.length)) h = ((h ^ x) * 0x100000001b3n) & mask;
  cases++;
  if (h.toString() !== want) {
    bad++;
    if (bad <= 20) console.log(`seed ${seed} differs`);
  }
}
console.log(`${cases} cases, ${bad} differ`);
process.exitCode = bad || !cases ? 1 : 0;
