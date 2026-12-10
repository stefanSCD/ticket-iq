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
- **FE-03:** durable event polling and reconciliation, persisted command IDs for every session command, stale-state handling, and progress and failure display.

- **FE-04:** assessment verdicts and blocking reasons, evidence (citations) before any proposal exists, clarification answers and comments, and the conversation transcript.

- **FE-05:** exact proposal review (original beside replacement for every field), requirement provenance, revision requests, and the rule for when a proposal may be presented as approvable.

- **FE-06:** the explicit "Approve and save" action, revocation, and the save lifecycle: queued, in progress, audit pending, saved, not saved, unknown outcome, recovery pending, recovered results, evidence refresh.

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
src/session/useSession.ts       loads a session by ID and keeps it reconciled by polling events
src/session/sync.ts             one reconciliation round: cursors, dedupe, ordering, resync
src/session/commands.ts         durable command identity: prepare, deliver, resume, outcomes
src/session/pendingCommands.ts  sessionStorage record of the unresolved command per session
src/session/outcome.ts          which failures prove a command was refused vs. leave it unknown
src/session/useCommand.ts       React hook over commands.ts (replays on mount, tracks outcome)
src/api/errorText.ts            actionable wording per error code and context
src/session/questions.ts        open/answered/superseded/follow-up classification and message validation
src/session/useCitation.ts      loads stored citations; 404 means unavailable
src/session/useCommandApi.ts    one command runner per session, with the control that started it
src/session/saveStatus.ts       the save lifecycle as distinct, labeled states
src/session/proposal.ts         field changes, preview check, provenance resolution, approvability rules
src/session/adf.ts              supported ADF nodes, unsupported-node detection, structural equality
src/session/useProposals.ts     loads the current and earlier proposals and keeps their status fresh
src/components/                 shell, ticket picker, session page, ticket details, ADF renderer, action list,
                                proposal review,
                                assessment, evidence, questions, message form, transcript
```

Contract files are the source of truth and are never copied. Changing the schema means running `npm run gen:types` and committing the result.

## Ticket selection and session restoration

**Selection.** The user picks a project and enters a ticket key. The browser sends only what the contract allows in `POST /sessions`: `project_ref`, `ticket_selector` and a `command_id`. The key is trimmed and checked against the contract's identifier rule (1 to 256 characters) before anything is sent. Whether the ticket exists or is accessible is decided by the backend.

**Session URL.** After the receipt arrives the app navigates to `/sessions/<session_id>`. That URL is all the browser needs to remember. Nothing about the session is cached in the browser: on load the app calls `GET /sessions/{id}` and renders what the backend returns. The nginx configuration already falls back to `index.html` for such paths.

**No duplicate analysis.** The contract requires retries of the same action to reuse its `command_id` and body. While a create request is unresolved, the app stores `{commandId, projectRef, ticketSelector}` in `sessionStorage`; it holds identifiers only. The record is cleared when a receipt arrives or when the server definitively refuses the command (4xx other than 401 and 429). It is kept after network errors, 5xx, 429 and 401. Three consequences:

- Submitting the same ticket again after a failure reuses the stored `command_id`, and the backend replays its original receipt.
- If the page is refreshed mid-request, the home page replays the stored command ("Resuming your earlier request…") and then opens the session. A refresh never creates a second analysis.
- Choosing a different ticket starts a new command.

**What is shown.** The session page shows the project, ticket key, workflow state and session version. It also shows the ticket as the agent reviewed it: key, title, status, labels, last-updated time, the **reviewed version** (an opaque string), and the description and acceptance criteria. Those two are Atlassian Document Format; they are rendered as plain text content only (no HTML, no links), and unknown nodes keep their text. Unconfigured or unreadable acceptance-criteria fields are explained rather than shown as empty. While `ticket` is `null` (analysis just started), the page says it is loading the ticket and re-reads the session every 2 seconds. An older snapshot never replaces a newer one, and if a refresh fails the last good snapshot stays visible with a warning. Since FE-03 the page keeps itself current by polling events (below).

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

## Progress polling and reconciliation (FE-03)

**Cursors.** `GET /sessions/{id}` returns a snapshot with `last_event_sequence` and `last_message_sequence`. Each poll asks `GET /events?after=<event cursor>`. The cursor starts at the snapshot's value and only moves forward.

**One round** (`session/sync.ts`):

1. Read events after the cursor, following `has_more` (100 per page).
2. Drop events that are duplicates (sequence at or below the cursor), out of order within a page (sorted by sequence), or from another session. Gaps are fine; no sequence is assumed to exist.
3. If any new event arrived, re-read the snapshot. Events are only invalidation notices, so state is never built from them. If the transcript moved (a `message.created` event, or `last_message_sequence` ahead of the message cursor) the new message pages are fetched.
4. Messages are merged by sequence. An existing message is never replaced: the transcript is append-only.

**Out-of-order and stale responses.** A snapshot older than the displayed one is ignored. Command receipts are never applied to the display, so a replayed receipt (which carries the originally accepted version) cannot roll the page back.

**Reconnect and resync.** The first load, or any time the log cannot be trusted, does the full sequence: snapshot, transcript pages, then events from the snapshot's cursor. The page falls back to that when the server rejects the cursor (`INVALID_REQUEST`, a cursor beyond its log) or when `next_after` goes backwards. The tab also syncs at once when the browser comes back online or the tab becomes visible, so a stale tab catches up without waiting for its timer.

**Intervals.** 2 s while the session is `analyzing` or `saving` (contract: about 1 to 2 s), 10 s while waiting for the author or in `blocked`/`failed`, 30 s once `updated` or `complete`. A failed round keeps the last good state, shows a warning, and backs off (the server's `retry_after_seconds`, else 2 s doubling to 30 s). Errors that retrying cannot fix (expired sign-in, session gone, contract violation) stop the timer; "Try again" or a focus/online event restarts it. Concurrent triggers are collapsed into one request in flight plus one follow-up.

**Not yet done:** loading the current proposal on reconnect belongs to the proposal-review ticket; the hook already exposes `messages` and the event `activity` for it.

## Command identity and retries (FE-03)

Every command on a session (answer or comment, revision, approval, revoke, re-analysis) goes through `session/commands.ts`:

1. `prepareCommand` creates the `command_id` **and stores the whole command** (`sessionStorage`, one per session) *before* anything is sent. The stored copy includes the exact body, `expected_session_version` and any text the author wrote, because a retry must be identical. It never holds credentials or ticket content.
2. Repeating the same action (double click, retry, resubmit after refresh) returns the stored command with its original ID. A **different** action while one is unresolved is refused with `PendingCommandError` rather than risking a duplicate; the user retries the stored one first.
3. `deliver` sends it and records what is known:
   - **accepted** (including `replayed: true`): the command is forgotten.
   - **unconfirmed** (network error, 5xx, 429, 401): the command is **kept** and shown as "could not confirm"; "Check again" and a page refresh both replay it unchanged. The backend checks receipts before the version, so a retry that was in fact accepted still succeeds after the session moved on.
   - **rejected** (other 4xx): the server refused it, so it is forgotten. For stale-state conflicts (`SESSION_VERSION_CONFLICT`, `PROPOSAL_STALE`, `INVALID_STATE`, `QUESTION_NOT_OPEN`, `APPROVAL_IN_PROGRESS`, `TARGET_BLOCKED`) the page reloads server state and tells the user to review it. The action is **never** re-sent with the new version automatically; the user decides again, and that is a new command.
4. `useCommand(client, sessionId, onSettled)` wraps this for components and replays an unresolved command on mount. `ActionControls` is its first user (re-analysis, which needs no extra input). The answer, revision and approval forms of later tickets call the same hook.

Mutating controls follow the backend's `actions` flags and are disabled while a command is unconfirmed or the last refresh failed (state uncertain).

**Progress and failures.** `ProgressPanel` shows the working state, the save stage, `last_error` (also `save.error`) with its code, blocking reasons, whether the server allows re-analysis, and recent durable events. An unknown save is described as being reconciled and is never offered for retry.

## Assessment, evidence and clarification (FE-04)

**Verdicts** (`AssessmentPanel`). Each verdict has its own explanation. "Ready" says it is not an approval. "Needs clarification" says an answer is recorded but does not approve or save. "Insufficient evidence" says the agent could not reach context it needs, which is **not** a question the author must answer. The blocking reasons are worded differently on purpose: *Missing required context* (an evidence gap), *Unresolved product decision* (a person must choose) and *Conflicting documentation* (two sources disagree). They can coexist. A note appears when the assessment was made on an older ticket version than the one displayed.

**Evidence** (`Evidence.tsx`, `session/useCitation.ts`). Citation IDs from the assessment and from each question are loaded with `GET /citations/{id}` and shown as a card: title, the exact excerpt and its span, source kind and ID, source version, type and status, availability against the snapshot time, index revision and retrieval profile, and the connector link when it is `http(s)`. Search and document-read citations look the same. Two or more sources on a question marked `conflicting_evidence` are shown side by side as "Source 1 of 2 / 2 of 2" under "These sources disagree". An empty list says that nothing is linked and that this does not prove the decision is undocumented everywhere; no citation is ever invented. A citation that returns 404 is shown as **unavailable**, never as an uncited claim. Other failures show a readable message and a retry. Successful reads are cached per client, because stored evidence is immutable.

**Questions** (`QuestionsPanel`, `session/questions.ts`). The assessment decides what is open now; the transcript supplies the exact answer text. A question is *open*, *answered* (a response was recorded; the page says that does not mean it is resolved), or *superseded* (asked earlier, no longer in the current assessment, so it cannot take answers; shown under "Earlier questions" with its answers). An open question asked after the author had already answered something is labeled **New follow-up**. Only open questions get an answer form.

**Answers and comments** (`MessageForm`). Text is sent exactly as typed: not trimmed, not rewritten, line breaks and spacing kept. Whitespace-only text and text over 8,000 code points are refused before sending, with an announced message (`role="alert"`, `aria-invalid`, `aria-describedby`). The draft is cleared only after the backend accepts the message, so a refused or stale attempt keeps the author's words ("Your text is still here"). There are two kinds: an answer to one question, and a free comment (which can record an explicit decision). A comment such as "approved" is only a message. The page never sends an approval from this form.

**One command runner.** `SessionPage` owns a single `useCommandApi`, so every form and button agrees on the session's one unresolved command. Each control shows the status of its own commands; after a refresh, when no control started the command, the Actions area shows it. Forms are disabled, with a visible reason linked by `aria-describedby`, when the server's `can_send_message` is false, while a command is unconfirmed, and while the connection is uncertain. A stale answer is refused by the backend (`QUESTION_NOT_OPEN`), the page reloads and the user decides again; it is never re-sent automatically.

**Transcript** (`Transcript`). Every message in order, plain text with `white-space: pre-wrap`, labeled with role and kind. Question messages are tagged answered, open, new follow-up or superseded, and author messages the assessment relies on are tagged "Used as a decision".

**Mock scenarios** added for these views (`api/mock/extraScenarios.ts`, built from the contract's refinement snapshot and validated against the schema): `ambiguous_answer` (ambiguous answer, focused follow-up, replaced question set), `missing_evidence` (unreadable specification and a revoked citation), `empty_citations`, and `author_decision_comment`. The contract's `conflicting_evidence` and `insufficient_evidence` scenarios cover conflicting documentation and an evidence gap. The mock steps to the next fixture snapshot when a command is accepted; it does not echo the text the user typed, so the transcript in mock mode shows the fixture's text. The component tests check the text actually sent.

## Proposal review and revision (FE-05)

**Source of truth.** The proposal is read from `GET /proposals/{id}` (`session/useProposals.ts`) and rendered from its stored `base`, `changes` and `preview`; nothing is rebuilt from chat text. Proposal content is immutable but its status is not, so every known proposal is read again whenever the session version changes. The IDs this tab has seen (identifiers only) are kept in `sessionStorage`, so an obsolete proposal can still be shown after a refresh.

**Exact review** (`ProposalReview`, `session/proposal.ts`). For each of title, description and acceptance criteria the page shows *Changed*, *Added*, *Will be cleared*, *Unchanged* (collapsed) or *Listed, but identical to the original*, with the original and the replacement side by side. A cleared field says so explicitly. Rich text is rendered from the stored ADF (`AdfView`): headings, bullet, ordered and task lists, tables, panels, block quotes, code blocks, rules, marks (bold, italic, code, strike, underline, sub/superscript), mentions, emoji and status. A link shows its text and its address as plain text, never as a live link, so the address is not lost. Document text is only ever text content.

**Provenance.** Every requirement lists its text, the fields it affects and its sources. A retrieved source is a numbered button ("Retrieved source 2") that moves focus to the full citation card below (excerpt, source, version and so on); search and document-read citations look the same. An author message is shown inline, with its exact stored text and its kind ("Your answer", "Your comment", "Your revision request"). When a revision replaces an earlier decision, the new proposal cites the replacing message and the earlier proposal keeps citing the earlier one; nothing is carried across.

**When a proposal may be shown as approvable** (`assessApprovability`). The server's `can_approve` flag is necessary but never sufficient. The page says "Eligible for approval" only if all of these hold, and otherwise lists the reasons under "Not approvable":

- the proposal's status is `current` and it is the session's `current_proposal_id`, and the session is `proposal_ready`;
- the assessment is `ready`, with no open question and no blocking reason (a partial or draft proposal is never approvable);
- the ticket version matches the one the proposal reviewed;
- `preview` equals `base` with only `changes` replaced;
- every node in the proposal is one the page can show (otherwise the author could approve content they cannot see);
- the proposal changes something, and every changed field has a requirement behind it;
- every citation can be read, and every cited author message is in the loaded transcript, written by the author, and of kind answer, comment or revision request.

While sources are still loading the page says "Checking the sources…". This ticket does not add the approve button itself: the approval flow is a separate ticket and can reuse `assessApprovability`. The note on the page says that nothing has been approved or saved yet.

**Revision.** "Request a revision" sends the author's exact words (not trimmed or rewritten) with the proposal ID and the session version as a `request_revision` command, through the same single command runner as answers. It does not approve or save anything, and it follows the server's `can_request_revision` flag. The backend writes a new proposal; the page then shows it as current and moves the earlier one under "Earlier proposals, now obsolete" with the backend's status (superseded or invalidated) and an "Obsolete" notice. While the new proposal is being prepared (`analyzing`, no current proposal) the page says so, shows no approval state and offers no further revision.

**Mock scenarios** for these views: `changed_decision` (the contract's proposal-001 with the email decision, then proposal-002 after the author's SMS revision), `document_read_proposal` (a requirement supported by a document-read citation next to a search citation), `rich_text_proposal` (every supported rich-text node, a changed title, a cleared field), `unsupported_proposal` (an embedded media node) and `non_ready_proposal` (a draft under an assessment that is not ready). The mock returns a stored `current` proposal as `superseded` or `invalidated` once the session has moved on, as the backend would.

## Approval, save results and blocked states (FE-06)

**Approving** (`ApprovalControls`). The "Approve and save" section names the ticket and the exact proposal (ID and time) and sends only `{proposal_id, expected_session_version}`; the backend loads the immutable proposal itself. The button is enabled only when `assessApprovability` accepts the proposal, the session is `proposal_ready`, the connection is not uncertain and no command is unresolved. Nothing else sends an approval: answers, comments and revision requests are different commands, and the page says so. Refusals are worded by what was and was not done (`api/errorText.ts`, contexts `approval` and `revocation`): a stale session, a replaced proposal, a proposal the server will not accept (422), a save blocked on the same ticket, an invalid state. After a refusal the page asks the server what changed, and the user may decide again, which is a new command.

**No duplicate commands.** The command goes through the persisted command layer (FE-03), so it has a stable ID: a retry after a lost response, or a refresh, replays the same approval ("checking again repeats the same approval, not a new one"). In addition, `useCommandApi` remembers which session versions already had a command accepted. Once the backend accepted a command based on version N the session has moved past N, so any further command based on N is ignored, and the control is disabled. That closes the gap between the acceptance and the arrival of the new snapshot, where a quick second click would otherwise create a second command.

**Save lifecycle** (`SaveStatus`, `session/saveStatus.ts`). One panel shows the backend's `save` summary and nothing else. Every state has its own title, wording and next step:

| State | Shown as | Next step |
|---|---|---|
| `queued` | Approval recorded; nothing written yet | Revoke, if the server allows |
| `in_progress` | Saving; revoking cannot promise to cancel | Wait |
| `reporting_pending` | Jira confirmed, **not final**; the verified update is labeled "not final yet" | Wait; never save again |
| `succeeded` and session `updated` | **Saved**, final, with the verified ticket key, changed fields and new version | None |
| `failed` | **Not saved**, with the server's message | Re-run the analysis; the old save is never retried |
| `unknown` with `SAVE_OUTCOME_UNKNOWN` | **Outcome unknown**: neither saved nor failed; the session is frozen | Wait for an operator; no retry |
| `unknown` with `RECOVERY_PENDING` | **Recovery in progress**: records are being synchronized; still blocked, not final | Wait |
| `revoked`, `expired` | Nothing was written | A new, explicit approval, if still wanted |
| no save, `EVIDENCE_REFRESH_REQUIRED` | **Evidence needs another look**: not a save problem | Re-run the analysis |

"Saved" appears only when both the save stage is `succeeded` and the session is `updated`. A recovered result is told apart from an ordinary one by remembering, in this tab's `sessionStorage` (identifiers only), that the operation was seen unresolved; a page opened fresh on a recovered session shows the ordinary wording of the server's data. Recovered non-application ("Not saved: recovery verified that nothing was written") has no retry and no approve button; the old proposal is gone, so the way forward is to re-run the analysis, then review a new proposal and approve it. `ProgressPanel` no longer repeats save errors that this panel explains.

**Freezes and guards.** The session owning an unknown or recovery-pending save is described as frozen, and every mutating control is disabled because the server's flags are off; nothing here re-enables them. In another session on the same ticket the backend turns `can_approve` off while the guard exists: the page then says approval is disabled and may be waiting on a save or recovery elsewhere, and re-enables approval only when the server does.

**Revoking.** The button follows `can_revoke`. If the write is already authorized, the server answers `APPROVAL_IN_PROGRESS` and the page says cancelling is not confirmed and must not be assumed; the status keeps showing the save.

**Mock scenarios**: the contract's `refinement` (queued, audit pending, updated), `unknown_outcome`, `recovery_success`, `recovery_not_applied` and `evidence_refresh`, plus `other_session_guard`, `revocation_flow` and `save_in_progress`. The mock refuses to revoke while the save is `in_progress`.

## Mock mode

`npm run dev:mock` needs no running service. It reads the named scenarios in `src/contracts/frontend-agent/examples.json` (`refinement`, `revision`, `conflicting_evidence`, `insufficient_evidence`, `unknown_outcome`, `recovery_success`, `evidence_refresh` and others) and validates every payload before returning it. Choose a scenario with the picker or `?scenario=<name>`, for example `/?scenario=conflicting_evidence`.

- **Next snapshot** steps through the scenario's ordered session snapshots, such as `analyzing`, `awaiting_clarification`, `proposal_ready`, `saving`, `updated`.
- `errors` replays the contract's error responses (401, 503, 429 and the 409 cases) on each load or retry.
- `no_projects` is synthetic: bootstrap succeeds with an empty project list, to exercise the empty state.
- `expired_auth` is synthetic: bootstrap and every other request fail with the contract's 401 response.
- Opening a ticket whose key starts with `MISSING-` returns a 404, as an unknown or inaccessible ticket would. Any session ID other than the scenario's own also returns 404.
- The mock behaves like a durable backend: its snapshot position and the `command_id` receipts it has seen live in `sessionStorage`, so a refresh restores the same session and a replayed `command_id` is answered with `replayed: true` instead of starting a new analysis. A new analysis starts again at the first snapshot (`analyzing`; the ticket appears after **Next snapshot**).
- Scenarios that have only POST or detail fixtures (`revocation`, `author_decision`, `document_read`, `reanalyze`) are not listed, because the shell cannot display them without a session snapshot. Later tickets add them through the commands they implement.
- The mock accepts every session command with durable receipts: a replayed `command_id` returns `replayed: true` even after the version moved on, a changed body returns `COMMAND_CONFLICT`, a stale `expected_session_version` returns `SESSION_VERSION_CONFLICT`, and an action whose flag is false returns `INVALID_STATE`. Its event log is derived from the snapshots (one strictly increasing `session.changed` event per change), its transcript from the scenario's message pages. `dropNextCommandResponse()` simulates a lost response.

## Shell behavior

- **Loading**: a `role="status"` region with `aria-busy`, shown while connecting and while opening a ticket.
- **Empty**: no authorized projects, or no ticket selected yet.
- **Error**: a `role="alert"` panel that takes focus and shows the contract error code, the safe message, and a hint. "Try again" appears only when the error is retryable (or the user can sign in again). `retry_after_seconds` is shown. A response that violates the contract is reported as `CONTRACT_VIOLATION` and is not retryable.
- **Keyboard**: skip link, landmarks, labeled form controls, visible focus ring (`:focus-visible`), reduced-motion support, light and dark themes. The mock scenario controls are ordinary buttons and selects.

## Tests

`npm test` covers:

- every contract fixture validates against its named schema definition, and malformed payloads are rejected;
- the HTTP client: CSRF only on POST, cookie session, no `Authorization` header, `command_id` passed through unchanged, error and contract-violation mapping;
- create-or-resume logic for sessions (as FE-02);
- **reconciliation** (`sync.test.ts`): cursor start, paging, duplicate and shuffled events, foreign events, older snapshots ignored, append-only transcript, failed polls leaving state intact, rejected or backwards cursors falling back to resync, fresh browser;
- **the polling hook**: intervals by state, backoff and `retry_after`, stopping on permanent errors, immediate sync on `online`, no concurrent requests;
- **commands** (`commands.test.ts`): stable IDs for repeated actions, refusal of a different action while one is pending, lost responses with refresh and replay (one save), identical retries, replay after the version moved, kept vs. forgotten outcomes, stale conflicts never resent;
- **assessment views** (`assessment.test.tsx`, `questions.test.ts`, `extraScenarios.test.ts`): all three verdict explanations, missing context vs. open decision, both sides of conflicting documentation, document-read citations, empty and unavailable citations, exact text sent and shown, follow-up and superseded questions, author decisions in comments, disabled actions, validation and refusal feedback, unconfirmed answers, keyboard-only use, and schema validation of every new fixture;
- **proposal review** (`proposal.test.ts`, `proposalReview.test.tsx`): original and replacement per field, cleared and added fields, rich text kept, sources linked to citations and exact author messages, document-read provenance, a changed author decision, revision requests with the exact text, obsolete proposals, and every refusal rule of `assessApprovability` (non-ready, unsupported content, mismatched preview, unreadable or invalid sources);
- **approval and save** (`approval.test.tsx`): the approval names the proposal and sends only its ID and the version, a double click and a lost response create one command, a refresh replays the same one, comments never approve, keyboard use, every refusal wording, approval disabled by flags, non-ready, unsupported content and uncertainty, each lifecycle state (including "audit pending is not saved", unknown outcome, recovery pending, recovered success and non-application, evidence refresh), revocation and its race with an authorized write;
- **components and application**: action flags, uncertainty lock, lost response and refresh replay, stale browser tab, failed/unknown/blocked progress display, ADF rendering, ticket selection, restoration, ownership and expired sign-in.

## Not done yet

Nothing else in the frontend scope is open. There is no text-level diff inside a changed field: the original and the replacement are shown side by side. Those are the next frontend tickets. The Agent service does not exist yet, so live mode has been tested only against a fake `fetch`.
