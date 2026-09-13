"use client";

import { useEffect, useRef, useState } from "react";
import { prepareFile } from "@/lib/inbox/upload";

// Writing a message, with the three things you can hang off it: a photo, a
// document, and a record already in this app.
//
// The record picker is the reason this exists. "The drawer is short" and
// "here is the shift that says the drawer is short $42.15" are different
// messages — the first starts an argument, the second starts a fix.

export interface RecordRef {
  kind: string;
  id: string;
  label: string;
}

interface KindDef {
  kind: string;
  label: string;
  blurb: string;
}

export function Composer({
  placeholder,
  sendLabel,
  onSend,
  onToast,
  disabled,
}: {
  placeholder: string;
  sendLabel: string;
  /** Create the message, then return its id so files can be posted to it. */
  onSend: (body: string, records: RecordRef[], hasFiles: boolean) => Promise<string | null>;
  onToast: (m: string) => void;
  disabled?: boolean;
}) {
  const [body, setBody] = useState("");
  const [records, setRecords] = useState<RecordRef[]>([]);
  const [files, setFiles] = useState<{ name: string; mimeType: string; dataBase64: string; bytes: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function addFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    for (const f of Array.from(list)) {
      const prepared = await prepareFile(f);
      if ("error" in prepared) {
        onToast(prepared.error);
        continue;
      }
      setFiles((cur) => (cur.length >= 8 ? cur : [...cur, prepared.file]));
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  async function send() {
    if (!body.trim() && records.length === 0 && files.length === 0) {
      onToast("Write something, or attach something");
      return;
    }
    setBusy(true);
    try {
      const messageId = await onSend(body.trim(), records, files.length > 0);
      if (!messageId) return;

      // Files go up one at a time: base64 inflates a payload by a third and
      // the platform caps a request at a few megabytes, so a batch of photos
      // would be rejected at the edge before any of our code could say why.
      let failed = 0;
      for (const f of files) {
        const res = await fetch(`/api/inbox/messages/${messageId}/files`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(f),
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          onToast(d.error || `${f.name} didn't upload`);
          failed++;
        }
      }
      // The message is already sent either way — saying so stops someone
      // retyping it because one photo failed.
      if (failed > 0) onToast(`Message sent, but ${failed} attachment${failed === 1 ? "" : "s"} didn't upload`);

      setBody("");
      setRecords([]);
      setFiles([]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="composer">
      <textarea
        rows={3}
        value={body}
        placeholder={placeholder}
        disabled={disabled || busy}
        onChange={(e) => setBody(e.target.value)}
      />

      {(records.length > 0 || files.length > 0) && (
        <div className="composer-chips">
          {records.map((r) => (
            <span key={r.kind + r.id} className="chip chip-record">
              {r.label}
              <button onClick={() => setRecords((c) => c.filter((x) => x.id !== r.id || x.kind !== r.kind))} aria-label="Remove">
                &#10005;
              </button>
            </span>
          ))}
          {files.map((f, i) => (
            <span key={f.name + i} className="chip chip-file">
              {f.name} · {(f.bytes / 1000).toFixed(0)} KB
              <button onClick={() => setFiles((c) => c.filter((_, j) => j !== i))} aria-label="Remove">
                &#10005;
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="composer-bar">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/*,application/pdf,text/csv,text/plain"
          style={{ display: "none" }}
          onChange={(e) => void addFiles(e.target.files)}
        />
        <button className="btn btn-ghost btn-sm" disabled={disabled || busy} onClick={() => fileRef.current?.click()}>
          &#128206; Photo or file
        </button>
        <button className="btn btn-ghost btn-sm" disabled={disabled || busy} onClick={() => setPicking(true)}>
          &#128202; Attach a record
        </button>
        <button className="btn btn-primary btn-sm" disabled={disabled || busy} onClick={send}>
          {busy ? "Sending…" : sendLabel}
        </button>
      </div>

      {picking && (
        <RecordPicker
          onClose={() => setPicking(false)}
          onPick={(r) => {
            setRecords((c) => (c.some((x) => x.kind === r.kind && x.id === r.id) ? c : [...c, r]));
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

function RecordPicker({ onClose, onPick }: { onClose: () => void; onPick: (r: RecordRef) => void }) {
  const [kinds, setKinds] = useState<KindDef[]>([]);
  const [kind, setKind] = useState<string | null>(null);
  const [items, setItems] = useState<{ id: string; label: string; sub: string }[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/inbox/attachables")
      .then((r) => r.json())
      .then((d) => setKinds(d.kinds ?? []))
      .catch(() => setKinds([]));
  }, []);

  useEffect(() => {
    if (!kind) return;
    setLoading(true);
    fetch(`/api/inbox/attachables?kind=${encodeURIComponent(kind)}`)
      .then((r) => r.json())
      .then((d) => setItems(d.items ?? []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [kind]);

  const kindLabel = kinds.find((k) => k.kind === kind)?.label ?? "";

  return (
    <div className="record-picker">
      <div className="record-picker-head">
        <strong>{kind ? kindLabel : "What do you want to attach?"}</strong>
        <button className="close-x" onClick={kind ? () => setKind(null) : onClose}>
          {kind ? "Back" : "✕"}
        </button>
      </div>

      {!kind ? (
        <ul className="row-list">
          {kinds.map((k) => (
            <li key={k.kind} className="row-item" style={{ cursor: "pointer" }} onClick={() => setKind(k.kind)}>
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">{k.label}</span>
                </span>
              </div>
              <div className="row-sub">{k.blurb}</div>
            </li>
          ))}
          {/* Said plainly, because it is the one thing a clerk will look for
              and not find. */}
          <li className="row-item">
            <div className="row-sub">
              A register void has no record of its own anywhere in this app. Attach the <strong>shift</strong> it
              happened on — that carries the over/short and the payouts — and a photo of the slip.
            </div>
          </li>
        </ul>
      ) : loading ? (
        <div className="empty-state">
          <p>Loading…</p>
        </div>
      ) : items.length === 0 ? (
        <div className="empty-state">
          <p>Nothing recorded yet of that kind.</p>
        </div>
      ) : (
        <ul className="row-list">
          {items.map((i) => (
            <li
              key={i.id}
              className="row-item"
              style={{ cursor: "pointer" }}
              onClick={() => onPick({ kind, id: i.id, label: `${kindLabel} · ${i.label}` })}
            >
              <div className="row-top">
                <span className="row-game">
                  <span className="gname">{i.label}</span>
                </span>
              </div>
              <div className="row-sub">{i.sub}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
