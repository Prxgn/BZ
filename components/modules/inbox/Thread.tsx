"use client";

import { useCallback, useEffect, useState } from "react";
import { Composer, type RecordRef } from "./Composer";

interface RecordSnapshot {
  kind: string;
  label: string;
  lines: [string, string][];
}

interface Attachment {
  id: string;
  kind: "IMAGE" | "FILE" | "RECORD";
  name: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  recordKind: string | null;
  recordId: string | null;
  record: RecordSnapshot | null;
}

interface Msg {
  id: string;
  body: string;
  createdAt: string;
  mine: boolean;
  author: { id: string; email: string } | null;
  attachments: Attachment[];
}

interface ThreadDetail {
  id: string;
  subject: string;
  closed: boolean;
  staff: { id: string; email: string } | null;
  createdBy: { email: string } | null;
  task: { id: string; title: string; status: string } | null;
  messages: Msg[];
}

export function ThreadView({
  threadId,
  isOwner,
  onToast,
  onBack,
  onChanged,
}: {
  threadId: string;
  isOwner: boolean;
  onToast: (m: string) => void;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [thread, setThread] = useState<ThreadDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (markRead: boolean) => {
      const res = await fetch(`/api/inbox/threads/${threadId}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        onToast(d.error || "Couldn't open that conversation");
        setLoading(false);
        return;
      }
      setThread(await res.json());
      setLoading(false);
      // Marking read is a side effect of actually opening it, not a button.
      // Anything else and unread counts drift from what people have seen.
      if (markRead) {
        await fetch(`/api/inbox/threads/${threadId}/read`, { method: "POST" }).catch(() => {});
        onChanged();
      }
    },
    [threadId, onToast, onChanged]
  );

  useEffect(() => {
    setLoading(true);
    void load(true);
  }, [load]);

  async function send(body: string, records: RecordRef[], hasFiles: boolean): Promise<string | null> {
    const res = await fetch(`/api/inbox/threads/${threadId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body, records: records.map((r) => ({ kind: r.kind, id: r.id })), willAttachFile: hasFiles }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(d.error || "That didn't send");
      return null;
    }
    await load(false);
    onChanged();
    return d.id ?? null;
  }

  if (loading) return <div className="card"><div className="card-body"><p>Loading…</p></div></div>;
  if (!thread) return null;

  return (
    <div className="card">
      <div className="card-head">
        <h3>{thread.subject}</h3>
        <button className="btn btn-ghost btn-sm" onClick={onBack}>
          Back
        </button>
      </div>
      <div className="card-body">
        <p className="helper-inline">
          {thread.staff ? `With ${thread.staff.email}` : "With management"}
          {thread.createdBy ? ` · started by ${thread.createdBy.email}` : ""}
          {thread.task ? ` · about "${thread.task.title}"` : ""}
          {thread.closed ? " · closed" : ""}
        </p>

        <div className="msg-list">
          {thread.messages.map((m) => (
            <div key={m.id} className={`msg${m.mine ? " msg-mine" : ""}`}>
              <div className="msg-head">
                <strong>{m.mine ? "You" : m.author?.email ?? "someone"}</strong>
                <span>{new Date(m.createdAt).toLocaleString()}</span>
              </div>
              {m.body && <p className="msg-body">{m.body}</p>}
              {m.attachments.map((a) => (
                <AttachmentView key={a.id} att={a} />
              ))}
            </div>
          ))}
        </div>

        {thread.closed ? (
          <p className="helper-inline">This conversation is closed.</p>
        ) : (
          <Composer placeholder="Write a reply…" sendLabel="Send" onSend={send} onToast={onToast} />
        )}

        {isOwner && (
          <div style={{ marginTop: 10 }}>
            <button
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                const res = await fetch(`/api/inbox/threads/${threadId}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ closed: !thread.closed }),
                });
                if (!res.ok) {
                  const d = await res.json().catch(() => ({}));
                  onToast(d.error || "Couldn't change that");
                  return;
                }
                onToast(thread.closed ? "Reopened" : "Closed");
                await load(false);
                onChanged();
              }}
            >
              {thread.closed ? "Reopen" : "Close conversation"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function AttachmentView({ att }: { att: Attachment }) {
  if (att.kind === "RECORD") {
    const rec = att.record;
    if (!rec) {
      // The snapshot is what makes this honest. If it's somehow gone, say so
      // rather than rendering an empty box.
      return <div className="att att-record"><div className="att-title">A record that can no longer be read</div></div>;
    }
    return (
      <div className="att att-record">
        <div className="att-title">{rec.label}</div>
        <table className="att-table">
          <tbody>
            {rec.lines.map(([k, v]) => (
              <tr key={k}>
                <th>{k}</th>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="att-note">As it read when this was sent.</div>
      </div>
    );
  }

  const href = `/api/inbox/attachments/${att.id}`;
  if (att.kind === "IMAGE") {
    return (
      <a className="att att-image" href={href} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={href} alt={att.name || "attachment"} loading="lazy" />
        <span className="att-note">{att.name}</span>
      </a>
    );
  }
  return (
    <a className="att att-file" href={href} target="_blank" rel="noreferrer">
      <span className="att-title">&#128196; {att.name}</span>
      <span className="att-note">{att.sizeBytes ? `${(att.sizeBytes / 1000).toFixed(0)} KB` : ""}</span>
    </a>
  );
}
