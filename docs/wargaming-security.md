# Wargaming sign-in security

[Player instructions](player-guide.md#optional-wargaming-connection) · [Polish safety guide](wargaming-bezpieczenstwo.md) · [Tests and release checks](#verification)

**Scope.** This document covers the optional connection for the World of Tanks PC wallet, garage and personal reserves. Signing in is unnecessary for public statistics, replay review or manual credit goals. The integration uses Wargaming (WG) web services and the operating system browser. It never needs a running game, a client modification, access to process memory or interception of game traffic.

**Release status.** Automated tests use synthetic authorizations. Live checks used an authorized account in both temporary and remembered modes on Linux x64. Exact wallet values, restoration after an OS restart, full session lifetime and other platforms still require separate verification.

| Local build | Live check | Result |
|---|---|---|
| 1.16.0 ZIP, before the permission dialog | Sign in and refresh | The player confirmed an updated sync time and numeric garage and reserve counts. |
| 1.16.0 ZIP, with the permission dialog and revocation check | Sign in and select **Disconnect WG** | The player saw the confirmation and the same operation recorded `wg-revocation-confirmed`. No local session file or staging file remained. |
| 1.16.0 ZIP, Linux x64, KDE Wayland | Enable **Remember on this device**, sign in, close the window normally, relaunch the installed app and refresh | Passed. The player confirmed that the wallet returned without another sign-in, the sync time advanced and both inventories showed counts. The same owner-only session file (mode `0600`) survived the restart with unchanged modification time and no staging files. Only file metadata was inspected. |
| 1.16.0 ZIP, Linux x64, KDE Wayland | Disconnect the restored session, close the window normally and relaunch the same profile | Passed. The disconnect recorded `wg-revocation-confirmed`. The session file was gone. No staging files or open session file handles remained before or after restart. Startup found no session to restore. |

Both disconnect checks establish that WG reported the token as invalid or expired. The event deliberately omits the response, the token, the account and which request received the rejection. The WG Account Management session list was not independently inspected.

## What the Wargaming consent screen means

The [WG login method](https://developers.wargaming.net/reference/na/wot/auth/login/) offers no documented per-field consent option. Treat the token as granting the full access shown by WG. The [private profile request](../src/main/services/wg-wallet.ts) selects the account ID, credits, gold, bonds, Free XP, Premium status and expiry, garage and personal reserves. The field filter limits the response to that call. It does not reduce the permissions of a stolen token.

Before opening the browser, [Hulldown explains the difference](../src/renderer/components/WgLink.vue). Cancelling here starts no authorization. The [request tests](../src/__tests__/wg-account.test.ts) check the exact field and extra lists on sign-in and refresh. Review the disclosure before adding any private data.

## Data flow and trust boundaries

1. **Start.** Settings shows the player and region. Remembering the connection is off by default. The [store](../src/renderer/stores/wgAccount.ts) requests `restore` when the selected player is available. Without a saved session, that request does not contact WG or start a browser. Public data requests run independently.
2. **IPC.** The [main process](../src/main/index.ts) owns the application window. [Sender checks](../src/main/ipc/trusted-renderer.ts) require the active web contents, its live top frame and the exact application document, allowing hash navigation. Production uses the packaged entry file. Development uses the configured local Vite entry. Navigation and redirects outside the entry are blocked. The sandbox and context isolation stay on, Node integration stays off and the page CSP blocks frames, objects and form submissions. The [preload](../src/preload/index.ts) exposes a typed operation, never a generic IPC sender.
3. **Request.** The [handler](../src/main/ipc/handlers.ts) validates the [tuple](../src/main/ipc/validators.ts) of owner, command and language. The owner must match the configured region and player before execution and again on return. The renderer cannot supply credentials, endpoints, callback addresses, API fields, expiration or filenames. A stale response is ignored by the store after a player change.
4. **Browser.** The [login service](../src/main/services/wg-login.ts) listens on IPv4 loopback only, using an OS-assigned port and a fresh 32-byte random path. Hulldown posts the return address and requested lifetime to [WG OpenID login](https://developers.wargaming.net/reference/na/wot/auth/login/?language=en) using `nofollow=1`. Before launching the system browser it checks both the sign-in endpoint and the nested OpenID return destination, including the exact application ID and callback. No password, second factor or WG website cookie is requested by Hulldown.
5. **Return.** The listener accepts one matching GET with the exact Host and path, without a body. The pending login expires after three minutes. Cancellation, switching players and closing or reloading the application window interrupt pending work. The first matching return ends grant collection even if invalid. Status, account ID, expiration and token must each occur once. A successful response for another account is rejected before reading the profile. Hulldown requests logout for valid grants that were received but could not be adopted.
6. **Validation.** The [session controller](../src/main/services/wg-account.ts) validates lifetime and owner, then requests [private player data](https://developers.wargaming.net/reference/eu/wot/account/info/). The matching response entry must confirm the same account and include private data with a valid credit balance. The controller rechecks lifetime after network and encryption waits. A new session is stored only after this verification. A successful browser return alone never means the account is linked.
7. **Reads.** [WG transport](../src/main/services/wg-wallet.ts) uses HTTPS POST with redirects rejected, a 15-second timeout per request and a cancellation signal. Only the private profile and logout requests carry a user token. Labels for [vehicles](https://developers.wargaming.net/reference/all/wot/encyclopedia/vehicles/) and [reserves](https://developers.wargaming.net/reference/na/wot/encyclopedia/boosters/?language=en) come from public WG catalogues. Vehicle names can also come from the offline vehicle catalogue or a local report with the same ID. The wallet hides unresolved entries. The public reserve resource field identifies credit bonuses. No linking request uses Hulldown servers, analytics, rating services or a third-party proxy.
8. **Display.** Only a [limited projection](../src/shared/types/wg-account.ts) crosses IPC. A verified WG credit balance replaces the displayed estimate. It is never added to replay earnings. The store refreshes after account restoration, on manual refresh, every five minutes and after changes to battle data. The scan path coalesces events. The last read time does not establish how recently WG processed a purchase or battle.

| Region | Browser sign-in host | API and OpenID completion host |
|---|---|---|
| EU | `eu.wargaming.net` | `api.worldoftanks.eu` |
| NA | `na.wargaming.net` | `api.worldoftanks.com` |
| ASIA | `asia.wargaming.net` | `api.worldoftanks.asia` |

The browser launch path is `/id/openid/`. The nested WG return path is `/id/complete/`. Both must use the matching regional HTTPS origin. A provider URL change should fail closed until checked against the official service. These checks cover what Hulldown opens. The browser controls subsequent navigation on WG's site.

## Sensitive data and retention

| Item | Location and use | Retention and deletion |
|---|---|---|
| WG password, two-factor codes, browser cookies | System browser and WG | Outside Hulldown. Disconnecting from the app does not sign the browser out. |
| Application ID (`WG_API_KEY`) | Provided at build time, used by the main process and present in the official OpenID request | Recoverable from a desktop distribution and possibly visible in browser URLs. Treat it as a distribution identifier, never as proof of the player's identity. Keep build credentials out of Git and support reports. |
| User access token | WG, browser return, temporary loopback handler and Electron main process | Default request is 24 hours, with no credential file. Normal exit attempts revocation of a memory-only grant. Remembering requests seven days. The provider can expire the grant sooner. The validator allows five minutes of clock skew on the upper bound. There is no automatic renewal. |
| Remembered connection | [Session storage](../src/main/services/wg-session.ts) encrypts the owner, token and expiry together into `wg-session.bin` under Electron user data | Explicit opt-in only. A successful disconnect, player switch or detected expiry removes the active file. Expiry while closed is detected on the next restore. Backups and filesystem snapshots may retain older encrypted copies. |
| Wallet, Premium status and expiry, garage IDs and reserve status, counts and expiry | Selected fields in main and renderer memory | Dropped on disconnect, account change, verified invalidation or expiry. A transient failure can retain the latest reading with a warning until expiry or shutdown. |
| Optional credit history | After separate opt-in, SQLite `cache.db` stores credit balances with sync times, account ID and region. This data is local and unencrypted. | The last 30 local calendar days are retained. Cleanup runs on database open and for that player on history reads and new readings. Disconnect pauses collection. Reconnecting resumes it. **Economy**, **Balance**, **Stop and erase history** removes the current player's readings and disables collection, independently of goals and saved credentials. Older backups can retain deleted readings. |
| Credit goals | SQLite `cache.db` stores name, target, selection and any manually entered starting balance | A linked-only goal uses zero for both opening balance and checkpoint time, meaning no manual baseline. A manual balance of zero has a real timestamp. The WG balance is never copied into the goal record automatically. A pre-existing manual balance is preserved. Goals, manually entered values, replay data and any older backups survive disconnect. |
| Diagnostics | Channel name, timing, operation status and categorical disconnect result | The [diagnostic policy](diagnostics.md#storage-and-privacy) covers retention, disabling and export. Never attach a browser return, session file, profile database, network trace or raw IPC data to a ticket. |

### Device protection

Electron [safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) must report asynchronous encryption available. Linux also requires a recognized Secret Service or KWallet backend. Unknown and `basic_text` backends cannot persist a grant. A keyring or write failure during connect leaves a temporary connection. The app creates an exclusive temporary file with mode `0600`, flushes encrypted bytes and renames it. Restore rejects nonregular files, multiple hard links, files outside the size limit and, on POSIX, foreign ownership or group/other access. A locked or unreadable file is never silently overwritten.

Protect the OS account, disk and backups. Platform encryption has platform-specific limits. In particular it cannot guarantee protection from software running under the same user. The app cannot guarantee physical memory erasure, removal from swap, crash dumps, backups or browser records. Anyone able to use an unlocked application may see wallet data.

### Browser return limitation

WG's documented login returns an access token via browser redirection. This is a bearer credential. A party with a copy may obtain private access beyond the fields that Hulldown requests. The field filter limits what the app reads. It does not reduce provider-granted permissions.

The callback uses a one-time path and immediately sends an HTTP 303 to a query-free local page. The response sets `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `nosniff` and a restrictive CSP. The page has no script, external resources or user data. The listener serves only the completion page after consumption and closes after success or a five-second grace period.

**Residual risk.** The browser sees the original URL before it receives the 303. History, extensions, URL inspection tools, local malware and screen recording can expose it. The [browser history warning in RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.3.2) applies to this class of exposure. [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.3) explains native loopback redirects. WG's specific OpenID flow does not provide an authorization-code exchange with PKCE here. A random path binds an attempt to a return. It does not authenticate every local process. Close an abandoned WG tab before retrying, particularly after timeout. Do not finish an old authorization after the listener closes.

## Failure behavior and incident response

- **Disconnect.** The renderer clears the wallet before awaiting IPC. The main process cancels work, clears the active state, attempts file removal and requests [WG logout](https://developers.wargaming.net/reference/all/wot/auth/logout/). An absent file counts as removed. Other removal errors produce a storage warning. An unavailable provider can leave a remotely valid session. Switching players and shutting down use best-effort revocation where applicable.
- **Explicit disconnect verification.** After a successful logout reply the main process makes one HTTPS POST to the same regional `account/info` endpoint with the old token, the same player ID and only `account_id,private.credits`. No retries, catalogue requests, session restoration or balance updates occur. The probe returns only a status. No verification runs on quit or player switch. A locked session removed without a usable token has an unconfirmed remote status.
- **Confirmation criteria.** A WG error envelope with `INVALID_ACCESS_TOKEN` or `ACCESS_TOKEN_EXPIRED` on HTTP success, 400 or 401 confirms that the credential is unusable. If logout itself explicitly rejects the token, there is no further request. An accepted matching private balance, including zero, means access was still possible at the time of the check. A generic 401, missing private data, an unrelated error, malformed JSON or network failure leaves revocation unconfirmed. End the session in WG Account Management if in doubt. The result cannot establish whether a token had already expired before logout.
- **Invalid or expired session.** A generic HTTP 401 clears the local connection even for an unreadable body. The UI reports denied access. Recognized invalid-token responses, missing private data and account mismatches also clear the session. Expiry checks run on use, on timers, after asynchronous waits and after resume or focus. A suspended process cannot execute cleanup until it resumes.
- **Abandoned or rejected sign-in.** A cancelled attempt may still have an open browser tab. Close it. Review WG sessions if authorization was approved but Hulldown could not connect. Never paste the callback into the application or a support chat.
- **Suspected disclosure.** Disconnect, then independently open WG Account Management and revoke the application session under **Sessions**. WG describes application sessions in its [developer guide](https://developers.wargaming.net/documentation/guide/getting-started/). Remove exposed material from shared locations. If credentials were entered on an unexpected site, secure the account through official WG support. Report only version, platform, region, approximate time, visible status and reproducible steps with synthetic data.
- **Maintainers.** Halt affected distribution if secret exposure is suspected. Restrict access to any submitted evidence, remove public copies, identify affected builds and notify users to revoke WG sessions. Reproduce with synthetic values, add a regression test, review the [API terms](https://developers.wargaming.net/documentation/rules/agreement/) and verify containment before resuming distribution. Never request a real token for reproduction.

## Review record

The pre-release review identified seven concerns. The locations below point to the controls in this revision. The severity describes the original concern. The checks found no evidence of an actual disclosure in the tested flows.

| Severity | Location (file:line) | Finding |
|---|---|---|
| High | src/main/ipc/handlers.ts:48 | IPC trusted the caller and navigation allowed unrelated local documents. All channels now require the current application frame and entry URL. |
| Medium | src/main/services/wg-account.ts:126 | A valid grant for another player could be discarded without a logout request. Rejected grants now trigger best-effort revocation. |
| Medium | src/main/services/wg-wallet.ts | A non-JSON HTTP 401 could leave old data visible. A failed parse still triggers local cleanup on HTTP 401. |
| Medium | src/main/services/wg-account.ts:133 | Expiry during I/O could publish a stale result. The controller checks again before publication and schedules expiry. |
| Medium | src/renderer/stores/wgAccount.ts:49 | The wallet could remain visible during failed or delayed logout. The store now hides it immediately. |
| Medium | src/main/services/wg-session.ts:33 | A file access error could look like an absent credential. Only confirmed absence counts as successful removal. |
| Low | src/main/services/credit-goals.ts:23 | The first linked goal previously copied WG credits to SQLite. New linked goals store no automatic balance. Existing manual balances and older backups are unchanged. |

## Verification

Run the following from the repository root with a supported Node version. The security suite needs IPv4 loopback. It mocks the provider, shell and keyring and uses disposable directories. It needs no WG account, real token or running game.

```sh
npm run test:wg-security
npm test
npm run typecheck
npm run lint
npm run check:release-docs
```

[CI](../.github/workflows/ci.yml) enforces 100% statements, branches, functions and lines per file for the seven modules in [vitest.wg.config.ts](../vitest.wg.config.ts). Inspect `coverage/wg-security/coverage-summary.json` for the file list. The threshold excludes shared application code, Vue templates, Electron itself, the browser, OS keyrings and WG. A failed gate needs investigation even when the summary is green for other modules.

| Evidence | What it exercises |
|---|---|
| [Grant, storage and network tests](../src/__tests__/wg-account.test.ts) | Regional endpoints, nested callback, request fields, loopback listener, one-use redirects, invalid parameters, timeout, cancellation, keyring fallback, file modes, failed replacement, expiry, provider errors, logout and late responses |
| [Sender checks](../src/__tests__/trusted-renderer.test.ts) and [startup](../src/__tests__/diagnostic-startup.test.ts) | App document, dev origin, window identity, nested or disposed frames and blocked navigation |
| [IPC and diagnostics](../src/__tests__/wg-bridge.test.ts) | Real registration, owner validation on both sides of async work, synthetic token and wallet markers checked against replies, persisted diagnostics and exported text |
| [Account event categories](../src/__tests__/wg-diagnostics.test.ts) | Login, cancellation, timeout, account mismatch, lack of secure storage, restore, incomplete inventories and failed requests |
| [Renderer state](../src/__tests__/wg-stores.test.ts) | Cancellation, expiry, owner changes, late failure, no double counting, immediate hiding during disconnect and scan coalescing |
| [SQLite goal tests](../src/__tests__/session-review.test.ts) | Empty local checkpoint for WG-only goals, manual recovery and preservation of independent goals |
| [Packaged smoke](../scripts/smoke-desktop.mjs) | Launch, isolated profile, unlinked settings, local tracking, restart and diagnostic redaction |

### Windows verification

**Recorded QA run.** [Windows build and installation checks](https://github.com/xTurl/Hulldown/actions/runs/52950936213) and [Linux packaging and coverage](https://github.com/xTurl/Hulldown/actions/runs/52950936226) passed on commit `34c3643`. Windows Server 2025 ran 87 WG and renderer security tests, the native DPAPI lifecycle, fresh installation, UI control discovery and the 1.12.2 upgrade. The WG provider was simulated. A Windows desktop check with a live account remains separate.

The [Windows workflow](../.github/workflows/build-windows.yml) checks the real Windows key store and a simulated provider. A push to a `qa/desktop-*` branch builds the installer with WG disabled. No player login or production API key is needed. The [release workflow](../.github/workflows/release.yml) waits for both platform workflows, including the Windows test phases and the Linux coverage threshold. A red job blocks publication.

On Windows x64, run the following from the repository root with Node.js 22.22.2 or a supported Node.js 24 and PowerShell 7.2 or later.

```powershell
npm ci
npm test -- wg-account.test.ts wg-bridge.test.ts wg-diagnostics.test.ts wg-stores.test.ts trusted-renderer.test.ts
./scripts/test-windows-wg.ps1
```

The [standalone test](../scripts/test-windows-wg.ps1) launches three independent Electron processes with one disposable profile. Only the test bundle substitutes a fake provider and browser. It exercises the real loopback return, session controller and [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage). On Windows, DPAPI protects the encryption keys. Other programs running as the same Windows user can still pose a risk.

1. Sign in with a synthetic credential, check the session file for cleartext markers and check its ACL for grants to broad groups.
2. Restart, restore the session and verify access. Disconnect, confirm rejection by the simulated provider and check that all session files disappeared.
3. Restart signed out. Exercise corrupt and expired files, temporary mode and diagnostic redaction.

The upgrade job runs the actual Squirrel installer between the first two processes. The previous installer predates account linking. This checks that the current session format survives an installation, without claiming compatibility with a credential created by a previous release. Fresh installation also exercises the live script's **CheckControls** mode against the installed window. This mode never initiates login.

#### Live account check on Windows

Use an authorized test account on a trusted Windows desktop. Close Hulldown first. The installed version must match this checkout and include a configured WG application ID. The offline QA installer cannot sign in. Build locally with `npm run make:windows` and your own local configuration if needed. Keep that build private.

```powershell
# Use the existing per-user installation
./scripts/test-windows-wg-live.ps1 -Region EU

# Or select a versioned executable directly
./scripts/test-windows-wg-live.ps1 -Region EU -Executable .\out\hulldown-win32-x64\hulldown.exe
```

For a clean machine, use `-Installer` and `-InstallerSha256` with the trusted setup file and its independently verified checksum. Setup installs per user and remains installed. The script refuses to replace an existing installation. Select EU, NA or ASIA and enter the numeric WoT account ID when prompted. Never enter a password or token into PowerShell.

The [live script](../scripts/test-windows-wg-live.ps1) creates a disposable profile and empty replay directory. It uses Windows accessibility controls scoped to the test window. It selects the remember option and opens the permission dialog. Review it, continue and sign in only on the WG website. Do not copy the return address. Leave the application alone while the test checks the save, restarts, refreshes the wallet, disconnects, verifies rejection and restarts signed out. The script prints a summary without credentials, balances or player identifiers and removes the temporary profile. It does not sign out your browser.

If interrupted or if the result is inconclusive, check **Sessions** in WG Account Management and revoke the test session. If the script could not close the test window, close it before removing its dedicated `Hulldown-Live-Test-*` directory in `%LOCALAPPDATA%`. Keep the normal Hulldown profile intact. Never run browser automation or the remote-debugging desktop smoke test against an authenticated profile.

### Manual release checklist

Record the build, OS, region, pass/fail and sanitized observations. Use a dedicated test account with permission. Never retain real credentials, callback URLs, browser screenshots of the redirect or private account dumps. Do not enable remote debugging during an authenticated check.

- [ ] Update the README, privacy policy and website in each supported language before releasing account linking. Explain optional sign-in, the broad WG grant, the fields queried, session retention, disconnect and revocation. Check all three against the packaged app.
- [ ] Check the permission explanation in Polish and English. Cancel and verify no browser opens. Repeat and continue to WG.
- [ ] On each supported platform, start with a clean private profile and confirm the remember checkbox is clear. Verify public data and manual goals without linking.
- [ ] Confirm the system browser opens the correct regional WG site. Cancel and close the tab. Check that the app stays unlinked. Repeat with an approved test account and verify the clean return page.
- [ ] Compare the wallet, garage, reserves and goals with the same account after WG updates. Confirm a second refresh does not double-count earnings.
- [ ] Quit normally in temporary mode. Reopen, verify the account is unlinked and check WG sessions independently. Repeat with remembering enabled on Windows and Linux with a secure keyring. Confirm restore and logout. On Linux without a keyring verify memory-only fallback.
- [ ] Test network loss, suspend past expiry, profile switch and logout during refresh. Confirm no prior private values are shown. Check deletion and remote revocation separately.
- [ ] With an authorized test account, confirm a working wallet first. Disconnect once and wait for the outcome. Verify the [categorical diagnostic event](diagnostics.md), absence of the session file and absence of private data in every view. Check the application session independently in WG Account Management. Never recover a token from browser history.
- [ ] Review the privacy notice and support instructions against the actual distribution. Recheck the provider flow, Electron [security guidance](https://www.electronjs.org/docs/latest/tutorial/security) and storage behavior before changes to login, desktop runtime or packaging.
