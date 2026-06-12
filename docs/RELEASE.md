# Release checklist

ShellSight publishes signed and notarized macOS releases through GitHub Actions.
The release workflow builds Apple Silicon and Intel DMG installers plus ZIP
payloads for `electron-updater`.

## One-time Apple setup

1. Enroll in the Apple Developer Program.
2. Create a **Developer ID Application** certificate and export it from Keychain
   as a password-protected `.p12`.
3. Add these GitHub repository secrets:

   | Secret | Value |
   | --- | --- |
   | `CSC_LINK` | Base64-encoded `.p12` certificate |
   | `CSC_KEY_PASSWORD` | Password used when exporting the `.p12` |
   | `APPLE_ID` | Apple Developer account email |
   | `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password from the Apple account |
   | `APPLE_TEAM_ID` | 10-character Apple Developer team ID |

   Alternatively, use App Store Connect API key credentials:

   | Secret | Value |
   | --- | --- |
   | `APPLE_API_KEY` | Contents of the App Store Connect `.p8` private key |
   | `APPLE_API_KEY_ID` | App Store Connect API key ID |
   | `APPLE_API_ISSUER` | App Store Connect issuer ID |

## Before tagging

1. Merge the intended release changes into the release branch.
2. Update `CHANGELOG.md`: move the relevant `Unreleased` entries under the new
   version and release date.
3. Run:

   ```bash
   npm ci
   npm run check
   npm run build
   npm run smoke:electron
   npm run package:arm64
   ```

4. Open the local DMG and exercise at least:

   - App launch
   - Claude, Codex, or OpenCode session launch
   - A terminal resize and a clean app quit with a live pane
   - Sidebar session refresh
   - Settings open/close

5. Confirm `git status --short` is empty.

## Cut the release

Use `npm version` so the package version and Git tag remain aligned:

```bash
npm version patch
git push --follow-tags
```

The tag-triggered release workflow runs preflight validation, typechecking,
linting, tests, dependency audit, production build, Electron smoke launch,
signed packaging, notarization, draft publishing, packaged-app smoke launch,
and artifact verification.

## After GitHub Actions completes

1. Confirm the GitHub release contains:

   - `ShellSight-<version>-arm64.dmg`
   - `ShellSight-<version>-x64.dmg`
   - `ShellSight-<version>-arm64.zip`
   - `ShellSight-<version>-x64.zip`
   - `latest-mac.yml`

2. Download the published DMG on a clean Mac. Do not clear quarantine attributes.
3. Confirm Gatekeeper opens the app without warnings.
4. Test Apple Silicon and Intel hardware before broad promotion.
5. Publish the GitHub draft release after the artifacts and notes are reviewed.
