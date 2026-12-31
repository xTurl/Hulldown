import { expect, it } from 'vitest';
import { sameDocument, trustedRenderer } from '../main/ipc/trusted-renderer';

const entry = 'file:///path%20with%20spaces/app.asar/index.html';
const frame = { url: entry + '#/economy?tab=goals' };
const web = { mainFrame: frame, isDestroyed: () => false };
function check(senderFrame: unknown, sender: unknown = web, app: unknown = web) {
  return trustedRenderer({ sender, senderFrame } as Electron.IpcMainInvokeEvent, app as Electron.WebContents, entry);
}

it.each([entry, 'http://localhost:5173/'])('allows only the app document and hash routes at %s', base => {
  expect(sameDocument(base, base)).toBe(true);
  expect(sameDocument(base + '#/settings?section=wg', base)).toBe(true);
  for (const other of [base + '/x', base + 'extra', base + '?a=1', 'file:///elsewhere/index.html',
    'about:blank', 'https://localhost:5173/', 'http://localhost:5174/']) expect(sameDocument(other, base)).toBe(false);
});

it('requires the current webContents and its live main frame', () => {
  expect(check(frame)).toBe(true);
  expect(check({ ...frame })).toBe(false);
  expect(check(null)).toBe(false);
  expect(check(frame, { ...web })).toBe(false);
  expect(check(frame, web, null)).toBe(false);
  const closed = { ...web, isDestroyed: () => true };
  expect(check(frame, closed, closed)).toBe(false);
  const different = { ...web, mainFrame: { url: 'file:///other' } };
  expect(check(different.mainFrame, different, different)).toBe(false);
  const disposed = { ...web, get mainFrame() { throw new Error('disposed'); } };
  expect(check(frame, disposed, disposed)).toBe(false);
});
