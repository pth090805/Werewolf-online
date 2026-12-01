import { createServer } from "node:http";
import { createApp } from "./http/app.js";
import { attachRealtime } from "./realtime/socket.js";
import { config } from "./config.js";

const httpServer = createServer(createApp());
const io = attachRealtime(httpServer);

httpServer.listen(config.port, config.host, () => {
  console.log(`Werewolf API listening on http://${config.host}:${config.port}`);
});

function shutdown() {
  io.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
