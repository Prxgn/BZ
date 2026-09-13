"use client";

import { ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

export function Toast({ message }: { message: string | null }) {
  return <div className={`toast${message ? " show" : ""}`}>{message}</div>;
}

// Modals render at the end of <body>, not where they're written.
//
// This is not cosmetic. The daily panels are tabs on anything narrower than a
// desktop, and an inactive tab is `display:none` — which hides everything
// inside it, including an overlay that is supposed to be covering the screen.
// A scan taken while the Reports tab was showing opened the "new book" sheet
// into a hidden panel: the app was working and waiting for an answer, and the
// person at the counter saw nothing happen. Same class of bug as the one that
// stopped scanning from the landing screen, one level further in.
function BodyPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

export function Overlay({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <BodyPortal>
      <div className="overlay open" onClick={onClose}>
        <div className="sheet" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-head">
            <h2>{title}</h2>
            <button className="close-x" onClick={onClose}>
              &#10005;
            </button>
          </div>
          <div className="sheet-body">{children}</div>
        </div>
      </div>
    </BodyPortal>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <BodyPortal>
      <div className="overlay open" onClick={onCancel}>
        <div className="sheet" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-head">
            <h2>{title}</h2>
          </div>
          <div className="sheet-body">
            <p style={{ fontSize: 14, color: "var(--ink)", lineHeight: 1.5, whiteSpace: "pre-line" }}>{message}</p>
            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <button className="btn btn-ghost btn-block" onClick={onCancel}>
                Cancel
              </button>
              <button className="btn btn-danger btn-block" onClick={onConfirm}>
                Confirm
              </button>
            </div>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
