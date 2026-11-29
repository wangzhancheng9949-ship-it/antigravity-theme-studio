# Security Policy

## Supported Versions

Only the latest minor release series of **Antigravity Theme Studio** actively receives security updates.

| Version | Supported          |
| ------- | ------------------ |
| 0.5.x – 0.6.x | :white_check_mark: |
| < 0.5.0 | :x:                |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report vulnerabilities privately via **[GitHub Private Vulnerability Reporting](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/security/advisories/new)**:

1. Provide a clear description of the issue, affected version, and minimal reproduction steps.
2. You will receive an initial acknowledgment within **48 hours**.
3. Once validated, a patch and coordinated security advisory will be published promptly.

## Security Architecture & Local Debug Port Disclosure

- **Zero Binary Modification**: Never modifies `app.asar` or application binaries, preserving official OS code signatures across client auto-updates.
- **Local CDP Port Boundary (`127.0.0.1`)**: Real-time CSS variable remapping and the in-app HUD bridge operate over Chromium's local loopback DevTools port (`127.0.0.1`, e.g., `58321` when launched via `Antigravity-Hans`, or fallback `58325`). While bound strictly to `127.0.0.1` (unreachable from external networks), any process running under the same OS user account on a multi-user machine could attach to an open CDP port.
  - On shared/multi-tenant workstations, you can disable the fallback debug port by setting `"allowFallbackPort": false` in `~/.antigravity-themes/state.json` and use Panel 4's manual 4-color parameters instead, or run `npm run uninstall-studio` when done.
- **Loopback-Only Binding & CSRF Hardening**: The local Studio HTTP server binds strictly to `127.0.0.1:3399` and enforces `Host`, `Origin`, and `Sec-Fetch-Site` validation on all state-changing `POST` endpoints.
- **SHA-256 Verified Self-Update & Atomic Writes**: Zip self-updates verify official GitHub Release `sha256` digests before extraction. Local state files under `~/.antigravity-themes/` use atomic temp-and-rename writes.
- **Zero External Telemetry**: All user configurations and custom wallpapers stay strictly local under `~/.antigravity-themes/`. Update checks only query the official GitHub Releases API over HTTPS.
