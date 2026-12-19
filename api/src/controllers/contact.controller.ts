import type { FastifyReply, FastifyRequest } from "fastify";

import type {
	ContactRequestBody,
	ContactService,
} from "../services/contact.types.js";

type ContactRequest = FastifyRequest<{ Body: ContactRequestBody }>;

export const acceptContact = async (
	body: ContactRequestBody,
	contactService: ContactService,
	ip: string,
): Promise<void> => {
	const { website = "", locale = "en", ...submission } = body;

	// Silently accept honeypot submissions so bots cannot tune around it.
	if (website.trim() !== "") return;

	await contactService.submit({ ...submission, locale }, { ip });
};

export const createPostContact =
	(contactService: ContactService) =>
	async (request: ContactRequest, reply: FastifyReply): Promise<void> => {
		await acceptContact(request.body, contactService, request.ip);
		await reply.code(202).send({ status: "accepted" });
	};
