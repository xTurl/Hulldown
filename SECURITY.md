# Hulldown security

## Report a security problem privately

Send a direct message to Krzysztof (xTurl) on the [Hulldown Discord](https://discord.gg/jFCBdcpzgD). This applies to the desktop app, website and downloads. If GitHub shows a **Report a vulnerability** button in the repository's Security tab, you can also use that private channel.

Include the affected version, operating system, what you observed and steps using fictional data. Keep sensitive details out of public issues and chat channels. Never send a password, API key, browser return URL, token, session file, profile database, settings backup or unedited network trace. If you suspect that someone else has access to your Wargaming (WG) session, disconnect it in Hulldown and revoke the session in Wargaming Account Management.

## Windows in-app updates

The Windows app checks GitHub Releases for a newer stable version. Choosing **Update now** downloads a signed manifest and full Squirrel package. The app checks the manifest against the Ed25519 public key embedded at build time and verifies the file size and SHA-256 digest again before installation. It only supplies the verified local package to Squirrel. An update signature is separate from the Authenticode signature on the Windows installer. If verification keeps failing, report the version and verify any manual download independently.

## Verify a download

Use the [latest stable release](https://github.com/xTurl/Hulldown-releases/releases/latest). Download the package and `SHA256SUMS` from the same version. Release **1.17.2** includes GitHub build attestations. Its Windows installer is unsigned. The Windows installer for **1.17.1** is also unsigned and that release predates attestations.

1. In PowerShell, run `Get-FileHash .\Hulldown-Setup.exe -Algorithm SHA256`. On Linux, run `sha256sum --ignore-missing -c SHA256SUMS` in the download directory.
2. Compare the full hash with the line for the exact filename, or check that the Linux command reports `OK` for that file. Stop if the line is missing or the hash differs. A matching checksum checks file integrity. Someone who can replace both files could change both values.
3. For releases that announce a GitHub attestation, also use [GitHub CLI](https://cli.github.com/manual/gh_attestation_verify). Replace `FILE` with the downloaded path and `TAG` with the exact source tag including its initial `v`. The source repository is **xTurl/Hulldown**. The separate releases repository hosts the downloads.

```sh
gh attestation verify FILE --repo xTurl/Hulldown --signer-workflow xTurl/Hulldown/.github/workflows/release.yml --source-ref refs/tags/TAG
```

If a promised signature or attestation is missing or verification fails, stop and contact the maintainer. On Windows, check the **Digital Signatures** tab in the installer's properties when the release announces Authenticode signing.

## What stays on the device

Local coaching works without a WG login. Read the [privacy notice](https://hulldown.app/privacy/) and [WG sign-in guide](docs/wargaming-sign-in.md) before connecting an account. The application ID is recoverable from a desktop build. Your personal access token grants additional permissions. Keep it private.
