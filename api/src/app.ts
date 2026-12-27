import Fastify, { LogController, type FastifyInstance } from "fastify";
import rateLimit from "@fastify/rate-limit";

import { env } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found-handler.js";
import { logRequestCompletion } from "./middleware/request-logging.js";
import { registerRoutes } from "./routes/index.js";
import { createContactEmailSender } from "./services/contact-email.service.js";
import { createContactService } from "./services/contact.service.js";
import type { ContactService } from "./services/contact.types.js";
import { createTurnstileVerifier } from "./services/turnstile.service.js";

interface AppDependencies {
	contactService?: ContactService;
}

export const buildApp = async (
	{ contactService }: AppDependencies = {},
): Promise<FastifyInstance> => {
	const development = env.nodeEnv === "development";
	const app = Fastify({
		bodyLimit: 16 * 1_024,
		trustProxy: true,
		logger: {
			level: env.nodeEnv === "production" ? "info" : "debug",
			transport: development ? {
				target: "pino-pretty",
				options: {
					translateTime: "SYS:HH:MM:ss",
					colorize: process.stdout.isTTY === true && !process.env.NO_COLOR,
					ignore: "pid,hostname,reqId,err",
					hideObject: true,
					messageFormat: "API {msg}",
				},
			} : undefined,
		},
		logController: development ? new LogController({ disableRequestLogging: true }) : undefined,
	});

	if (development) app.addHook("onResponse", logRequestCompletion);

	await app.register(rateLimit, { global: false });
	registerRoutes(app, contactService ?? createContactService({
		turnstile: createTurnstileVerifier({
			secretKey: env.turnstileSecretKey,
			allowedHostnames: env.turnstileAllowedHostnames,
		}),
		emailSender: createContactEmailSender({
			apiKey: env.resendApiKey,
			fromEmail: env.contactFromEmail,
			toEmail: env.contactToEmail,
		}),
	}));
	app.setNotFoundHandler(notFoundHandler);
	app.setErrorHandler(errorHandler);

	return app;
};
