import type { SendResult } from "./autosave";

/** One store setting, for an autosaver to send. Says so once if it is refused. */
export async function sendSetting(body: Record<string, unknown>, onToast: (m: string) => void): Promise<SendResult> {
  const res = await fetch("/api/store", {
    method: "PATCH",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!res || res.status >= 500) return "retry";
  if (res.ok) return "ok";
  const refused = (await res.json().catch(() => ({})))?.error ?? "Couldn't save that setting";
  onToast(refused);
  return { refused };
}
