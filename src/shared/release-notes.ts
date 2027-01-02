import type { ReleaseNote } from './types';
import { compareVersions } from './utils/semver';

export type { ReleaseNote };

/**
 * Curated, user-facing release notes bundled with the app. Add a new entry
 * when cutting a release; the "What's new" modal shows every note with
 * version > lastSeenVersion and version <= app.getVersion().
 */
export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: '1.18.0',
    title: 'Review your battles and choose your next tank',
    highlights: [
      'Select a tank card to filter your results. The cards stay in place as you switch tanks. Use J and K to move between reports.',
      'Open What should I play? for suggestions based on your recent earnings, WN8, practice needs, consistency or gun marks.',
      'In Trends, compare two sessions or open Maps and select Positions to see where you fired, lost HP or lost support.',
      'Expand Why this advice? to check the evidence. Save favourite battles, positions and questionable advice in your private battle notebook.',
      'Session and Monitor show a short review of your latest full report and a tip for the next battle.',
    ],
  },
  {
    version: '1.17.2',
    title: 'Safer links and downloads',
    highlights: [
      'Hulldown opens news on official World of Tanks sites and update links on the Hulldown releases page on GitHub.',
      'You can now verify that a download came from the Hulldown build on GitHub. See the release notes for instructions.',
      'If Wargaming returns an unexpected error, Hulldown shows a short message and keeps the original response private.',
    ],
  },
  {
    version: '1.17.1',
    title: 'Fewer replay warnings',
    highlights: [
      'Hulldown skips replays from unsupported modes such as Steel Hunter without showing a file error.',
      'Select X to hide a scan warning. Scan manually to see it again if the problem persists.',
      'You can now find the Hulldown version in the window title.',
    ],
  },
  {
    version: '1.17.0',
    title: 'Your garage, earnings and credit goals',
    highlights: [
      'Compare net credits per hour in Economy. Tanks with fewer than five full reports appear separately by default.',
      'Set a credit goal and pin it to Monitor. Enter your balance manually or use the latest balance from Wargaming.',
      'Optional WG sign-in adds your wallet, garage and personal reserves. Open Discover to see what is available.',
      'Turn on local balance history to compare changes in your credits with battle earnings over the last 30 days.',
      'Polish map names now appear in past battles and new coaching tips when you use Polish.',
    ],
  },
  {
    version: '1.16.0',
    title: 'A new look for your session and battle reports',
    highlights: [
      'Look for the orange tank icon. The redesigned session overview puts WN8, WNX, damage, assistance and win rate together.',
      'Hover over a bar to compare damage or assistance with your previous battles in that tank. Select the bar to open the report.',
      'Open Statistics → Recorded events to filter your shots and incoming hits. Select an event to jump to it when playback is available.',
      'On the timeline, check the last known positions of enemies and see how long ago they were spotted.',
      'Compare equipment, plan crew training and preview field modifications offline for 702 Tier VI–X vehicles.',
    ],
  },
  {
    version: '1.15.0',
    title: 'Choose your equipment and plan crew training',
    highlights: [
      'Open Tanks → Equipment and crew for 30 offline guides. Compare two setups and see their average damage and assistance in EU battles.',
      'Follow the perk order for each crew member. Highlighted rows show what to train in parallel for a second role.',
      'Each battle now has its own page. Switch between Statistics and Coach without losing your selected shot.',
      'Scroll to zoom in up to 8× and drag to move the map. Jump from a shot or incoming hit straight to the timeline.',
      'Left early? Keep the replay and open the final result in the WoT garage. Coach can recover your route and shots when the two match.',
    ],
  },
  {
    version: '1.14.2',
    title: 'Check remaining HP and find your platoon',
    highlights: [
      'Colored rings show how much HP you, your allies and visible enemies had left at each moment. Select a tank for exact numbers.',
      'Look for your platoon mates in amber on the map and in the allied list. Their trails use the same color.',
      'Open Legend to hide HP rings. If the replay cannot confirm a tank’s HP, its ring stays hidden.',
      'Visit Settings → About to see which data comes from Wargaming, XVM and Tomato.gg.',
    ],
  },
  {
    version: '1.14.1',
    title: 'Follow a tank through the battle',
    highlights: [
      'Pick an ally or enemy on the map or in the team lists. Follow its trail and jump between sightings.',
      'The map legend explains the vehicle icons. Small pointers show where guns were pointing when the replay has a recent reading.',
      'Flanks adapt to where the teams started. Use Change split to switch between rows and columns.',
      'Coach explains why the timeline opens at a particular moment. Select Go to start to watch from the beginning.',
      'Open the player menu to compare the battle counts used for WN8 and WNX with your WG account total.',
    ],
  },
  {
    version: '1.14.0',
    title: 'Replay key decisions on the battle map',
    highlights: [
      'Open Battle timeline in a supported Random Battle to replay your route, shots and incoming hits at up to 4× speed.',
      'Select a flank to compare the tanks your replay recorded on each side. Pick a marker to see the tank and its sector.',
      'Watch how nearby support changed as you moved, allies fell back or a teammate was destroyed.',
      'Coach can flag a moment to fall back and point toward an ally. Check the terrain before choosing a route.',
    ],
  },
  {
    version: '1.13.1',
    title: 'More reliable player sync and battle recovery',
    highlights: [
      'A missing tank name no longer stops your stats from loading. You may see the tank ID until the name is available.',
      'Hulldown can recover a missing replay result from a matching garage report without counting missing stats as zero.',
      'Battle reviews hide shortcuts to incoming hits and the first shot when the map already shows them.',
      'If a sync fails, the diagnostic report in Settings helps identify which data was missing.',
    ],
  },
  {
    version: '1.13.0',
    title: 'A local coach for your replays',
    highlights: [
      'Review a battle on this device without an AI key. Supported replays show your route, shots and key moments.',
      'Left early? Coach can use a full report from the replay or the WoT garage. Session totals alone cannot unlock it.',
      'Compare WN8 and WNX, set a five-battle goal and follow your progress in Monitor.',
      'Switch between English and Polish in the player menu. Linux users can now install Hulldown in the desktop menu.',
      'Press Ctrl+Shift+M to mark a problem, then preview and save a diagnostic report in Settings.',
    ],
  },
  {
    version: '1.12.2',
    title: 'Stability & polish',
    highlights: [
      'General stability improvements — the app should run more reliably day to day',
      'Minor bug fixes and small quality-of-life tweaks throughout',
    ],
  },
  {
    version: '1.12.1',
    title: 'Abandoned battle stats',
    highlights: [
      'Battles you leave early now show damage, result, and XP — estimated from the Wargaming API',
      'Recent Battles refreshes automatically when those stats arrive',
    ],
  },
  {
    version: '1.12.0',
    title: 'Battle tracking improvements',
    highlights: [
      'Abandoned battles now show damage, credits, and other stats (filled from the Wargaming API)',
      'Battle lists refresh automatically after scans, with updates in a small notification',
    ],
  },
];

export function getReleaseNotesSince(lastSeenVersion: string, currentVersion: string): ReleaseNote[] {
  const baseline = lastSeenVersion || '0.0.0';
  return RELEASE_NOTES
    .filter(
      note =>
        compareVersions(note.version, baseline) > 0
        && compareVersions(note.version, currentVersion) <= 0,
    )
    .sort((a, b) => compareVersions(a.version, b.version));
}
