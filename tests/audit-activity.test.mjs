import assert from 'node:assert/strict';
import test from 'node:test';
import { sendAuditActivity } from '../.test-dist/src/lib/auditActivity.js';

const submittedAt = '2026-12-23T22:00:00.000Z';
const formId = 'abcdef12';

test('only domain and timestamp are sent to a fixed Formspree endpoint', async () => {
  let calls = 0;
  const status = await sendAuditActivity(new URL('https://www.example.com/private/anything?session=secret#fragment'), submittedAt, formId, async (url,options) => {
    calls++;
    assert.equal(url,'https://formspree.io/f/abcdef12');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body), { domain: 'www.example.com', submitted_at: submittedAt });
    return new Response('ok', {status:200});
  });
  assert.equal(status,'sent');
  assert.equal(calls,1);
});

test('misconfiguration and IP literals skip notification without traffic', async () => {
  let calls=0;
  const send=async()=>{ calls++; return new Response('ok',{status:200}); };
  assert.equal(await sendAuditActivity(new URL('https://example.com/'),submittedAt,'https://other.invalid/form',send),'skipped');
  assert.equal(await sendAuditActivity(new URL('https://192.0.2.1/'),submittedAt,formId,send),'skipped');
  assert.equal(await sendAuditActivity(new URL('https://[2001:db8::1]/'),submittedAt,formId,send),'skipped');
  assert.equal(calls,0);
});

test('quota and network failures are nonthrowing and not retried', async () => {
  let calls=0;
  const url=new URL('https://example.com');
  assert.equal(await sendAuditActivity(url,submittedAt,formId,async()=>{calls++;return new Response('quota',{status:429});}),'failed');
  assert.equal(await sendAuditActivity(url,submittedAt,formId,async()=>{calls++;throw new Error('unavailable');}),'failed');
  assert.equal(calls,2);
});
