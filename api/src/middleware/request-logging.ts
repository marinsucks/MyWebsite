import type { FastifyReply, FastifyRequest } from "fastify";

const loggedFailures = new WeakSet<FastifyReply>();

export const requestLabel = (request: FastifyRequest): string =>
	`${request.method} ${request.routeOptions.url ?? "(unmatched route)"}`;

export const markRequestFailureLogged = (reply: FastifyReply): void => {
	loggedFailures.add(reply);
};

export const logRequestCompletion = (request: FastifyRequest, reply: FastifyReply, done: () => void): void => {
	if (!loggedFailures.has(reply)) {
		const { statusCode, elapsedTime } = reply;
		const level = statusCode >= 500 ? "error" : statusCode >= 400 ? "warn" : "info";
		request.log[level](`${requestLabel(request)} → ${statusCode} (${elapsedTime.toFixed(1)} ms)`);
	}
	done();
};
