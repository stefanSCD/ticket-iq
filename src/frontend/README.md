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

Implemented so far:

- **FE-01:** application shell, generated API types, contract validation, live and mock clients, container configuration.
- **FE-02:** ticket selection, session restoration after refresh, display of the reviewed ticket and version, and server-driven action availability.

The question, evidence, proposal and approval screens are separate tickets. `SessionPage` shows the assessment summary only.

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
src/router.ts                   History-API routes: / and /sessions/:id
src/session/createSession.ts    create-or-resume logic with a persisted command_id
src/session/pendingCreate.ts    sessionStorage record of an unresolved create command (IDs only)
src/session/useSession.ts       loads a session by ID; polls while the backend is working
src/api/errorText.ts            actionable wording per error code and context
src/components/                 shell, ticket picker, session page, ticket details, ADF renderer, action list
```

Contract files are the source of truth and are never copied. Changing the schema means running `npm run gen:types` and committing the result.

## Ticket selection and session restoration

**Selection.** The user picks a project and enters a ticket key. The browser sends only what the contract allows in `POST /sessions`: `project_ref`, `ticket_selector` and a `command_id`. The key is trimmed and checked against the contract's identifier rule (1 to 256 characters) before anything is sent. Whether the ticket exists or is accessible is decided by the backend.

**Session URL.** After the receipt arrives the app navigates to `/sessions/<session_id>`. That URL is all the browser needs to remember. Nothing about the session is cached in the browser: on load the app calls `GET /sessions/{id}` and renders what the backend returns. The nginx configuration already falls back to `index.html` for such paths.

**No duplicate analysis.** The contract requires retries of the same action to reuse its `command_id` and body. While a create request is unresolved, the app stores `{commandId, projectRef, ticketSelector}` in `sessionStorage`; it holds identifiers only. The record is cleared when a receipt arrives or when the server definitively refuses the command (4xx other than 401 and 429). It is kept after network errors, 5xx, 429 and 401. Three consequences:

- Submitting the same ticket again after a failure reuses the stored `command_id`, and the backend replays its original receipt.
- If the page is refreshed mid-request, the home page replays the stored command ("Resuming your earlier request…") and then opens the session. A refresh never creates a second analysis.
- Choosing a different ticket starts a new command.

**What is shown.** The session page shows the project, ticket key, workflow state and session version. It also shows the ticket as the agent reviewed it: key, title, status, labels, last-updated time, the **reviewed version** (an opaque string), and the description and acceptance criteria. Those two are Atlassian Document Format; they are rendered as plain text content only (no HTML, no links), and unknown nodes keep their text. Unconfigured or unreadable acceptance-criteria fields are explained rather than shown as empty. While `ticket` is `null` (analysis just started), the page says it is loading the ticket and re-reads the session every 2 seconds. An older snapshot never replaces a newer one, and if a refresh fails the last good snapshot stays visible with a warning. Durable event polling comes in a later ticket.

**Ownership and actions.** Ownership is enforced by the backend: it derives the user from the session cookie, and a session that is unknown or belongs to someone else returns the same `404 NOT_FOUND_OR_INACCESSIBLE`. The UI shows one message for both cases and never echoes the requested ID. Which actions are available (answer, revise, approve, revoke, re-analyze) comes only from the server's `actions` flags, listed as text ("available" or "not available now"). The browser does not infer permissions from the state or verdict. The action buttons arrive with later tickets and will read the same flags.

**Errors.**

| Situation | What the user sees |
|---|---|
| Empty or over-long key | Inline message under the field; nothing is sent. |
| `INVALID_REQUEST` | "That ticket key is not valid", with an example. |
| `NOT_FOUND_OR_INACCESSIBLE` on selection | "Not found, or you do not have access", with advice to check the key and project. The form keeps its values. |
| `NOT_FOUND_OR_INACCESSIBLE` on a session URL | The same wording for sessions, and a link to review a different ticket. |
| `UNAUTHENTICATED` | "Your sign-in has expired", plus how to recover. No mutating form is shown. |
| 429 / 503 / network | The message and a retry control; for a create request, a note that retrying will not start a second analysis. |

## Mock mode

`npm run dev:mock` needs no running service. It reads the named scenarios in `src/contracts/frontend-agent/examples.json` (`refinement`, `revision`, `conflicting_evidence`, `insufficient_evidence`, `unknown_outcome`, `recovery_success`, `evidence_refresh` and others) and validates every payload before returning it. Choose a scenario with the picker or `?scenario=<name>`, for example `/?scenario=conflicting_evidence`.

- **Next snapshot** steps through the scenario's ordered session snapshots, such as `analyzing`, `awaiting_clarification`, `proposal_ready`, `saving`, `updated`.
- `errors` replays the contract's error responses (401, 503, 429 and the 409 cases) on each load or retry.
- `no_projects` is synthetic: bootstrap succeeds with an empty project list, to exercise the empty state.
- `expired_auth` is synthetic: bootstrap and every other request fail with the contract's 401 response.
- Opening a ticket whose key starts with `MISSING-` returns a 404, as an unknown or inaccessible ticket would. Any session ID other than the scenario's own also returns 404.
- The mock behaves like a durable backend: its snapshot position and the `command_id` receipts it has seen live in `sessionStorage`, so a refresh restores the same session and a replayed `command_id` is answered with `replayed: true` instead of starting a new analysis. A new analysis starts again at the first snapshot (`analyzing`; the ticket appears after **Next snapshot**).
- Scenarios that have only POST or detail fixtures (`revocation`, `author_decision`, `document_read`, `reanalyze`) are not listed, because the shell cannot display them without a session snapshot. Later tickets add them through the commands they implement.
- Of the commands, the mock implements only session creation (with idempotency). Messages, revisions and approvals belong to the tickets that add those actions.

## Shell behavior

- **Loading**: a `role="status"` region with `aria-busy`, shown while connecting and while opening a ticket.
- **Empty**: no authorized projects, or no ticket selected yet.
- **Error**: a `role="alert"` panel that takes focus and shows the contract error code, the safe message, and a hint. "Try again" appears only when the error is retryable (or the user can sign in again). `retry_after_seconds` is shown. A response that violates the contract is reported as `CONTRACT_VIOLATION` and is not retryable.
- **Keyboard**: skip link, landmarks, labeled form controls, visible focus ring (`:focus-visible`), reduced-motion support, light and dark themes. The mock scenario controls are ordinary buttons and selects.

## Tests

`npm test` runs 86 tests:

- every contract fixture validates against its named schema definition, and malformed payloads are rejected;
- the HTTP client sends the CSRF token only on POST, uses the cookie session, sends no `Authorization` header, passes the caller's `command_id` through unchanged, and maps error responses, network failures, and contract violations;
- create-or-resume logic: selection validation; the command is cleared on a receipt or a definitive refusal and kept after a network failure or an expired sign-in; a retry reuses its `command_id`;
- the session hook: load by ID, polling while analyzing, older snapshots ignored, last good snapshot kept after a failed refresh;
- ADF rendering: markup in document text stays text; unknown nodes keep their text; links are not rendered;
- the application: initial loading and empty state, ticket selection with the reviewed fields and version, keyboard-only use, invalid and unknown tickets, restoration after a refresh (same session, same backend position, no new command), replay of an unresolved create command, no leak for foreign session IDs, server-driven action availability, and expired authentication.

## Not done yet

Evidence, question, proposal, approval, revision, and recovery screens; durable event and message polling; idempotency for commands other than session creation; stale-version handling. Those are the next frontend tickets. The Agent service does not exist yet, so live mode has been tested only against a fake `fetch`.
