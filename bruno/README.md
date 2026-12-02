# project-saas-bridge Bruno Collection

API verification suites for `project-saas-bridge`.

## Prerequisites

1. Start the local server (in another terminal):
   ```bash
   npm run start -- -p 3000
   ```
2. Ensure [Bruno CLI](https://docs.usebruno.com/bru-cli/overview) (`bru`) is installed.

## Suites

### Smoke Suite (zero external API cost)

Validates health, anonymous auth, auth guards, UUID validation, SSRF protection, and rate limiting without triggering external AI/scraping jobs:

```bash
cd bruno
bru run smoke --env local
```

### E2E Suite (real API calls)

Runs the full sales kit lifecycle against real external APIs (anonymous auth → create kit → poll pipeline & video → public share → PDF download):

```bash
cd bruno
bru run e2e --env local
```
