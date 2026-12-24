# Security Policy

## Reporting a vulnerability

If you find a security issue in this project, please report it privately to
**security@iamnexa.us** — do not open a public issue for vulnerabilities.

- Include reproduction steps and, when possible, the exact commit affected.
- We will respond as soon as possible and credit reporters when the fix ships
  (unless you prefer to remain anonymous).

## Design notes you can rely on

- The installer only downloads from **official sources**: this repository's own
  `main` branch and nodejs.org release artifacts. The Node tarball is checked
  against nodejs.org's `SHASUMS256.txt`; the package's `SHA256SUMS` is verified
  after extraction, and a package whose `VERSION` disagrees with the published one
  is refused.
- **No `sudo`**: everything lives in the user's home. The installer refuses to run
  as root unless a relocation root is given explicitly.
- **Loopback by default**: the server listens on `127.0.0.1` only. The app has no
  login; exposing it on the network (`FOCUSROOM_HOST=0.0.0.0`) is an explicit choice.
- **Only our own processes are touched.** A process counts as "Focus Room" when its
  executable is the recorded Node binary *and* its command line ends in the app's
  `server.mjs`. `stop` never kills anything else, and without `force` a port held by
  another application is reported — not taken.
- **`force` is the only destructive action**, and it is opt-in per command.
- The generated CLI is validated (`bash -n` and a live `version` call) before it
  replaces the previous one; a failed install never leaves a broken CLI behind.

## Scope

This policy covers `install.sh` and the `focusroom` CLI from this repository, and the
Focus Room web app.
