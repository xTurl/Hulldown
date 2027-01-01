# Signing in to Wargaming safely

**Signing in is optional.** Without linking an account, you can still analyse replays, check public statistics and enter your credit balance manually. The wallet, garage inventory and personal reserves require permission to read private Wargaming (WG) data.

## Before you sign in

1. Open **Settings**, select **Preferences** and check your nickname and region under **Wargaming account**.
2. On a shared computer, leave **Remember on this device** off. Use manual tracking if you do not trust the device or its browser extensions.
3. Select **Connect Wargaming account** and review the permissions. Hulldown opens your default browser only after you select **Continue to Wargaming**. The EU sign-in starts at `https://eu.wargaming.net/id/openid/`. The NA and ASIA hosts are `na.wargaming.net` and `asia.wargaming.net`.
4. Check the address and the requested permissions on Wargaming’s site. Only enter your password and second factor on the official sign-in page. Hulldown has no password or verification code field. Cancel if something looks wrong.
5. After approval, your browser briefly returns to `127.0.0.1` on your computer. The return page needs no input. Close the tab and check the connection status in Hulldown. If you cancelled or three minutes have passed, close the old tab before trying again.

**Never copy or share the return URL.** It may contain a token that grants access to private data. Hulldown immediately redirects the browser to a page without parameters. Browser history, extensions or screen recording software could still capture the original address.

## Why does WG ask for so many permissions?

Wargaming grants broader access than Hulldown uses. You cannot select individual permissions. Hulldown checks your player ID and reads your wallet, Premium status and expiry, garage and personal reserves. It skips contacts, private clan data, mission progress and phone link status.

Limiting what Hulldown requests does not narrow the token’s permissions. If you are uncomfortable with the full set of permissions on the WG page, cancel and use manual balance tracking.

## Reading the Economy screen

The [WG profile](https://developers.wargaming.net/reference/eu/wot/account/info/) reports Premium status and expiry. [WoT Premium and Wargaming Premium](https://worldoftanks.eu/en/news/general-news/premium-account/) are separate products. If WG cannot confirm your status, Hulldown may show the date of a battle where the game applied a credit bonus. It checks only the latest full Random Battle replay from the last 30 days. The bonus remains part of that battle’s history. Check the game for your current expiry date.

The wallet highlights the tank in your garage with the highest average net credits per battle and a credit reserve when available. Recommendations and goal projections require a positive average and at least five full Random Battle reports for that vehicle in the last 30 days. **Garage** shows the average per battle and the 30-day total, sorted by total net credits. Select a result to open the report. Activate reserves in the game. Battle results may already include bonuses, so Hulldown does not add them again.

Vehicle names come from the WG catalogue, the local catalogue or reports matching the tank ID. Lists and counts exclude vehicles and reserves without a recognised name.

## What stays on your computer

| Mode | Session lifetime and storage |
|---|---|
| Default | Hulldown requests a 24-hour session and keeps the token in memory. It tries to revoke the session on normal exit. Sign in again when you reopen the app. |
| Remember on this device | Hulldown requests a seven-day session. If secure system storage is available, it saves the encrypted session in `wg-session.bin`. If saving fails, the connection remains temporary. |

The wallet, vehicle list and reserves stay in memory. The database keeps goals, target amounts, manually entered balances and local battle history. A new goal linked to the WG wallet does not store the balance it fetched. Disconnecting restores any previous manual tracking. Otherwise, enter a balance or reconnect.

**Balance history is off by default.** In **Economy**, open **Balance** to record credit balances and sync times locally. Readings are scoped to your account and region in the unencrypted `cache.db` database. Hulldown removes readings outside the last 30 calendar days when it opens the database, reads history or writes a balance. Disconnecting pauses recording. Reconnecting resumes it if enabled. **Stop and erase history** works even after disconnecting. It deletes the player’s readings and stops recording while preserving goals and battle reports. Older backups may still contain readings.

Hulldown syncs through the official WG API even when the game is closed. It does not read game memory, control the client or intercept its traffic.

## Troubleshooting a connection

Open **Settings**, choose **Diagnostics** and preview the report. **Last WG account issue** shows the most recent warning or error in the retained history. Check its time and operation number. An earlier error may still appear after you sign in successfully. Network events distinguish account mismatches, timeouts, browser launch failures, secure storage errors and unconfirmed sign-outs. The [diagnostic codes](diagnostics.md#developer-checks) also cover token revocation checks.

## Disconnecting and handling a suspected leak

- Select **Disconnect WG** in **Settings**. The app connection and browser session are separate. On a shared computer, sign out of the WG website too.
- After a successful logout, Hulldown checks once through the official API whether the old token can still read your credit balance. The check never saves or displays the amount. If WG immediately reports an invalid or expired token, Hulldown skips the extra check.
- A green confirmation means WG reported an invalid or expired token. If confirmation is missing or private data is still accessible, open Wargaming Account Management and end the app session under **Sessions**. HTTP 401 alone does not confirm revocation.
- If secure storage is unavailable, unlock it or remove the saved session. If removal failed, the file may still exist. Check the sessions on WG’s site too.
- **If you shared the return URL or session file**, disconnect the account. Go directly to Wargaming Account Management, review **Sessions** and end the app session. Do the same if offline logout failed or you are unsure about an interrupted sign-in.
- For a bug report, include the app version, operating system, region, time and visible error message. Never share passwords, verification codes, sign-in links, session files, databases, network captures or screenshots showing the address bar. Review the report before sending it.

[Technical details and test plan](wargaming-security.md) · [Wargaming authentication](https://developers.wargaming.net/reference/na/wot/auth/login/?language=en) · [Private account data](https://developers.wargaming.net/reference/eu/wot/account/info/)
