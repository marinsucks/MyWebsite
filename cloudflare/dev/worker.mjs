import { acceptContact } from '../../api/src/controllers/contact.controller.ts';
import { createContactEmailSender } from '../../api/src/services/contact-email.service.ts';
import { ContactServiceUnavailableError, InvalidChallengeError, InvalidContactPayloadError } from '../../api/src/services/contact.errors.ts';
import { createContactService } from '../../api/src/services/contact.service.ts';
import { createTurnstileVerifier } from '../../api/src/services/turnstile.service.ts';
import validateContactBody from 'contact-body-validator';

const defaultHostname = 'dev.marinbecker.me';
const productionHostnames = ['marinbecker.me', 'www.marinbecker.me', 'v2.marinbecker.me'];
const contactEmail = 'contact@marinbecker.me';
const maxBodyBytes = 16 * 1024;
const contactWindowSeconds = 15 * 60;
const contactWindowLimit = 3;
const apiHeaders = {
	'Cache-Control': 'no-store',
	'X-Content-Type-Options': 'nosniff',
	'X-Robots-Tag': 'noindex, nofollow',
};
const badRequest = { code: 'BAD_REQUEST', message: 'The request is invalid.' };

function json(body, status = 200) {
	return Response.json(body, { status, headers: apiHeaders });
}

async function checkRateLimit(database, secret, ip) {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(ip));
	const visitor = btoa(String.fromCharCode(...new Uint8Array(signature)));
	const now = Math.floor(Date.now() / 1000);
	const results = await database.batch([
		database.prepare(`
			INSERT INTO contact_rate_limits (visitor, expires_at, attempts)
			VALUES (?1, ?2, 1)
			ON CONFLICT(visitor) DO UPDATE SET
				expires_at = CASE WHEN expires_at <= ?3 THEN excluded.expires_at ELSE expires_at END,
				attempts = CASE WHEN expires_at <= ?3 THEN 1 ELSE attempts + 1 END
			WHERE expires_at <= ?3 OR attempts < ?4
			RETURNING attempts
		`).bind(visitor, now + contactWindowSeconds, now, contactWindowLimit),
		database.prepare(`
			DELETE FROM contact_rate_limits WHERE visitor IN (
				SELECT visitor FROM contact_rate_limits WHERE expires_at <= ? LIMIT 10
			)
		`).bind(now),
	]);
	return results[0].results.length === 1;
}

async function readContact(request) {
	const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	if (type !== 'application/json') throw new RequestError(415, badRequest);
	if (!request.body) throw new RequestError(400, badRequest);

	const reader = request.body.getReader();
	const decoder = new TextDecoder('utf-8', { fatal: true });
	let size = 0;
	let text = '';
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) return JSON.parse(text + decoder.decode());
			size += value.byteLength;
			if (size > maxBodyBytes) throw new RequestError(413, badRequest);
			text += decoder.decode(value, { stream: true });
		}
	} catch (error) {
		if (error instanceof RequestError) throw error;
		throw new RequestError(400, badRequest);
	} finally {
		await reader.cancel().catch(() => {});
	}
}

class RequestError extends Error {
	constructor(status, response) {
		super(response.message);
		this.status = status;
		this.response = response;
	}
}

async function postContact(request, env, hostname) {
	const ip = request.headers.get('CF-Connecting-IP');
	if (!ip || !env.CONTACT_LIMITS || !env.CONTACT_RATE_LIMIT_KEY || !env.RESEND_API_KEY ||
		!env.TURNSTILE_SECRET_KEY || /^[123]x0{8}/.test(env.TURNSTILE_SECRET_KEY)) {
		throw new ContactServiceUnavailableError('Contact bindings are incomplete.');
	}

	let rateAllowed;
	try {
		rateAllowed = await checkRateLimit(env.CONTACT_LIMITS, env.CONTACT_RATE_LIMIT_KEY, ip);
	} catch (error) {
		throw new ContactServiceUnavailableError('Contact rate limiter is unavailable.', { cause: error });
	}
	if (!rateAllowed) throw new RequestError(429, { code: 'RATE_LIMITED', message: 'The request is invalid.' });

	const body = await readContact(request);
	if (!validateContactBody(body)) throw new RequestError(400, badRequest);

	const service = createContactService({
		turnstile: createTurnstileVerifier({ secretKey: env.TURNSTILE_SECRET_KEY, allowedHostnames: [hostname] }),
		emailSender: createContactEmailSender({ apiKey: env.RESEND_API_KEY, fromEmail: contactEmail, toEmail: contactEmail }),
	});
	await acceptContact(body, service, ip);
	return json({ status: 'accepted' }, 202);
}

export default {
	async fetch(request, env = {}) {
		const url = new URL(request.url);
		const path = url.pathname.replace(/\/$/, '');
		const hostname = env.CONTACT_HOSTNAME ?? defaultHostname;
		if (path !== '/api' && !path.startsWith('/api/')) return env.ASSETS.fetch(request);

		if (path === '/api/health') {
			if (request.method === 'HEAD') return new Response(null, { headers: { ...apiHeaders, 'Content-Type': 'application/json' } });
			if (request.method === 'GET') return json({ status: 'ok', environment: env.SITE_ENVIRONMENT ?? 'dev', revision: __PAGES_COMMIT_SHA__ });
		}

		const acceptsContact = url.hostname === hostname ||
			(env.SITE_ENVIRONMENT === 'production' && productionHostnames.includes(url.hostname));
		if (path === '/api/contact' && request.method === 'POST' && acceptsContact) {
			try {
				return await postContact(request, env, url.hostname);
			} catch (error) {
				if (error instanceof RequestError) return json({ error: error.response }, error.status);
				if (error instanceof InvalidContactPayloadError) return json({ error: badRequest }, 400);
				if (error instanceof InvalidChallengeError) {
					return json({ error: { code: 'CHALLENGE_FAILED', message: 'The anti-bot challenge is invalid or expired.' } }, 403);
				}
				if (error instanceof ContactServiceUnavailableError) {
					console.error({ event: 'contact_unavailable', reason: error.message });
					return json({ error: { code: 'CONTACT_UNAVAILABLE', message: 'The contact service is temporarily unavailable.' } }, 503);
				}
				console.error({ event: 'contact_internal_error' });
				return json({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred.' } }, 500);
			}
		}

		return json({ error: { code: 'NOT_FOUND', message: `Route ${request.method} ${url.pathname} was not found.` } }, 404);
	},
};
