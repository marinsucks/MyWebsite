import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const output = new URL('../../frontend/dist/', import.meta.url);
const { default: worker } = await import(new URL('_worker.js', output));
const schema = await readFile(new URL('contact-rate-limit.sql', import.meta.url), 'utf8');
const baseUrl = 'https://dev.marinbecker.me';
const contactSubmission = {
	name: 'Test Contact',
	email: 'test@example.com',
	subject: 'Contact test',
	message: 'Test message',
	turnstileToken: 'issued-test-token',
	submissionId: '868c92da-06c9-4cd7-9885-4db2b614cee6',
};

function contactEnvironment(t) {
	const database = new DatabaseSync(':memory:');
	database.exec(schema);
	t.after(() => database.close());
	return {
		CONTACT_LIMITS: {
			prepare: sql => ({ bind: (...params) => () => ({ results: database.prepare(sql).all(...params) }) }),
			batch: async statements => statements.map(statement => statement()),
		},
		CONTACT_RATE_LIMIT_KEY: 'test-rate-limit-key',
		RESEND_API_KEY: 're_test',
		TURNSTILE_SECRET_KEY: 'test-widget-secret',
	};
}

function postContact(body, env, origin = baseUrl) {
	return worker.fetch(new Request(`${origin}/api/contact`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' },
		body: JSON.stringify(body),
	}), env);
}

test('only API requests invoke the Worker and health identifies the build', async () => {
	const routes = JSON.parse(await readFile(new URL('_routes.json', output), 'utf8'));
	assert.deepEqual(routes.include, ['/api', '/api/*']);
	const health = await worker.fetch(new Request(`${baseUrl}/api/health`));
	assert.equal(health.status, 200);
	assert.equal(health.headers.get('Cache-Control'), 'no-store');
	const body = await health.json();
	assert.equal(body.status, 'ok');
	assert.equal(body.environment, 'dev');
	assert.match(body.revision, /^[0-9a-f]{40}$/);
	assert.equal((await worker.fetch(new Request(`${baseUrl}/api/invalid`))).status, 404);
});

test('production accepts its contact hostnames and requires a challenge from the requesting hostname', async (t) => {
	const hostname = 'mywebsite-prod.pages.dev';
	const origin = `https://${hostname}`;
	const env = { ...contactEnvironment(t), CONTACT_HOSTNAME: hostname, SITE_ENVIRONMENT: 'production' };
	const health = await worker.fetch(new Request(`${origin}/api/health`), env);
	assert.equal((await health.json()).environment, 'production');
	assert.equal((await postContact(contactSubmission, env)).status, 404);

	let challengeHostname = hostname;
	t.mock.method(globalThis, 'fetch', async (target) => new URL(target).hostname === 'challenges.cloudflare.com'
		? Response.json({ success: true, hostname: challengeHostname, action: 'contact' })
		: Response.json({ data: [{ id: 'notice' }, { id: 'confirmation' }] }));
	assert.equal((await postContact(contactSubmission, env, 'https://marinbecker.me')).status, 403);
	assert.equal((await postContact(contactSubmission, env, origin)).status, 202);
	challengeHostname = 'marinbecker.me';
	assert.equal((await postContact(contactSubmission, env, 'https://marinbecker.me')).status, 202);
	assert.equal((await postContact(contactSubmission, contactEnvironment(t), 'https://marinbecker.me')).status, 404);
});

test('contact requires valid Turnstile and submits both real-format emails through Resend', async (t) => {
	const env = contactEnvironment(t);
	const emails = [];
	let challenge = { success: true, hostname: 'marinbecker.me', action: 'contact' };
	t.mock.method(globalThis, 'fetch', async (target, options) => {
		const request = new Request(target, options);
		if (request.url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
			assert.equal(new URLSearchParams(await request.text()).get('response'), contactSubmission.turnstileToken);
			return Response.json(challenge);
		}
		assert.equal(request.url, 'https://api.resend.com/emails/batch');
		assert.equal(request.headers.get('idempotency-key'), `contact/${contactSubmission.submissionId}`);
		emails.push(...await request.json());
		return Response.json({ data: [{ id: 'notice' }, { id: 'confirmation' }] });
	});

	assert.equal((await postContact(contactSubmission, env)).status, 403);
	challenge = { ...challenge, hostname: 'dev.marinbecker.me', action: 'login' };
	assert.equal((await postContact(contactSubmission, env)).status, 403);
	assert.equal(emails.length, 0);
	challenge = { ...challenge, action: 'contact' };
	const result = await postContact(contactSubmission, env);
	assert.equal(result.status, 202);
	assert.deepEqual(await result.json(), { status: 'accepted' });
	assert.deepEqual(emails.map(email => email.to), [['contact@marinbecker.me'], ['test@example.com']]);
	assert.equal((await postContact(contactSubmission, env)).status, 429);
	assert.equal(emails.length, 2);
});

test('contact fails closed without deploy bindings and rejects malformed or oversized submissions', async (t) => {
	const env = contactEnvironment(t);
	const provider = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected provider request'); });
	assert.equal((await postContact(contactSubmission, {})).status, 503);
	assert.equal((await postContact({ ...contactSubmission, email: 'invalid' }, env)).status, 400);
	assert.equal((await postContact({ ...contactSubmission, message: 'a'.repeat(16_384) }, env)).status, 413);
	assert.equal((await postContact({ ...contactSubmission, website: 'bot.example' }, env)).status, 202);
	assert.equal(provider.mock.callCount(), 0);
});
