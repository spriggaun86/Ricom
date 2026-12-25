# Security Policy

Ricom handles account access and user-owned research data. Security reports should be handled carefully.

## Supported versions

Security fixes are prioritized for the latest deployed version and the current `main` branch. Older deployments may not receive fixes.

## Reporting a vulnerability

Please do not publish exploitable details in a public issue or pull request.

If GitHub's private vulnerability reporting is enabled for this repository, use the repository's **Security → Report a vulnerability** flow. Otherwise, contact the maintainers privately through a trusted channel listed on the repository owner's GitHub profile and ask for a private security-reporting route.

Include:
- A concise description of the affected component.
- The impact and realistic attack conditions.
- Reproduction steps or a minimal proof of concept, avoiding access to other users' data.
- The affected commit, deployment, or environment.

Do not include real credentials, access tokens, private user data, or production secrets in a report. Stop testing if you encounter another user's data.

## Scope and sensitive areas

Please pay particular attention to:
- Authentication, email confirmation, password reset, and session handling.
- Supabase Row Level Security, grants, privileged RPCs, and Edge Functions.
- Deriv OAuth state validation and encrypted token storage.
- Rate limits, authorization boundaries, and account-scoped data access.
- Payment-related previews and any future server-side checkout or webhook work.

Ricom's current release is simulation-only. Do not attempt real-money trading or payment activity as part of security testing.

## Response

Maintainers will acknowledge a private report when practical, investigate its impact, and coordinate a fix before public disclosure. Please allow reasonable time for a fix and do not disclose an unresolved vulnerability publicly without coordination.

Thank you for helping keep Ricom and its users safe.