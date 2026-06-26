import { workerData } from "node:worker_threads";
import { Client, GatewayIntentBits, Events } from "discord.js";
import {
  joinVoiceChannel,
  VoiceConnectionStatus,
  entersState,
  getVoiceConnection,
} from "@discordjs/voice";

const { token, guildId, channelId, label } = workerData as {
  token: string;
  guildId: string;
  channelId: string;
  label: string;
};

const RECONNECT_DELAY_MS = 5_000;
const MAX_RECONNECT_DELAY_MS = 60_000;

let reconnectDelay = RECONNECT_DELAY_MS;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

function log(level: "INFO" | "WARN" | "ERROR", msg: string, extra?: object) {
  const line = JSON.stringify({ time: Date.now(), level, bot: label, msg, ...extra });
  level === "ERROR" ? console.error(line) : console.log(line);
}

function scheduleReconnect(): void {
  if (reconnectTimer) return;
  log("WARN", "Scheduling VC reconnect", { delay: reconnectDelay });
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectToVoice();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
}

async function connectToVoice(): Promise<void> {
  try {
    const guild = await client.guilds.fetch(guildId);
    const channel = await guild.channels.fetch(channelId);

    if (!channel || !channel.isVoiceBased()) {
      log("ERROR", "Channel not found or is not a voice channel", { channelId });
      scheduleReconnect();
      return;
    }

    log("INFO", "Joining voice channel", { guild: guild.name, channel: channel.name });

    const connection = joinVoiceChannel({
      channelId,
      guildId,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: true,
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      log("WARN", "Voice connection disconnected — attempting to recover");
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
        log("INFO", "Voice connection recovered automatically");
      } catch {
        log("WARN", "Auto-recovery failed — destroying and reconnecting");
        connection.destroy();
        scheduleReconnect();
      }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      log("WARN", "Voice connection destroyed — scheduling reconnect");
      scheduleReconnect();
    });

    connection.on("error", (err) => {
      log("ERROR", "Voice connection error", { err: String(err) });
    });

    await entersState(connection, VoiceConnectionStatus.Ready, 30_000);
    reconnectDelay = RECONNECT_DELAY_MS;
    log("INFO", "Voice connection is ready", { guild: guild.name, channel: channel.name });
  } catch (err) {
    log("ERROR", "Failed to connect to voice channel", { err: String(err) });
    scheduleReconnect();
  }
}

client.once(Events.ClientReady, (c) => {
  log("INFO", "Discord bot logged in", { tag: c.user.tag });
  connectToVoice();
});

client.on(Events.ShardDisconnect, () => log("WARN", "Shard disconnected"));
client.on(Events.ShardReconnecting, () => log("INFO", "Shard reconnecting"));

client.on(Events.ShardResume, () => {
  log("INFO", "Shard resumed");
  const existing = getVoiceConnection(guildId);
  if (!existing || existing.state.status === VoiceConnectionStatus.Destroyed) {
    connectToVoice();
  }
});

client.on("error", (err) => log("ERROR", "Discord client error", { err: String(err) }));

client.login(token).catch((err) => {
  log("ERROR", "Login failed", { err: String(err) });
  process.exit(1);
});
