import type { AgentClient } from "../api/client";
import { describeError } from "../api/errorText";
import type { Citation } from "../api/generated/contract";
import { useCitation } from "../session/useCitation";

/** Only http(s) links from the stored record are offered; anything else is shown as plain text. */
function safeUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

const TEMPORAL: Record<Citation["temporal_status"], string> = {
  verified: "Verified as available at the ticket's snapshot time.",
  unknown: "Availability at the ticket's snapshot time could not be established.",
  not_checked: "Not checked against the ticket's snapshot time.",
};

function SourceFacts({ citation }: { citation: Citation }) {
  const { source, metadata } = citation;
  const id = source.kind === "document" ? source.doc_id : source.ticket_id;
  const url = safeUrl(metadata.url);
  return (
    <dl className="facts evidence-facts">
      <dt>Source</dt>
      <dd>
        {source.kind === "document" ? "Document" : "Completed ticket"} <span className="code">{id}</span>
      </dd>
      <dt>Version</dt>
      <dd className="code">{source.source_version}</dd>
      {metadata.document_type && (
        <>
          <dt>Type</dt>
          <dd>{metadata.document_type}</dd>
        </>
      )}
      {metadata.status && (
        <>
          <dt>Source status</dt>
          <dd>{metadata.status}</dd>
        </>
      )}
      {metadata.source_path && (
        <>
          <dt>Path</dt>
          <dd className="code">{metadata.source_path}</dd>
        </>
      )}
      <dt>Excerpt position</dt>
      <dd>
        characters {citation.span.start} to {citation.span.end}
      </dd>
      <dt>Availability</dt>
      <dd>
        {TEMPORAL[citation.temporal_status]}
        {!metadata.availability.complete && " Availability information is incomplete."}
      </dd>
      <dt>Index</dt>
      <dd className="code">
        {citation.index_revision} · {citation.retrieval_profile_id}
      </dd>
      {url && (
        <>
          <dt>Link</dt>
          <dd>
            <a href={url} target="_blank" rel="noreferrer noopener">
              Open the original source <span className="visually-hidden">(opens in a new tab)</span>
            </a>
          </dd>
        </>
      )}
    </dl>
  );
}

/**
 * One stored piece of evidence: the exact excerpt and where it came from. The record is what the
 * agent used for this assessment, not a claim that the live source is unchanged. Search hits and
 * document-read citations look the same, as they do to the backend.
 */
export function CitationCard({ client, sessionId, citationId, label }: { client: AgentClient; sessionId: string; citationId: string; label?: string }) {
  const { state, retry } = useCitation(client, sessionId, citationId);

  if (state.status === "loading") {
    return (
      <div className="evidence" role="status" aria-busy="true">
        <p className="muted">Loading the cited source…</p>
      </div>
    );
  }
  if (state.status === "unavailable") {
    return (
      <div className="evidence evidence-unavailable">
        <p>
          <strong>{label ? `${label}: ` : ""}Source unavailable.</strong> The stored evidence for this citation is no longer available to you. It is not shown, and nothing here
          confirms what the original source says.
        </p>
      </div>
    );
  }
  if (state.status === "error") {
    const text = describeError(state.error, "general");
    return (
      <div className="evidence evidence-unavailable" role="alert">
        <p>
          <strong>Could not load this source.</strong> {text.message} {text.hint}
        </p>
        <button type="button" onClick={retry}>
          Try loading it again
        </button>
      </div>
    );
  }

  const { citation } = state;
  const title = citation.metadata.title;
  return (
    <figure className="evidence" aria-label={`${label ? `${label}: ` : ""}${title}`}>
      <figcaption>
        {label && <span className="badge">{label}</span>} <strong>{title}</strong>
      </figcaption>
      <blockquote className="excerpt">{citation.excerpt}</blockquote>
      <SourceFacts citation={citation} />
    </figure>
  );
}

/**
 * The evidence behind one question or the whole assessment. Two or more sources on a conflicting
 * question are shown side by side and labeled as disagreeing; an empty list says so plainly, and
 * does not claim the decision is documented nowhere.
 */
export function EvidenceGroup({
  client,
  sessionId,
  citationIds,
  conflicting = false,
  emptyText,
}: {
  client: AgentClient;
  sessionId: string;
  citationIds: string[];
  conflicting?: boolean;
  emptyText?: string;
}) {
  if (citationIds.length === 0) {
    return (
      <p className="muted evidence-empty">
        {emptyText ?? "No documentary evidence is linked to this. That does not prove the answer is undocumented everywhere; it means nothing the agent found supports or contradicts it."}
      </p>
    );
  }
  const sideBySide = conflicting && citationIds.length > 1;
  return (
    <div className={sideBySide ? "evidence-group evidence-conflict" : "evidence-group"}>
      {sideBySide && (
        <p className="conflict-note" role="note">
          <strong>These sources disagree.</strong> Both are shown so you can decide which one governs.
        </p>
      )}
      <div className={sideBySide ? "evidence-sides" : undefined}>
        {citationIds.map((id, i) => (
          <CitationCard key={id} client={client} sessionId={sessionId} citationId={id} label={sideBySide ? `Source ${i + 1} of ${citationIds.length}` : undefined} />
        ))}
      </div>
    </div>
  );
}
