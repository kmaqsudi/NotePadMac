# Security Policy


## Scope

NotepadMac is a local text editor. It makes no network requests, has no
accounts, and sends no telemetry. The things worth reporting are:

- reading or writing files outside what the user chose
- code execution from opening a file
- anything that escapes the app's sandboxing or permissions


## Known limitation

Releases are **not code signed or notarized**, because that requires a paid
Apple Developer account. macOS Gatekeeper will quarantine the app on first
launch, which is why the install instructions include `xattr -cr`. Verify the
checksums on the release page if you want to confirm what you downloaded.
