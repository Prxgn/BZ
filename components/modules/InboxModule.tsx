"use client";

import { useCallback, useEffect, useState } from "react";
import { Composer, type RecordRef } from "./inbox/Composer";
import { ThreadView } from "./inbox/Thread";
import { todayStr } from "@/lib/lottery/logic";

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

  /* Overdue, today, and the rest — because "due 2026-12-20" and "due
     2026-12-25" look identical in a list and one of them is late. The
     date is the only thing on this screen that is urgent, so it is the
     only thing allowed to use colour. */
  const today = todayStr();
  const urgency = (t: Task): "late" | "today" | "soon" | "none" =>
    !t.dueDate ? "none" : t.dueDate < today ? "late" : t.dueDate === today ? "today" : "soon";
  const RANK = { late: 0, today: 1, soon: 2, none: 3 } as const;
  const sorted = [...open].sort((a, b) => {
    const d = RANK[urgency(a)] - RANK[urgency(b)];
    return d !== 0 ? d : (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  });
  const late = sorted.filter((t) => urgency(t) === "late").length;

  const dueWord = (t: Task) => {
    const u = urgency(t);
    if (u === "none") return null;
    if (u === "late") return "overdue";
    if (u === "today") return "today";
    const days = Math.round((Date.parse(t.dueDate!) - Date.parse(today)) / 86_400_000);
    return days === 1 ? "tomorrow" : `in ${days} days`;
  };

  return (
    <div className="ec">
      {/* One line instead of two counting tiles. What a person coming on
          shift wants to know is whether anything is waiting, and two
          large boxes containing the numbers 4 and 0 was a lot of screen
          to say so. */}
      <div className="ec-head">
        <span className="ec-sum">
          <strong>{open.length === 0 ? "Nothing" : open.length}</strong>
          {open.length === 1 ? " thing to do" : " things to do"}
          {late > 0 && <span className="ec-late">{late} overdue</span>}
        </span>
        <span className="ec-sum">
          <strong>{data.unreadTotal || "No"}</strong>
          {data.unreadTotal === 1 ? " unread message" : " unread messages"}
        </span>
      </div>

      <div className="ec-cols">
        <section className="ec-col">
          <div className="ec-colhead">
            <h3>To do</h3>
            {isOwner && !addingTask && (
              <button className="btn btn-sm btn-ghost" onClick={() => setAddingTask(true)}>
                + Task
              </button>
            )}
          </div>

          {isOwner && addingTask && (
            <div className="ec-compose">
              <div className="form-field">
                <label htmlFor="t-title">What needs doing</label>
                <input id="t-title" value={taskTitle} autoFocus onChange={(e) => setTaskTitle(e.target.value)} placeholder="Count the $5 slot" />
              </div>
              <div className="form-field">
                <label htmlFor="t-detail">Detail (optional)</label>
                <textarea id="t-detail" rows={2} value={taskDetail} onChange={(e) => setTaskDetail(e.target.value)} />
              </div>
              <div className="field-grid">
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
              </div>
              <div className="ec-compose-do">
                <button className="btn btn-gold btn-sm" onClick={createTask}>
                  Add task
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setAddingTask(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {sorted.length === 0 ? (
            <p className="ec-empty">Nothing outstanding. </p>
          ) : (
            <ul className="ec-list">
              {sorted.map((t) => (
                <li key={t.id} className={`ec-task u-${urgency(t)}`}>
                  {/* The whole row is the thing; ticking it off is a tick,
                      not a button that looks like Save. */}
                  <button
                    className="ec-tick"
                    title="Mark it done"
                    aria-label={`Mark "${t.title}" done`}
                    onClick={() => setTaskStatus(t.id, "DONE")}
                  >
                    <span aria-hidden>✓</span>
                  </button>
                  <span className="ec-task-body">
                    <span className="ec-task-top">
                      <span className="ec-task-title">{t.title}</span>
                      {dueWord(t) && <span className={`ec-due u-${urgency(t)}`}>{dueWord(t)}</span>}
                    </span>
                    {t.detail && <span className="ec-task-detail">{t.detail}</span>}
                    <span className="ec-task-meta">
                      {t.assignedTo ? t.assignedTo.email : "anyone on shift"}
                      {t.createdBy ? ` · asked by ${t.createdBy}` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ec-col">
          <div className="ec-colhead">
            <h3>{isOwner ? "Conversations" : "Management"}</h3>
            {!starting && (
              <button className="btn btn-sm btn-ghost" onClick={() => setStarting(true)}>
                + Message
              </button>
            )}
          </div>

          {starting && (
            <div className="ec-compose">
              <div className="form-field">
                <label htmlFor="th-subject">Subject</label>
                <input
                  id="th-subject"
                  value={subject}
                  autoFocus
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
              <Composer placeholder="What's happened?" sendLabel="Send" onSend={startThread} onToast={onToast} />
              <div className="ec-compose-do">
                <button className="btn btn-ghost btn-sm" onClick={() => setStarting(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {data.threads.length === 0 ? (
            <p className="ec-empty">
              {isOwner
                ? "Nothing yet. Start one to ask somebody about something."
                : "Nothing yet. Start one if something needs flagging \u2014 you can attach a photo, or the record itself."}
            </p>
          ) : (
            <ul className="ec-list">
              {data.threads.map((t) => (
                <li key={t.id}>
                  <button className={`ec-thread${t.unread > 0 ? " unread" : ""}`} onClick={() => setOpenThread(t.id)}>
                    <span className="ec-dot" aria-hidden />
                    <span className="ec-thread-body">
                      <span className="ec-thread-top">
                        <span className="ec-thread-subject">{t.subject}</span>
                        <span className="ec-when">{whenShort(t.lastMessageAt)}</span>
                      </span>
                      <span className="ec-thread-preview">
                        {t.preview ? (
                          <>
                            <span className="ec-who">{t.preview.author}</span>
                            {t.preview.body || "sent an attachment"}
                            {t.preview.attachments > 0 && (
                              <span className="ec-clip"> \u00b7 {t.preview.attachments} attached</span>
                            )}
                          </>
                        ) : (
                          "No messages yet"
                        )}
                      </span>
                      {isOwner && t.staff && <span className="ec-task-meta">with {t.staff.email}</span>}
                    </span>
                    {t.closed && <span className="ec-closed">closed</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** A date in the words somebody would say out loud. */
function whenShort(iso: string): string {
  const then = new Date(iso);
  const mins = Math.round((Date.now() - then.getTime()) / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
  const days = Math.round(mins / (60 * 24));
  if (days < 7) return `${days}d`;
  return then.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
