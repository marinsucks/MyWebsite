const revision = "__DEV_COMMIT_SHA__";
const maxBodyBytes = 16 * 1024;
const apiHeaders = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

async function readContact(request) {
	const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
	if (contentType !== "application/json" || !request.body) return;

	const reader = request.body.getReader();
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let size = 0;
	let body = "";
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) return JSON.parse(body + decoder.decode());
			size += value.byteLength;
			if (size > maxBodyBytes) return;
			body += decoder.decode(value, { stream: true });
		}
	} catch {
		return;
	} finally {
		await reader.cancel().catch(() => {});
	}
}

function isContactSubmission(body) {
	if (!body || typeof body !== "object" || Array.isArray(body)) return false;

	const { name, email, subject, message, turnstileToken, submissionId } = body;
	return typeof name === "string" && name.trim().length >= 2 && name.length <= 80 &&
		typeof email === "string" && email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email.trim()) &&
		typeof subject === "string" && subject.trim().length >= 3 && subject.length <= 120 &&
		typeof message === "string" && message.trim().length >= 1 && message.length <= 5000 &&
		typeof turnstileToken === "string" && turnstileToken.length > 0 && turnstileToken.length <= 2048 &&
		typeof submissionId === "string" && /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(submissionId);
}

export default {
	async fetch(request, env) {
		const path = new URL(request.url).pathname.replace(/\/$/, "");
		if (path !== "/api" && !path.startsWith("/api/")) return env.ASSETS.fetch(request);

		if (path === "/api/health" && request.method === "GET") {
			return Response.json({ status: "ok", environment: "dev", revision }, { headers: apiHeaders });
		}

		if (path === "/api/contact" && request.method === "POST") {
			const body = await readContact(request);
			if (!isContactSubmission(body)) {
				return Response.json({ error: { code: "BAD_REQUEST" } }, { status: 400, headers: apiHeaders });
			}
			return Response.json({ status: "accepted", delivery: "simulated" }, { status: 202, headers: apiHeaders });
		}

		return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404, headers: apiHeaders });
	},
};
