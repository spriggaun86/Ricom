# Contributing to Ricom

Thanks for helping improve Ricom.

## Before making a change

1. Read the project README and the relevant runbook/security notes.
2. Open an issue or describe the problem clearly in your pull request.
3. Keep changes focused; avoid unrelated formatting or generated-file churn.
4. Never commit credentials, service-role keys, provider secrets, or real user data.

## Local checks

Use the project scripts where available:

```sh
npm install
npm test
npm run build
```

If a change touches types or linting, run the corresponding configured check as well. Include the commands you ran and their results in the pull request.

## Database and authentication changes

- Prefer forward-only Supabase migrations; do not edit migrations that may already have been applied.
- Review Row Level Security policies and grants whenever data access changes.
- Keep privileged operations on trusted server-side functions.
- Do not expose Supabase service-role keys or payment-provider secrets in browser code.
- Document any required dashboard configuration and test both success and failure paths.

## Product boundary

Ricom is currently a strategy-building and analysis workspace. Its release is simulation-only: it does not place broker orders, accept trading deposits, or execute real-money trades. Do not describe simulated observations as forecasts or evidence of profitability.

## Pull request checklist

- [ ] The change has a clear user or maintenance benefit.
- [ ] Tests and production build pass, or any failure is explained.
- [ ] Security and data-access implications have been considered.
- [ ] Documentation and configuration examples are accurate.
- [ ] No secrets or personal data are included.
- [ ] The description states what was changed and how it was validated.

Be respectful, specific, and constructive in reviews. Thank you for contributing.