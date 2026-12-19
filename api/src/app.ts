import Fastify, { type FastifyInstance } from "fastify";
import rateLimit from "@fastify/rate-limit";

import { env } from "./config/env.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found-handler.js";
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
	const app = Fastify({
		bodyLimit: 16 * 1_024,
		trustProxy: true,
		logger: {
			level: env.nodeEnv === "production" ? "info" : "debug",
		},
	});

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
