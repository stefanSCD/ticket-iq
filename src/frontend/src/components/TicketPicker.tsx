import { useId, useState, type FormEvent } from "react";
import type { ProjectOption } from "../api/generated/contract";

export function TicketPicker({
  projects,
  busy,
  error,
  onOpen,
  onEdit,
}: {
  projects: ProjectOption[];
  busy: boolean;
  /** Actionable message for the last attempt, shown next to the field that needs fixing. */
  error: { message: string; hint?: string } | null;
  onOpen: (projectRef: string, ticket: string) => void;
  onEdit: () => void;
}) {
  const [project, setProject] = useState(projects[0]?.project_ref ?? "");
  const [ticket, setTicket] = useState("");
  const ids = { project: useId(), ticket: useId(), error: useId() };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onOpen(project, ticket);
  };

  return (
    <form className="card picker" onSubmit={submit} noValidate>
      <h2>Review a ticket</h2>
      <label htmlFor={ids.project}>Project</label>
      <select
        id={ids.project}
        value={project}
        disabled={busy}
        onChange={(e) => {
          setProject(e.target.value);
          onEdit();
        }}
      >
        {projects.map((p) => (
          <option key={p.project_ref} value={p.project_ref}>
            {p.label}
          </option>
        ))}
      </select>
      <label htmlFor={ids.ticket}>Ticket key</label>
      <input
        id={ids.ticket}
        value={ticket}
        disabled={busy}
        onChange={(e) => {
          setTicket(e.target.value);
          onEdit();
        }}
        placeholder="e.g. TN-123"
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? ids.error : undefined}
      />
      {error && (
        <div id={ids.error} role="alert" className="field-error">
          <p>{error.message}</p>
          {error.hint && <p className="muted">{error.hint}</p>}
        </div>
      )}
      <button type="submit" disabled={busy}>
        {busy ? "Opening…" : "Open ticket"}
      </button>
    </form>
  );
}
