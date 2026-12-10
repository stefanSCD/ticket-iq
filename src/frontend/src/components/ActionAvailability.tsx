import type { Actions } from "../api/generated/contract";

const LABELS: [keyof Actions, string][] = [
  ["can_send_message", "Send an answer or comment"],
  ["can_request_revision", "Request a revision"],
  ["can_approve", "Approve and save"],
  ["can_revoke", "Revoke approval"],
  ["can_reanalyze", "Re-run the analysis"],
];

/**
 * Shows what the server currently allows. The browser never infers permissions from the state
 * or verdict; these flags are computed by the backend from ownership, state and save guards.
 */
export function ActionAvailability({ actions }: { actions: Actions }) {
  return (
    <section aria-labelledby="actions-heading" className="card">
      <h2 id="actions-heading">Available actions</h2>
      <ul className="actions">
        {LABELS.map(([key, label]) => (
          <li key={key} data-allowed={actions[key]}>
            {label}: <strong>{actions[key] ? "available" : "not available now"}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
