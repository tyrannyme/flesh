// Waits until a quarter of the computer's memory is free, then goes on. Heavy work takes turns, half a minute apart, so that two that
// waited for the same room don't both take it. With room for two, a few seconds are enough. `node tools/room.ts COMMAND…` waits, then runs the command.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TURN = path.join(os.tmpdir(), "flesh-room");
const nap = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What can be used without pushing anything else out. On Linux that is more than what is free. */
function available(): number {
  if (process.platform !== "linux") return os.freemem();
  return +/MemAvailable:\s+(\d+)/.exec(fs.readFileSync("/proc/meminfo", "utf8"))![1]! * 1024;
}

/** Takes the next turn, unless somebody took one just now. */
function turn(apart: number): boolean {
  try {
    if (Date.now() - fs.statSync(TURN).mtimeMs < apart) return false;
    fs.rmdirSync(TURN);
  } catch {}
  try {
    fs.mkdirSync(TURN);
    return true;
  } catch {
    return false;
  }
}

export async function room(): Promise<void> {
  const need = os.totalmem() / 4;
  const gb = (x: number) => (x / 2 ** 30).toFixed(1);
  // Memory comes and goes from one second to the next, so the least of some readings counts.
  const steady = async () => {
    let least = available();
    for (let k = 0; k < 5 && least >= need; k++) await nap(700), (least = Math.min(least, available()));
    return least;
  };
  for (let said = false; ; said = true) {
    const has = await steady();
    if (has >= need && turn(has >= need * 2 ? 3_000 : 30_000)) return;
    if (!said) console.error(has < need ? `Waiting for memory: ${gb(has)} GB of the ${gb(need)} needed.` : "Waiting for its turn.");
    await nap(has < need ? 10_000 + Math.random() * 5_000 : 2_000 + Math.random() * 2_000);
  }
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  if (!command) throw new Error("node tools/room.ts COMMAND…");
  await room();
  process.exitCode = spawnSync(command, args, { stdio: "inherit" }).status ?? 1;
}
