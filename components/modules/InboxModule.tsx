"use client";

import { useCallback, useEffect, useState } from "react";
import { Composer, type RecordRef } from "./inbox/Composer";
import { ThreadView } from "./inbox/Thread";

// The employee's side of the app.
//
// A clerk could previously see the lottery and nothing else: no way to be told
// what to do, and no way to raise anything. Both directions happened by phone,
// which leaves no record of who was asked what — or of what the drawer
// actually said when somebody says it was short.
//
// Tasks first, then conversations, because that is the order the questions
// arrive in when you come on shift.

interface Task {
  id: string;
  title: string;
  detail: string;
  dueDate: string | null;
  status: "OPEN" | "DONE" | "CANCELLED";
  assignedTo: { id: string; email: string } | null;
  createdBy: string | null;
  createdAt: string;
}

interface ThreadRow {
  id: string;
  subject: string;
  closed: boolean;
  taskId: string | null;
  staff: { id: string; email: string } | null;
  lastMessageAt: string;
  unread: number;
  preview: { body: string; author: string; attachments: number; at: string } | null;
}

interface InboxData {
  you: { id: string; role: "OWNER" | "CLERK" };
  tasks: Task[];
  threads: ThreadRow[];
  unreadTotal: number;
  openTaskCount: number;
}

export function InboxModule({ onToast, onCountsChanged }: { onToast: (m: string) => void; onCountsChanged?: () => void }) {
  const [data, setData] = useState<InboxData | null>(null);
  const [loading, setLoading] = useState(true);
  const [openThread, setOpenThread] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [subject, setSubject] = useState("");
  const [staff, setStaff] = useState<{ id: string; email: string; role?: string }[]>([]);
  const [toStaff, setToStaff] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDetail, setTaskDetail] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [taskFor, setTaskFor] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/inbox");
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      onToast(d.error || "Couldn't load your inbox");
      setLoading(false);
      return;
    }
    setData(await res.json());
    setLoading(false);
    onCountsChanged?.();
  }, [onToast, onCountsChanged]);

  useEffect(() => {
    void load();
    fetch("/api/inbox/staff")
      .then((r) => r.json())
      .then((d) => setStaff(d.staff ?? []))
      .catch(() => setStaff([]));
  }, [load]);

  const isOwner = data?.you.role === "OWNER";

  async function setTaskStatus(id: string, status: Task["status"]) {
    const res = await fetch(`/api/inbox/tasks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      onToast(d.error || "Couldn't update that");
      return;
    }
    onToast(status === "DONE" ? "Marked done" : "Reopened");
    await load();
  }

  async function createTask() {
    if (!taskTitle.trim()) {
      onToast("Give the task a title");
      return;
    }
    const res = await fetch("/api/inbox/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: taskTitle,
        detail: taskDetail,
        dueDate: taskDue || null,
        assignedToId: taskFor || null,
      }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      onToast(d.error || "Couldn't add that");
      return;
    }
    onToast("Task added");
    setTaskTitle("");
    setTaskDetail("");
    setTaskDue("");
    setTaskFor("");
    setAddingTask(false);
    await load();
  }

  async function startThread(body: string, records: RecordRef[], hasFiles: boolean): Promise<string | null> {
    if (!subject.trim()) {
      onToast("Give it a subject");
      return null;
    }
    const res = await fetch("/api/inbox/threads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject,
        body,
        staffId: toStaff || undefined,
        records: records.map((r) => ({ kind: r.kind, id: r.id })),
        willAttachFile: hasFiles,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast(d.error || "That didn't send");
      return null;
    }
    onToast("Sent");
    setSubject("");
    setToStaff("");
    setStarting(false);
    await load();
    return d.messageId ?? null;
  }

  if (loading) {
    return (
      <div className="card">
        <div className="card-body">
          <p>Loading…</p>
        </div>
      </div>
    );
  }
  if (!data) return null;

  if (openThread) {
    return (
      <ThreadView
        threadId={openThread}
        isOwner={!!isOwner}
        onToast={onToast}
        onBack={() => setOpenThread(null)}
        onChanged={load}
      />
    );
  }

  const open = data.tasks.filter((t) => t.status === "OPEN");

  return (
    <>
      <div className="tiles">
        <div className={`tile${open.length ? " hero" : ""}`}>
          <div className="lbl">Things to do</div>
          <div className="val">{open.length}</div>
        </div>
        <div className={`tile${data.unreadTotal ? " hero" : ""}`}>
          <div className="lbl">Unread messages</div>
          <div className="val">{data.unreadTotal}</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Tasks</h3>
          <span className="row-value">{open.length} open</span>
        </div>
        <div className="card-body">
          {open.length === 0 && <p className="helper-inline">Nothing outstanding.</p>}
          <ul className="row-list">
            {open.map((t) => (
              <li key={t.id} className="row-item task-row">
                <div className="row-top">
                  <span className="row-game">
                    <span className="gname">{t.title}</span>
                    {t.dueDate && <span className="chip chip-due">due {t.dueDate}</span>}
                  </span>
                  <button className="btn btn-primary btn-sm" onClick={() => setTaskStatus(t.id, "DONE")}>
                    Mark done
                  </button>
                </div>
                {t.detail && <div className="row-sub">{t.detail}</div>}
                <div className="row-sub task-meta">
                  {t.assignedTo ? `For ${t.assignedTo.email}` : "Anyone"}
                  {t.createdBy ? ` · from ${t.createdBy}` : ""}
                </div>
              </li>
            ))}
          </ul>

          {isOwner &&
            (addingTask ? (
              <div className="staff-form">
                <div className="form-field">
                  <label htmlFor="t-title">What needs doing</label>
                  <input id="t-title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="Count the $5 slot" />
                </div>
                <div className="form-field">
                  <label htmlFor="t-detail">Detail (optional)</label>
                  <textarea id="t-detail" rows={2} value={taskDetail} onChange={(e) => setTaskDetail(e.target.value)} />
                </div>
                <div className="form-field">
                  <label htmlFor="t-due">Due (optional)</label>
                  <input id="t-due" type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
                </div>
                <div className="form-field">
                  <label htmlFor="t-for">For</label>
                  <select id="t-for" value={taskFor} onChange={(e) => setTaskFor(e.target.value)}>
                    <option value="">Anyone on shift</option>
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.email}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="staff-form-actions">
                  <button className="btn btn-ghost" onClick={() => setAddingTask(false)}>
                    Cancel
                  </button>
                  <button className="btn btn-primary btn-block" onClick={createTask}>
                    Add task
                  </button>
                </div>
              </div>
            ) : (
              <button className="btn btn-gold btn-block" onClick={() => setAddingTask(true)}>
                + Add a task
              </button>
            ))}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>{isOwner ? "Conversations" : "Messages with management"}</h3>
          <span className="row-value">{data.threads.length}</span>
        </div>
        <div className="card-body">
          {data.threads.length === 0 && (
            <p className="helper-inline">
              {isOwner
                ? "Nothing yet. Start one to ask an employee about something."
                : "Nothing yet. Start one if something needs flagging — you can attach a photo or the actual record."}
            </p>
          )}
          <ul className="row-list">
            {data.threads.map((t) => (
              <li key={t.id} className="row-item" style={{ cursor: "pointer" }} onClick={() => setOpenThread(t.id)}>
                <div className="row-top">
                  <span className="row-game">
                    {t.unread > 0 && <span className="chip chip-unread">{t.unread}</span>}
                    <span className="gname">{t.subject}</span>
                    {t.closed && <span className="chip">closed</span>}
                  </span>
                  <span className="row-value">{new Date(t.lastMessageAt).toLocaleDateString()}</span>
                </div>
                <div className="row-sub">
                  {t.preview
                    ? `${t.preview.author}: ${t.preview.body || "(attachment only)"}${
                        t.preview.attachments ? ` · ${t.preview.attachments} attached` : ""
                      }`
                    : "No messages yet"}
                  {isOwner && t.staff ? ` · with ${t.staff.email}` : ""}
                </div>
              </li>
            ))}
          </ul>

          {starting ? (
            <div className="staff-form">
              <div className="form-field">
                <label htmlFor="th-subject">Subject</label>
                <input
                  id="th-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={isOwner ? "About last night's drawer" : "Drawer was short last night"}
                />
              </div>
              {isOwner && (
                <div className="form-field">
                  <label htmlFor="th-staff">With</label>
                  <select id="th-staff" value={toStaff} onChange={(e) => setToStaff(e.target.value)}>
                    <option value="">Pick a person</option>
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <Composer
                placeholder="What's happened?"
                sendLabel="Send"
                onSend={startThread}
                onToast={onToast}
              />
              <button className="btn btn-ghost btn-sm" onClick={() => setStarting(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button className="btn btn-gold btn-block" onClick={() => setStarting(true)}>
              + Start a conversation
            </button>
          )}
        </div>
      </div>
    </>
  );
}
