import { describe, it, expect } from 'vitest';
import { compareVersions } from '../shared/utils/semver';
import { getReleaseNotesSince } from '../shared/release-notes';
import { language, tr } from '../renderer/i18n';

describe('compareVersions', () => {
  it('returns 0 for equal versions', () => {
    expect(compareVersions('1.12.0', '1.12.0')).toBe(0);
  });

  it('returns 1 when first version is greater', () => {
    expect(compareVersions('1.12.0', '1.11.1')).toBe(1);
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1);
  });

  it('returns -1 when first version is smaller', () => {
    expect(compareVersions('1.10.0', '1.11.0')).toBe(-1);
  });

  it('handles different segment counts', () => {
    expect(compareVersions('1.12', '1.12.0')).toBe(0);
    expect(compareVersions('1.12.1', '1.12')).toBe(1);
  });
});

describe('getReleaseNotesSince', () => {
  it.each([
    ['1.12.2', '1.13.0'], ['1.13.0', '1.13.1'], ['1.13.1', '1.14.0'], ['1.14.0', '1.14.1'],
    ['1.14.1', '1.14.2'], ['1.14.2', '1.15.0'], ['1.15.0', '1.16.0'], ['1.16.0', '1.17.0'],
    ['1.17.0', '1.17.1'], ['1.17.1', '1.17.2'], ['1.17.2', '1.18.0'],
  ])('shows one translated entry when upgrading from %s to %s', (from, to) => {
    const notes = getReleaseNotesSince(from, to);
    expect(notes.map(note => note.version)).toEqual([to]);
    const previous = language.value;
    try {
      language.value = 'pl';
      for (const text of [notes[0].title, ...notes[0].highlights]) expect(tr(text)).not.toBe(text);
    } finally {
      language.value = previous;
    }
  });

  it('returns notes newer than lastSeen and not above current', () => {
    const notes = getReleaseNotesSince('1.11.0', '1.12.0');
    expect(notes.some(n => n.version === '1.12.0')).toBe(true);
    expect(notes.every(n => compareVersions(n.version, '1.12.0') <= 0)).toBe(true);
  });

  it('returns nothing when already on current version', () => {
    expect(getReleaseNotesSince('1.12.0', '1.12.0')).toEqual([]);
  });

  it('treats empty lastSeen as a fresh baseline', () => {
    const notes = getReleaseNotesSince('', '1.12.0');
    expect(notes.length).toBeGreaterThan(0);
  });
});
