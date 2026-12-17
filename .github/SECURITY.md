# Security policy

## Reporting a vulnerability

Please do **not** open a public issue. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Include what you found, how to reproduce it and which release it affects.

You can expect an acknowledgement within a few days. Fixes are released as a new patch release of the template; the advisory credits you unless you prefer otherwise.

## Supported versions

Only the latest release (`npx create-polyglot-kit` downloads it by default) gets fixes. Projects you generated are yours to update: see `docs/security.md` for the threat model, what the template does and does not cover, and the secret rotation runbook.

## Scope

In scope: the template's code and configuration, the `create-polyglot-kit` package, and the CI/CD workflows. Out of scope: vulnerabilities in third-party dependencies that have no fix yet (report them upstream), and issues that need an already compromised machine.
