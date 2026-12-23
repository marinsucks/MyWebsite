import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const requestOptions = () => ({ redirect: 'error', signal: AbortSignal.timeout(10_000) });

export async function checkProductionSite(deploymentUrl, request = fetch) {
  const site = URL.parse(deploymentUrl);
  if (!site || site.protocol !== 'https:' || site.username || site.password) {
    throw new Error('Set DEPLOYMENT_URL to the production HTTPS site URL.');
  }

  await Promise.all(['/', '/work', '/about', '/contact'].map(async path => {
    const response = await request(new URL(path, site), requestOptions());
    await response.body?.cancel();
    if (response.status !== 200) throw new Error(`${path} returned HTTP ${response.status}.`);
  }));

  const health = await request(new URL('/api/health', site), requestOptions());
  if (health.status !== 200) throw new Error(`/api/health returned HTTP ${health.status}.`);
  const deployment = await health.json();
  if (deployment?.status !== 'ok' || deployment.environment !== 'production' ||
      typeof deployment.revision !== 'string' || !/^[a-f0-9]{40}$/.test(deployment.revision)) {
    throw new Error('/api/health did not report a healthy production revision.');
  }

  // The production Worker must reject this invalid token before sending mail.
  const contact = await request(new URL('/api/contact', site), {
    ...requestOptions(),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Portfolio monitor',
      email: 'delivered+portfolio-monitor@resend.dev',
      subject: 'Contact health check',
      message: 'Automated check of Turnstile rejection.',
      turnstileToken: 'monitor-intentionally-invalid-token',
      submissionId: randomUUID(),
    }),
  });
  if (contact.status !== 403 || (await contact.json())?.error?.code !== 'CHALLENGE_FAILED') {
    throw new Error(`Contact did not reject the invalid Turnstile token as expected (HTTP ${contact.status}).`);
  }
}

const deliveryFailures = new Set(['bounced', 'failed', 'suppressed', 'complained', 'delivery_delayed']);
const deliveredEvents = new Set(['delivered', 'opened', 'clicked']);
const contactSender = 'contact@marinbecker.me';

export async function checkRecentDeliveries(apiKey, { request = fetch, now = Date.now() } = {}) {
  const cutoff = now - 24 * 60 * 60_000;
  const pendingCutoff = now - 30 * 60_000;
  const emailsUrl = new URL('https://api.resend.com/emails?limit=100');
  let checked = 0;
  let failed = 0;
  for (let page = 0; page < 10; page++) {
    const response = await request(emailsUrl, {
      ...requestOptions(),
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) throw new Error(`Resend list emails returned HTTP ${response.status}.`);
    const result = await response.json().catch(() => null);
    if (!Array.isArray(result?.data) || typeof result.has_more !== 'boolean') {
      throw new Error('Resend returned an invalid email list.');
    }

    let oldest = Infinity;
    for (const email of result.data) {
      const timestamp = email?.created_at;
      const created = typeof timestamp === 'string'
        ? Date.parse(timestamp.replace(' ', 'T').replace(/\+00$/, 'Z'))
        : NaN;
      if (!Number.isFinite(created)) throw new Error('Resend returned an invalid creation timestamp.');
      oldest = Math.min(oldest, created);
      const sender = email.from?.trim().toLowerCase();
      if (created < cutoff || (sender !== contactSender && !sender?.endsWith(`<${contactSender}>`))) continue;

      checked++;
      if (deliveryFailures.has(email.last_event) ||
          (created < pendingCutoff && !deliveredEvents.has(email.last_event))) failed++;
    }
    if (!result.has_more || oldest < cutoff) {
      if (failed) throw new Error(`Resend reported ${failed} failed or overdue deliveries among ${checked} recent contact emails.`);
      return checked;
    }

    const cursor = result.data.at(-1)?.id;
    if (!cursor || cursor === emailsUrl.searchParams.get('after')) {
      throw new Error('Resend did not provide a new pagination cursor.');
    }
    emailsUrl.searchParams.set('after', cursor);
    await delay(600);
  }
  throw new Error('Resend monitoring reached its limit before checking all recent emails.');
}

if (import.meta.main) {
  await checkProductionSite(process.env.DEPLOYMENT_URL);
  console.log('Production pages, Worker health and Turnstile rejection passed.');
  if (process.env.RESEND_MONITOR_API_KEY) {
    const checked = await checkRecentDeliveries(process.env.RESEND_MONITOR_API_KEY);
    console.log(`Checked delivery status for ${checked} contact emails from the last 24 hours.`);
  } else {
    console.log('::notice::Delivery status skipped because RESEND_MONITOR_API_KEY is unset.');
  }
}
