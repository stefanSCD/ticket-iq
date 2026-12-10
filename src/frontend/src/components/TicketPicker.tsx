import { useId, useState, type FormEvent } from "react";
import type { ProjectOption } from "../api/generated/contract";

export function TicketPicker({
  projects,
  busy,
  onOpen,
}: {
  projects: ProjectOption[];
  busy: boolean;
  onOpen: (projectRef: string, ticket: string) => void;
}) {
  const [project, setProject] = useState(projects[0]?.project_ref ?? "");
  const [ticket, setTicket] = useState("");
  const ids = { project: useId(), ticket: useId() };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ticket.trim()) onOpen(project, ticket.trim());
  };

  return (
    <form className="card picker" onSubmit={submit}>
      <h2>Review a ticket</h2>
      <label htmlFor={ids.project}>Project</label>
      <select id={ids.project} value={project} onChange={(e) => setProject(e.target.value)}>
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
        onChange={(e) => setTicket(e.target.value)}
        placeholder="e.g. TN-123"
        autoComplete="off"
        required
      />
      <button type="submit" disabled={busy || !ticket.trim()}>
        {busy ? "Opening…" : "Open ticket"}
      </button>
    </form>
  );
}
