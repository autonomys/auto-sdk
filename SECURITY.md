# Security policy

## Reporting a vulnerability

Report security issues privately through this repository's [Security tab](https://github.com/autonomys/auto-sdk/security): choose **Report a vulnerability**, or go straight to the [reporting form](https://github.com/autonomys/auto-sdk/security/advisories/new). Only the Auto SDK maintainers can see your report.

Do not open a public issue, pull request, discussion or forum post about a vulnerability, and do not share the details anywhere else until a fix is out.

A good report explains what is affected and what an attacker could do with it, names the package and version, points to the code involved, and gives step-by-step instructions to reproduce it.

## Scope

In scope:

- The code in this repository.
- The `@autonomys/*` packages published to npm from this repository, in their latest released version.

Reported elsewhere:

- The hosted Auto Drive service and its APIs: use the [Auto Drive form](https://github.com/autonomys/auto-drive/security/advisories/new).
- The Autonomys protocol, node and farmer: use the [Subspace form](https://github.com/autonomys/subspace/security/advisories/new).
- Third-party dependencies: report to the upstream project. If you can show the issue is exploitable through an Auto SDK package, report that here as well.

If you are not sure which repository an issue belongs to, report it where it seems closest and we will coordinate.

Not treated as vulnerabilities:

- Issues that need an attacker to already control the machine or the application using the SDK.
- Automated scanner output without a demonstrated impact.

## Rules for testing

- Test with your own code, keys, accounts and data. Do not test against other people's applications, wallets or data.
- Use a local node or the Chronos testnet for anything that sends transactions, not mainnet.
- If your test uses the hosted Auto Drive service, follow the [Auto Drive testing rules](https://github.com/autonomys/auto-drive/blob/main/SECURITY.md#rules-for-testing).

## What to expect

- We acknowledge your report within 3 business days.
- We send you our initial assessment, including whether we accept the report and how severe we think it is, within 10 business days.
- We aim to fix critical and high severity issues within 30 days and others within 90 days, and we keep you updated until the fix is released.
- Once the fixed version is on npm, we publish a security advisory for the affected packages and credit you, unless you prefer not to be named. Please keep the details private until then.

Fixes ship in a new release of the affected packages. Older versions do not get backported fixes.

## Contribution Contest rewards

Valid reports may be eligible for a reward under the Subspace Foundation [Contribution Contest](https://forum.autonomys.xyz/t/subspace-foundation-contribution-contest/4993). To be considered, a report must be original, include evidence, and be submitted privately through the form above. A vulnerability disclosed publicly before its fix is out may not be eligible. Rewards are decided by the Subspace Foundation under the contest's [terms and conditions](https://subspace.foundation/community-initiative).
