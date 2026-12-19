import type { FastifyInstance } from "fastify";

import { createPostContact } from "../controllers/contact.controller.js";
import { getHealth } from "../controllers/health.controller.js";
import type { ContactService } from "../services/contact.types.js";
import { contactBodySchema } from "./contact.schema.js";

/**
 * Central route registry.
 *
 * Keep every public API route visible here. Controllers contain request
 * handling, while business logic belongs in services.
 */
export const registerRoutes = (
	app: FastifyInstance,
	contactService: ContactService,
): void => {
	app.get("/health", getHealth);
	app.post(
		"/contact",
		{
			config: {
				rateLimit: {
					max: 3,
					timeWindow: "15 minutes",
				},
			},
			schema: { body: contactBodySchema },
		},
		createPostContact(contactService),
	);
};
