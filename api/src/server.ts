import { buildApp } from "./app.js";
import { env } from "./config/env.js";

const app = await buildApp();

const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
	app.log.info({ signal }, "Shutting down API");
	await app.close();
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

try {
	await app.listen({ host: env.host, port: env.port });
} catch (error) {
	const reason = error instanceof Error ? error.message.replace(/\s+/g, " ") : "unknown error";
	app.log.fatal({ err: error }, `Startup failed: ${reason}`);
	process.exitCode = 1;
}
