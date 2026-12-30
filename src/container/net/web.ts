import { SocketRouter } from "../modules/SocketServer/NetServer.js";
import Channel from "../modules/SocketServer/lib/Channel.js";

/**
 * Who may join a channel? Everyone who is signed in, in this example. In a real app, look here if `client.user` belongs
 * to the channel, for example if it is a member of the chat room with this name.
 */
const mayJoin = (client, _name: string): boolean => Boolean(client.user);

const joined = (client, name: string): boolean => {
  const ch = Channel.get(name);
  return Boolean(ch && ch.clients.some((c) => c.id === client.id));
};

/** Only people who are signed in get here: see `auth` in container/services/SocketServiceProvider.ts. */
export default (server: SocketRouter) => {
  // ── Lifecycle ─────────────────────────────────────────────────────────
  server.on("connect", (_, client) => {
    Logger.log(`WS connected   id=${client.id} user=${client.user?.id ?? "anon"}`);
    client.sendEvent("connected", { id: client.id });
  });

  server.on("disconnect", (_, client) => {
    Logger.log(`WS disconnected id=${client.id}`);
  });

  // ── Broadcast to all connected clients ────────────────────────────────
  server.on("broadcast", (payload, client) => {
    server.clients.forEach((c) => c.sendEvent("broadcast", payload));
  });

  // ── Channel: join ─────────────────────────────────────────────────────
  server.on("channel:join", (payload, client) => {
    if (!client) return;
    const name = payload?.name;
    if (!name) return client.sendEvent("error", { message: "channel name required" });
    if (!mayJoin(client, name)) return client.sendEvent("error", { message: `you can't join channel "${name}"` });
    const ch = Channel._create(name, { path: server.path });
    ch.subscribe(client);
    client.sendEvent("channel:joined", { name });
  });

  // ── Channel: leave ────────────────────────────────────────────────────
  server.on("channel:leave", (payload, client) => {
    if (!client) return;
    const name = payload?.name;
    if (!name) return client.sendEvent("error", { message: "channel name required" });
    const ch = Channel.get(name);
    if (ch) ch.unsubscribe(client);
    client.sendEvent("channel:left", { name });
  });

  // ── Channel: send to a specific channel ───────────────────────────────
  server.on("channel:send", (payload, client) => {
    if (!client) return;
    const name = payload?.name;
    const data = payload?.data;
    if (!name) return client.sendEvent("error", { message: "channel name required" });
    // the same answer for a channel that does not exist, so that nobody can find out which ones do
    if (!joined(client, name)) return client.sendEvent("error", { message: `join channel "${name}" first` });
    Channel.get(name).send(data, { path: server.path });
  });

  // ── Ping / pong (manual, separate from WS protocol heartbeat) ─────────
  server.on("ping", (_, client) => {
    if (!client) return;
    client.sendEvent("pong", { ts: Date.now() });
  });
};
