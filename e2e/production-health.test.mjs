import assert from 'node:assert/strict';
import test from 'node:test';
import { checkProductionSite, checkRecentDeliveries } from './production-health.mjs';

const site = 'https://portfolio.example';
const revision = 'a'.repeat(40);

test('production smoke check verifies all pages, the deployed Worker and Turnstile rejection', async () => {
  const paths = [];
  await checkProductionSite(site, async (url, options) => {
    paths.push(url.pathname);
    if (url.pathname === '/api/health') {
      return Response.json({ status: 'ok', environment: 'production', revision });
    }
    if (url.pathname === '/api/contact') {
      assert.equal(options.method, 'POST');
      assert.equal(JSON.parse(options.body).turnstileToken, 'monitor-intentionally-invalid-token');
      return Response.json({ error: { code: 'CHALLENGE_FAILED' } }, { status: 403 });
    }
    return new Response('<html></html>');
  });
  assert.deepEqual(paths, ['/', '/work', '/about', '/contact', '/api/health', '/api/contact']);
});

test('a contact outage and a misdirected production deployment both fail the smoke check', async () => {
  const request = environment => async url => {
    if (url.pathname === '/api/health') return Response.json({ status: 'ok', environment, revision });
    if (url.pathname === '/api/contact') {
      return Response.json({ error: { code: 'CONTACT_UNAVAILABLE' } }, { status: 503 });
    }
    return new Response('<html></html>');
  };
  await assert.rejects(checkProductionSite(site, request('dev')), /healthy production revision/);
  await assert.rejects(checkProductionSite(site, request('production')), /HTTP 503/);
});

const now = Date.parse('2026-12-23T12:00:00Z');
const delivered = {
  id: 'test',
  from: 'Portfolio <contact@marinbecker.me>',
  created_at: '2026-12-23 11:00:00.000000+00',
  last_event: 'delivered',
};

test('delivery checks ignore other senders and allow time for recent messages to arrive', async () => {
  const request = async () => Response.json({
    has_more: false,
    data: [
      delivered,
      { ...delivered, created_at: '2026-12-23T11:55:00Z', last_event: 'sent' },
      { ...delivered, from: 'someone@example.com', last_event: 'failed' },
      { ...delivered, created_at: '2026-12-22T11:55:00Z', last_event: 'bounced' },
    ],
  });
  assert.equal(await checkRecentDeliveries('test', { now, request }), 2);
});

test('delivery checks read later pages and report only counts of failed or overdue emails', async () => {
  const request = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer test');
    return Response.json(url.searchParams.get('after') === delivered.id
      ? { has_more: false, data: [{ ...delivered, last_event: 'bounced' }, { ...delivered, last_event: 'sent' }] }
      : { has_more: true, data: [delivered] });
  };
  await assert.rejects(checkRecentDeliveries('test', { now, request }), /2 failed or overdue deliveries among 3/);
});

test('delivery checks fail on an unreadable or incomplete list without exposing the response', async () => {
  const denied = async () => new Response('private provider response', { status: 401 });
  const noCursor = async () => Response.json({ has_more: true, data: [] });
  await assert.rejects(checkRecentDeliveries('test', { now, request: denied }), {
    message: 'Resend list emails returned HTTP 401.',
  });
  await assert.rejects(checkRecentDeliveries('test', { now, request: noCursor }), /pagination cursor/);
});
