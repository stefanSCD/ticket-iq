# TicketIQ Frontend

**Owner:** Frontend workstream.

## Responsibilities

- Select a ticket and display its description and acceptance criteria.
- Show agent assessments, evidence sources, clarification questions, and progress.
- Collect answers and proposal revision requests.
- Display the exact proposed changes and collect explicit approval.
- Show confirmed update results and actionable errors.

## Interfaces

Implement the [Frontend ↔ Agent contract](../contracts/frontend-agent/README.md): authenticated sessions, questions/messages, immutable proposal review, explicit approval/revocation, and progress polling. Use its example payloads as mocks while the backend is under development.

Recover the existing session after refresh and preserve command IDs across retries. Never turn a repeated approval request into a second save. V1 uses durable event polling; a streaming transport can be added later.

A clarification answer does not approve an update. Show success only after the backend confirms that the ticket was saved.

Display requirement provenance from retrieved citations and the author's stored clarification, revision, or explicit decision messages. A revision that replaces an earlier decision must point to the new supporting message. Render citations from document-read pages in the same way as search citations; none of these evidence or message references replaces explicit approval of the current proposal.

Display assessment and question citations before a proposal exists, including both sides of conflicting documentation. Apply the [assessment rubric](../../docs/assessment-rubric.md) and backend action flags: partial proposals are not approvable in v1. Show evidence refresh and operator recovery as distinct blocked states. The session owning an uncertain save cannot mutate its conversation; other sessions may draft but cannot approve that target until recovery finishes. Use the [integration scenarios](../../docs/integration-scenarios.md) for UI mock coverage.

See the [workflow example](../../docs/workflow-example.md).

## Status

Implemented (ticket 1: framework, shell, typed API boundary, mock mode): application shell, generated API types, contract validation, live and mock clients, and container configuration. The ticket, assessment, question, proposal, and approval screens are separate tickets; `SessionSummary` is a read-only placeholder.

## Stack decision

**Vite + React 19 + TypeScript (strict)**, tested with Vitest and Testing Library.

- Vite gives a static bundle that any web server can serve, matching the architecture's "independently built and deployed" frontend. The browser only needs the same-origin `/api/v1` route.
- No SSR is needed: the frontend talks to the Agent service only, behind an authenticated browser session.
- TypeScript types are generated from the contract JSON Schema, so contract drift shows up as a compile error.
- Ajv (JSON Schema 2020-12) validates every response at runtime, in live and mock mode.

## Local development

Requires Node 20 or later. From `src/frontend`:

```sh
npm ci
npm run dev:mock          # fixtures only, no services needed: http://localhost:5173
npm run dev               # live mode; /api/v1 is proxied to AGENT_PROXY_TARGET (default http://localhost:8000)
npm test                  # unit and component tests (fixtures, HTTP client, shell)
npm run typecheck
npm run check:types       # fails if src/api/generated/contract.ts is stale
```

## Production build and container

```sh
npm run build             # type-check + bundle into dist/ (live mode, no fixtures)
npm run check:bundle      # fails if dist/ contains fixture data or credential-like strings
npm run build:mock        # bundle with fixtures, for demos only
```

Build the image from the **repository root**, because the build needs `src/contracts/`:

```sh
docker build -f src/frontend/Dockerfile -t ticketiq-frontend .
docker run --rm -p 8080:8080 -e AGENT_UPSTREAM=http://agent:8000 ticketiq-frontend
```

The image serves the static bundle with nginx (unprivileged, port 8080). It also forwards `/api/v1/` to `AGENT_UPSTREAM`, so the browser uses a single origin. `DNS_RESOLVER` defaults to `127.0.0.11` (Docker's resolver); change it for other platforms such as Kubernetes. nginx resolves the upstream per request, so the container starts before Agent does. `/healthz` is the health endpoint. Responses carry a restrictive CSP (`default-src 'self'`), `nosniff`, and `X-Frame-Options: DENY`. Unknown routes fall back to `index.html`.

## Configuration

| Variable | Scope | Purpose |
|---|---|---|
| `VITE_API_MODE` | build time | `live` (default) or `mock`. Mock is a separate chunk, absent from live builds. |
| `VITE_API_BASE` | build time | API route, default `/api/v1`. |
| `AGENT_PROXY_TARGET` | dev server only | Agent URL for the dev proxy. Not exposed to the browser. |
| `AGENT_UPSTREAM`, `DNS_RESOLVER` | container runtime | nginx proxy target and resolver. |

Every `VITE_*` value is embedded in the browser bundle and must not be secret. See `.env.example`.

## Authentication and session

The frontend follows the [contract](../contracts/frontend-agent/README.md#1-api-and-browser-session): the user is derived from the backend's HttpOnly session cookie, which the browser sends on same-origin requests (`credentials: "same-origin"`). `GET /bootstrap` returns the display name, the authorized projects, and a session-bound CSRF token. The client keeps that token in memory only (never in storage or the build) and sends it as `X-CSRF-Token` on POSTs. No service or Jira credential reaches the browser. The client sends no `Authorization` header, and `check:bundle` guards the build output. A `401 UNAUTHENTICATED` shows the sign-in hint. The login flow itself is outside the contract.

## Structure

```text
src/api/generated/contract.ts   types generated from contract.schema.json (npm run gen:types)
src/api/validate.ts             Ajv validation of payloads against the contract definitions
src/api/client.ts               AgentClient interface used by the UI
src/api/httpClient.ts           live client: cookie session, CSRF, error mapping, response validation
src/api/mock/mockClient.ts      fixture-backed client built from examples.json
src/components/                 shell building blocks (loading, empty, error, scenario bar, picker)
```

Contract files are the source of truth and are never copied. Changing the schema means running `npm run gen:types` and committing the result.

## Mock mode

`npm run dev:mock` needs no running service. It reads the named scenarios in `src/contracts/frontend-agent/examples.json` (`refinement`, `revision`, `conflicting_evidence`, `insufficient_evidence`, `unknown_outcome`, `recovery_success`, `evidence_refresh` and others) and validates every payload before returning it. Choose a scenario with the picker or `?scenario=<name>`, for example `/?scenario=conflicting_evidence`.

- **Next snapshot** steps through the scenario's ordered session snapshots, such as `analyzing`, `awaiting_clarification`, `proposal_ready`, `saving`, `updated`.
- `errors` replays the contract's error responses (401, 503, 429 and the 409 cases) on each load or retry.
- `no_projects` is synthetic: bootstrap succeeds with an empty project list, to exercise the empty state.
- Scenarios that have only POST or detail fixtures (`revocation`, `author_decision`, `document_read`, `reanalyze`) are not listed, because the shell cannot display them without a session snapshot. Later tickets add them through the commands they implement.
- The mock does not implement commands: POSTs, idempotency, and version conflicts belong to the later tickets that add those actions.

## Shell behavior

- **Loading**: a `role="status"` region with `aria-busy`, shown while connecting and while opening a ticket.
- **Empty**: no authorized projects, or no ticket selected yet.
- **Error**: a `role="alert"` panel that takes focus and shows the contract error code, the safe message, and a hint. "Try again" appears only when the error is retryable (or the user can sign in again). `retry_after_seconds` is shown. A response that violates the contract is reported as `CONTRACT_VIOLATION` and is not retryable.
- **Keyboard**: skip link, landmarks, labeled form controls, visible focus ring (`:focus-visible`), reduced-motion support, light and dark themes. The mock scenario controls are ordinary buttons and selects.

## Tests

`npm test` runs 59 tests:

- every contract fixture validates against its named schema definition (and a malformed payload is rejected);
- the HTTP client sends the CSRF token only on POST, uses the cookie session, sends no `Authorization` header, generates a distinct `command_id` per action, and maps error responses, network failures, and contract violations;
- the shell renders loading, empty, and error states, loads a named scenario, and opens a ticket using only the keyboard.

## Not done yet

Assessment, evidence, question, proposal, approval, revision, and recovery screens; event polling and reconnect; command idempotency and retry persistence; stale-version handling. Those are the next frontend tickets. The Agent service does not exist yet, so live mode has been tested only against a fake `fetch`.
