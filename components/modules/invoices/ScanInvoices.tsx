"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { parseInvoice } from "@/lib/invoices/parse";
import { addPage, applyKnown, barcodesOn, blankDraft, blankLine, blocker, fromFile, joinTwin, type Context, type Draft } from "@/lib/invoices/draft";
import type { KnownItem } from "@/lib/invoices/receiving";
import { create, isPicture, type ScanResult } from "@/lib/invoices/scan/reader";
import { orderDepartments } from "@/lib/modules/departments";
import { DraftScope } from "../../useRecordForm";
import { money, todayStr, useCollection } from "../common";
import { DraftInvoice, type InvoiceDepartment } from "./DraftInvoice";

const ACCEPT = "image/*,application/pdf,.csv,.tsv,.json,.txt";
/* Windows does not count HEIC among its images, and hides what is not listed.
   An iPhone is the other way round: it turns its photos into JPEG as they are
   chosen, which reads sooner, until a page says it wants the HEIC. */
const accepted = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
    ? ACCEPT
    : `${ACCEPT},.heic,.heif,.hif,.avif,.tif,.tiff`;

/** Unrecorded work survives a reload. Photos are left out: ten of them are
    more than a browser will keep. */
function readDrafts(key: string): Draft[] {
  try {
    const held = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(held) ? held.map((d) => blankDraft(d)) : [];
  } catch {
    return [];
  }
}

export function ScanInvoices({
  onToast,
  onRecorded,
  onSeePrices,
}: {
  onToast: (m: string) => void;
  onRecorded: () => void;
  onSeePrices: () => void;
}) {
  const { rows: vendorRows, reload: reloadVendors } = useCollection("/api/setup/vendors", onToast);
  const { rows: departmentRows } = useCollection("/api/setup/departments", onToast);
  const departments = useMemo<InvoiceDepartment[]>(
    () =>
      orderDepartments(
        departmentRows
          // Goods are not bought into a paidout, or into fuel or lottery.
          .filter((d) => d.active !== false && !d.negative && d.countsToDay !== false)
          .map((d) => ({ id: d.id, name: String(d.name), code: String(d.code ?? ""), sortOrder: Number(d.sortOrder) || 0, margin: Number(d.margin) || 0 }))
      ),
    [departmentRows]
  );
  const vendors = useMemo(() => vendorRows.map((v) => String(v.name)), [vendorRows]);

  const key = `tl.invoices.${useContext(DraftScope)}`;
  const [drafts, setDrafts] = useState<Draft[]>(() => readDrafts(key));
  const [known, setKnown] = useState<Record<string, KnownItem>>({});
  const [reading, setReading] = useState<{ files: number; done: number; note: string } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [failed, setFailed] = useState<File[]>([]);
  const [recorded, setRecorded] = useState<{ text: string; moved: number } | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const stop = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      if (drafts.length === 0) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(drafts, (k, v) => (k === "photos" ? [] : k === "image" ? undefined : v)));
    } catch {
      // Full, or refused. The drafts are still on the screen.
    }
  }, [drafts, key]);
  useEffect(() => () => stop.current?.abort(), []);

  /* The latest of each, for a reading that began a minute ago. */
  const now = useRef({ known, vendors, departments });
  useEffect(() => {
    now.current = { known, vendors, departments };
  }, [known, vendors, departments]);

  const lookUp = useCallback(async (upcs: string[]): Promise<Record<string, KnownItem>> => {
    if (upcs.length) {
      try {
        const res = await fetch("/api/invoices/match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ upcs }),
        });
        if (res.ok) {
          const found = (await res.json()).known as Record<string, KnownItem>;
          now.current.known = { ...now.current.known, ...found };
          setKnown((k) => ({ ...k, ...found }));
        } else onToast("The price book could not be checked, so cost changes may be missing here");
      } catch {
        onToast("The price book could not be checked, so cost changes may be missing here");
      }
    }
    return now.current.known;
  }, [onToast]);

  // Drafts brought back by a reload know their barcodes and not what the
  // price book says about them.
  useEffect(() => {
    const upcs = barcodesOn(readDrafts(key).flatMap((d) => d.lines));
    if (upcs.length) void lookUp(upcs);
  }, [key, lookUp]);

  const context = (k: Record<string, KnownItem>): Context => ({ ...now.current, known: k, today: todayStr() });

  async function take(files: File[]) {
    if (reading || files.length === 0) return;
    setProblems([]);
    setRecorded(null);
    const picture = await Promise.all(files.map((f) => isPicture(f).catch(() => false)));
    const pictures = files.filter((_, i) => picture[i]);
    for (const f of files.filter((_, i) => !picture[i])) await takeText(await f.text(), f.name);
    if (pictures.length) await read(pictures);
  }

  async function takeText(text: string, name: string) {
    try {
      const parsed = parseInvoice(text);
      const k = await lookUp(barcodesOn(parsed.lines));
      setDrafts((d) => [...d, fromFile(parsed, context(k))]);
      return true;
    } catch (e) {
      setProblems((p) => [...p, `${name}: ${e instanceof Error ? e.message : "could not be read"}`]);
      return false;
    }
  }

  async function read(files: File[]) {
    const control = new AbortController();
    stop.current = control;
    setFailed([]);
    setReading({ files: files.length, done: 0, note: "Getting ready" });
    const results: ({ got: ScanResult } | { why: string })[] = [];
    const again: File[] = [];
    let next = 0;
    let shown = 0;

    /* Pages are read two at a time and may finish out of order. They are
       put on the invoice in the order they were chosen. */
    const settle = async () => {
      while (results[shown]) {
        const file = files[shown];
        const r = results[shown];
        shown++;
        if ("why" in r) {
          again.push(file);
          if (!control.signal.aborted) setProblems((p) => [...p, `${file.name}: ${r.why}`]);
          continue;
        }
        const pages = r.got.pages.filter((p) => p.items.length > 0 || p.printedTotal);
        if (pages.length === 0) {
          again.push(file);
          setProblems((p) => [...p, `No item lines could be read in ${file.name}. If it is an invoice, the print is too small or blurred: take a closer, sharper photo, or enter it by hand.`]);
        }
        if (r.got.failedPages.length) {
          again.push(file);
          setProblems((p) => [...p, `${file.name}: page ${r.got.failedPages.map((f) => f.page).join(", ")} could not be read.`]);
        }
        setDrafts((d) =>
          pages.reduce((all, p, i) => addPage(all, p, r.got.pages.length > 1 ? `Page ${i + 1} of ${file.name}` : file.name, context(now.current.known)), d)
        );
      }
    };

    // Each one is a whole reading engine in memory, so two at the most.
    const lanes = Math.min(files.length, (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1);
    await Promise.all(
      Array.from({ length: lanes }, async () => {
        const reader = create();
        while (next < files.length && !control.signal.aborted) {
          const i = next++;
          try {
            const got = await reader.scan(files[i], {
              signal: control.signal,
              onProgress: (note) => setReading((r) => r && { ...r, note }),
            });
            await lookUp(barcodesOn(got.items));
            results[i] = { got };
          } catch (e) {
            results[i] = { why: e instanceof Error ? e.message : "could not be read" };
          }
          setReading((r) => r && { ...r, done: r.done + 1 });
          await settle();
        }
        void reader.close().catch(() => {});
      })
    );
    for (let i = shown; i < files.length; i++) again.push(files[i]);
    setFailed([...new Set(again)]);
    setReading(null);
  }

  const change = (id: string, to: (d: Draft) => Draft) => setDrafts((all) => all.map((d) => (d.id === id ? to(d) : d)));

  /** A barcode typed in or corrected: ask the price book about it. */
  async function identify(id: string, lineKey: string, upc: string) {
    const k = await lookUp(barcodesOn([{ upc }]));
    change(id, (d) => ({ ...d, lines: d.lines.map((l) => (l.key === lineKey && l.upc === upc ? applyKnown(l, d.vendor, context(k)) : l)) }));
  }

  async function record(d: Draft) {
    if (blocker(d)) return;
    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: d.id, vendor: d.vendor, invoiceNo: d.number, invoiceDate: d.date, dueDate: d.due || null, receivedOn: d.received,
        lines: d.lines.map((l) => ({
          upc: l.upc, description: l.name, departmentId: l.departmentId, cases: l.cases, unitsPerCase: l.unitsPerCase, caseCost: l.caseCost, charge: l.charge, notForSale: l.notForSale === true,
        })),
      }),
    }).catch(() => null);
    if (!res) return onToast("Not recorded: the app could not be reached. Nothing is lost, try again.");
    const said = await res.json().catch(() => ({}));
    if (!res.ok) return onToast(said.error || "The invoice was not recorded");
    setDrafts((all) => all.filter((x) => x.id !== d.id));
    // What the price book knows about these has just changed.
    now.current.known = {};
    setKnown({});
    const left = barcodesOn(drafts.filter((x) => x.id !== d.id).flatMap((x) => x.lines));
    if (left.length) void lookUp(left);
    setRecorded({
      text: `${d.vendor} #${d.number} recorded: ${money(said.total)}, under Daily, Purchases, on ${d.received}.${said.added ? ` ${said.added} new ${said.added === 1 ? "item is" : "items are"} in Price book, waiting for a price.` : ""}`,
      moved: said.moved + said.added,
    });
    void reloadVendors();
    onRecorded();
  }

  return (
    <>
      <div className="card">
        <div className="card-head">
          <h3>Scan an invoice</h3>
        </div>
        <div className="card-body">
          {/* Said first, because it was being missed: a PDF was always read
              here, and people with the supplier's PDF in their email were
              printing it to photograph it. */}
          <p className="helper-inline" style={{ marginTop: 0 }}>
            <strong>Have the invoice as a PDF?</strong> Choose the PDF itself: it is read in seconds, every page of it, and more exactly than a photo. A PDF holding several
            invoices comes out as several.
          </p>
          <p className="helper-inline" style={{ marginTop: 0 }}>
            For paper, take one photo a page, flat and in even light, with the bottom of the last page showing: its printed total proves no line was skipped.
            Sideways is fine. Photos are read on this device and are not sent anywhere. Text needs to be sharp when you zoom in: a blurred photo reads badly. A page takes a minute or two.
          </p>
          <div
            className={`inv-drop${over ? " over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void take([...e.dataTransfer.files]);
            }}
          >
            <button className="btn btn-primary" disabled={reading !== null} onClick={() => {
                if (!picker.current) return;
                picker.current.accept = accepted();
                picker.current.click();
              }}
            >
              Choose a PDF or photos
            </button>
            <span className="helper-inline">PDF, photos of any kind (JPEG, PNG, HEIC, TIFF), CSV or JSON. You can also drop them here.</span>
          </div>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept={ACCEPT}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              // Cleared, or choosing the same photo twice does nothing.
              e.target.value = "";
              void take(files);
            }}
          />

          {reading && (
            <div className="inv-reading" role="status">
              <progress max={reading.files} value={reading.done || undefined} />
              <span>
                {reading.files > 1 ? `${reading.done} of ${reading.files} read. ` : ""}
                {reading.note}…
              </span>
              <button className="btn btn-ghost btn-sm" onClick={() => stop.current?.abort()}>
                Stop
              </button>
            </div>
          )}

          {recorded && (
            <div className="finding inv-good" role="status">
              <div className="finding-title">{recorded.text}</div>
              {recorded.moved > 0 && (
                <button className="btn btn-ghost btn-sm" style={{ marginTop: 6 }} onClick={onSeePrices}>
                  See price updates
                </button>
              )}
            </div>
          )}
          {problems.length > 0 && (
            <div className="finding finding-critical" role="alert">
              {problems.map((p, i) => (
                <div className="finding-detail" key={i}>
                  {p}
                </div>
              ))}
            </div>
          )}

          <div className="action-bar" style={{ padding: "10px 0 0", flexWrap: "wrap" }}>
            {failed.length > 0 && !reading && (
              <button className="btn btn-ghost btn-sm" onClick={() => void take(failed)}>
                Try {failed.length === 1 ? "that file" : `those ${failed.length} files`} again
              </button>
            )}
            <button className="btn btn-ghost btn-sm" onClick={() => setDrafts((d) => [...d, blankDraft({ received: todayStr(), lines: [blankLine()] })])}>
              Enter by hand
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setPaste(paste === null ? "" : null)}>
              {paste === null ? "Paste a file's contents" : "Close"}
            </button>
          </div>
          {paste !== null && (
            <>
              <textarea className="pos-textarea" rows={6} aria-label="Invoice contents" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="CSV or JSON" />
              <button
                className="btn btn-ghost btn-sm"
                disabled={!paste.trim()}
                onClick={() => {
                  setProblems([]);
                  void takeText(paste, "What you pasted").then((ok) => ok && setPaste(null));
                }}
              >
                Read it
              </button>
            </>
          )}
        </div>
      </div>

      <datalist id="inv-vendors">
        {vendors.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      {drafts.map((d) => (
        <DraftInvoice
          key={d.id}
          draft={d}
          known={known}
          departments={departments}
          busy={reading !== null}
          onChange={(to) => change(d.id, to)}
          onNumbered={() => setDrafts((all) => joinTwin(all, d.id))}
          onBarcode={(lineKey, upc) => void identify(d.id, lineKey, upc)}
          onDrop={() => setDrafts((all) => all.filter((x) => x.id !== d.id))}
          onRecord={() => record(d)}
        />
      ))}
    </>
  );
}
