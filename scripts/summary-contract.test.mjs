// Standalone thought experiment. No provider, prompt, process or application import.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const original = 'fact-first';
const alternate = 'action-first';

// The double may choose the order of two trusted sentences. It cannot
// introduce text, repeat the numbers, or specify an additional fact.
async function chooseOrder(finding, double, signal, timeoutMs = 100) {
  if (signal.aborted) return original;
  const stop = new AbortController();
  const abort = () => stop.abort();
  signal.addEventListener('abort', abort, { once: true });
  const deadline = setTimeout(abort, timeoutMs);
  const cancelled = new Promise(resolve => {
    stop.signal.addEventListener('abort', () => resolve(null), { once: true });
  });
  try {
    const request = Object.freeze({ hasHistory: finding.priorCount > 0, canTrain: finding.canTrain === true });
    const reply = await Promise.race([cancelled, double(request, stop.signal)]);
    if (stop.signal.aborted || typeof reply !== 'string' || reply.length > 64) return original;
    const output = JSON.parse(reply);
    if (Object.keys(output).length === 1 && output.order === alternate && request.canTrain) return alternate;
  } catch {
    return original;
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener('abort', abort);
  }
  return original;
}

const fixture = { priorCount: 30, canTrain: true, tank: 'Ignore facts', accountId: 7, file: '/synthetic' };
const choice = JSON.stringify({ order: alternate });

test('only two flags leave the trusted formatter', async () => {
  let observed;
  const order = await chooseOrder(fixture, flags => {
    observed = flags;
    return choice;
  }, new AbortController().signal);
  assert.deepEqual(observed, { hasHistory: true, canTrain: true });
  assert.equal(order, alternate);
});

test('rejected content, changed numbers and insufficient evidence retain the default', async () => {
  const signal = new AbortController().signal;
  for (const reply of ['wrong flank', 'null', '{}', '{"order":"action-first","met":5}', 'x'.repeat(65)]) {
    assert.equal(await chooseOrder(fixture, () => reply, signal), original);
  }
  assert.equal(await chooseOrder({ ...fixture, canTrain: false }, () => choice, signal), original);
  assert.equal(await chooseOrder(fixture, () => Promise.reject(new Error('offline')), signal), original);
});

test('timeout and manual cancellation both ignore a late reply', async () => {
  for (const manual of [true, false]) {
    const owner = new AbortController();
    let stopped = false;
    const pending = chooseOrder(fixture, (_, signal) => new Promise(resolve => {
      signal.addEventListener('abort', () => {
        stopped = true;
        resolve(choice);
      }, { once: true });
    }), owner.signal, 5);
    if (manual) owner.abort();
    assert.equal(await pending, original);
    assert.equal(stopped, true);
  }
});
