import { useEffect, useId, useState } from "react";
import { describeError } from "../api/errorText";
import { codePoints, MAX_MESSAGE_CODE_POINTS, messageProblem } from "../session/questions";
import type { CommandState } from "../session/useCommand";
import type { CommandDraft } from "../session/commands";

/**
 * The session's single command runner, shared by every control on the page. Only one command per
 * session can be unresolved, so the forms and buttons must agree on its state. `origin` names the
 * control that started it (null after a refresh, when only the shared status area knows about it).
 */
export interface CommandApi {
  state: CommandState;
  run: (originKey: string, draft: CommandDraft) => Promise<void>;
  retry: () => Promise<void>;
  pending: boolean;
  origin: string | null;
  /** A command based on this session version was already accepted, so the session has moved on. */
  alreadyAccepted: (version: number) => boolean;
}

/**
 * A text box that sends the author's words exactly as typed (no trimming or rewriting), as either
 * an answer to one question or a free comment. The draft stays until the backend accepts it, so a
 * refused or stale attempt never loses what was written. Everything is disabled, with a visible
 * reason, when the backend's `can_send_message` flag is off, a command is unconfirmed, or the
 * connection is uncertain.
 */
export function MessageForm({
  originKey,
  sessionVersion,
  label,
  help,
  submitLabel,
  makeDraft,
  command,
  allowed,
  blockedReason,
  uncertain,
}: {
  originKey: string;
  /** The session version the form's command would be based on. */
  sessionVersion?: number;
  label: string;
  help?: string;
  submitLabel: string;
  makeDraft: (text: string) => CommandDraft;
  command: CommandApi;
  allowed: boolean;
  blockedReason: string;
  uncertain: boolean;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);

  const mine = command.origin === originKey;
  const status = command.state.status;

  // The draft is cleared only once the backend has accepted this form's message.
  useEffect(() => {
    if (mine && status === "accepted") {
      setText("");
      setTouched(false);
    }
  }, [mine, status]);

  const problem = messageProblem(text);
  const disabled = !allowed || uncertain || command.pending || (sessionVersion !== undefined && command.alreadyAccepted(sessionVersion));
  const reason = !allowed
    ? blockedReason
    : uncertain
      ? "Sending is paused until the connection to the server is back."
      : command.pending
        ? "Waiting for an earlier action to be confirmed."
        : null;
  const count = codePoints(text);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (problem || disabled) return;
    await command.run(originKey, makeDraft(text));
  }

  const rejected = mine && command.state.status === "rejected" ? command.state : null;
  const unconfirmed = mine && command.state.status === "unconfirmed";

  return (
    <form className="message-form" onSubmit={submit} noValidate>
      <label htmlFor={id}>{label}</label>
      {help && (
        <p id={`${id}-help`} className="muted">
          {help}
        </p>
      )}
      <textarea
        id={id}
        value={text}
        rows={4}
        disabled={disabled}
        aria-invalid={touched && !!problem}
        aria-describedby={[help ? `${id}-help` : "", reason ? `${id}-reason` : "", touched && problem ? `${id}-problem` : "", `${id}-count`].filter(Boolean).join(" ")}
        onChange={(e) => setText(e.target.value)}
      />
      <p id={`${id}-count`} className={count > MAX_MESSAGE_CODE_POINTS ? "field-error" : "muted"}>
        {count.toLocaleString("en")} of {MAX_MESSAGE_CODE_POINTS.toLocaleString("en")} characters
      </p>
      {touched && problem && (
        <p id={`${id}-problem`} className="field-error" role="alert">
          {problem}
        </p>
      )}
      {reason && (
        <p id={`${id}-reason`} className="muted">
          {reason}
        </p>
      )}
      <button type="submit" disabled={disabled}>
        {submitLabel}
      </button>
      {mine && status === "sending" && <p role="status">Sending…</p>}
      {unconfirmed && (
        <p role="alert">
          We could not confirm that your message reached the server. It will not be recorded twice.{" "}
          <button type="button" onClick={() => void command.retry()}>
            Check again
          </button>
        </p>
      )}
      {rejected && (
        <p role="alert" className="field-error">
          {describeError(rejected.error, "general").message} {describeError(rejected.error, "general").hint} Your text is still here.
        </p>
      )}
    </form>
  );
}
