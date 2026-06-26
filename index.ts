import { Worker } from "node:worker_threads";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getEnv(key: string, required: true): string;
function getEnv(key: string, required?: false): string | undefined;
function getEnv(key: string, required?: boolean): string | undefined {
  const val = process.env[key];
  if (required && !val) {
    console.error(`[FATAL] Missing required env var: ${key}`);
    process.exit(1);
  }
  return val;
}

function spawnBotWorker(
  token: string,
  guildId: string,
  channelId: string,
  label: string,
): void {
  const workerPath = path.join(__dirname, "worker.js");

  const worker = new Worker(workerPath, {
    workerData: { token, guildId, channelId, label },
  });

  worker.on("error", (err) => {
    console.error(JSON.stringify({ level: "ERROR", bot: label, msg: "Worker error — restarting in 5s", err: String(err) }));
    setTimeout(() => spawnBotWorker(token, guildId, channelId, label), 5_000);
  });

  worker.on("exit", (code) => {
    if (code !== 0) {
      console.log(JSON.stringify({ level: "WARN", bot: label, msg: `Worker exited (code ${code}) — restarting in 5s` }));
      setTimeout(() => spawnBotWorker(token, guildId, channelId, label), 5_000);
    }
  });

  console.log(JSON.stringify({ level: "INFO", bot: label, msg: "Worker spawned" }));
}

const guildId   = getEnv("DISCORD_GUILD_ID", true);
const channelId = getEnv("DISCORD_VOICE_CHANNEL_ID", true);

// Tokens are read from DISCORD_BOT_TOKEN, DISCORD_BOT_TOKEN_2, ..., DISCORD_BOT_TOKEN_N
// Add or remove tokens freely — missing ones are skipped automatically.
const tokenKeys = [
  "DISCORD_BOT_TOKEN",
  ...Array.from({ length: 36 }, (_, i) => `DISCORD_BOT_TOKEN_${i + 2}`),
];

let spawned = 0;
for (const [i, key] of tokenKeys.entries()) {
  const token = getEnv(key);
  if (!token) continue;
  spawnBotWorker(token, guildId, channelId, `bot-${i + 1}`);
  spawned++;
}

if (spawned === 0) {
  console.error("[FATAL] No bot tokens found. Set at least DISCORD_BOT_TOKEN.");
  process.exit(1);
}

console.log(JSON.stringify({ level: "INFO", msg: `Started ${spawned} bot workers` }));
