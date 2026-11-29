# Security Policy

## Supported Versions

Only the latest minor release series of **Antigravity Theme Studio** actively receives security updates.

| Version | Supported          |
| ------- | ------------------ |
| 0.5.x   | :white_check_mark: |
| < 0.5.0 | :x:                |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report vulnerabilities privately via **[GitHub Private Vulnerability Reporting](https://github.com/wangzhancheng9949-ship-it/antigravity-theme-studio/security/advisories/new)**:

1. Provide a clear description of the issue, affected version, and minimal reproduction steps.
2. You will receive an initial acknowledgment within **48 hours**.
3. Once validated, a patch and coordinated security advisory will be published promptly.

## Security Architecture Notes

- **Zero Binary Modification**: Never modifies `app.asar` or application binaries, preserving official OS code signatures.
- **Loopback-Only Binding & CSRF Hardening**: The local studio server binds strictly to `127.0.0.1:3399` and enforces `Host`, `Origin`, and `Sec-Fetch-Site` validation on all state-changing endpoints.
- **Zero External Telemetry**: All user configurations and custom wallpapers stay strictly local under `~/.antigravity-themes/`. Update checks only query the official GitHub Releases API over HTTPS.
