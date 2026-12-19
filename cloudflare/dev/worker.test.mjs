import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const output = new URL("../../frontend/dist/", import.meta.url);
const { default: worker } = await import(new URL("_worker.js", output));
const baseUrl = "https://dev.marinbecker.me";
const contactSubmission = {
	name: "Test Contact",
	email: "test@example.com",
	subject: "Contact test",
	message: "Test message",
	turnstileToken: "test-token",
	submissionId: "868c92da-06c9-4cd7-9885-4db2b614cee6",
};

function postContact(body) {
	return worker.fetch(new Request(`${baseUrl}/api/contact`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	}));
}

test("only API requests invoke the Worker and health identifies the build", async () => {
	const routes = JSON.parse(await readFile(new URL("_routes.json", output), "utf8"));
	assert.deepEqual(routes.include, ["/api", "/api/*"]);
	const health = await worker.fetch(new Request(`${baseUrl}/api/health`));
	assert.equal(health.status, 200);
	assert.equal(health.headers.get("Cache-Control"), "no-store");
	const body = await health.json();
	assert.equal(body.status, "ok");
	assert.equal(body.environment, "dev");
	assert.match(body.revision, /^[0-9a-f]{40}$/);
	const missing = await worker.fetch(new Request(`${baseUrl}/api/invalid`));
	assert.equal(missing.status, 404);
});

test("contact submissions are simulated and invalid or oversized payloads are rejected", async () => {
	const successful = await postContact(contactSubmission);
	assert.equal(successful.status, 202);
	assert.deepEqual(await successful.json(), { status: "accepted", delivery: "simulated" });
	assert.equal((await postContact({ ...contactSubmission, email: "invalid" })).status, 400);
	assert.equal((await postContact({ ...contactSubmission, message: "a".repeat(16_384) })).status, 400);
});
