"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Loader2 } from "lucide-react";
import { detectPushSupport, urlBase64ToUint8Array } from "@/lib/push/client";

type State =
  | "checking"
  | "unsupported"
  | "insecure"
  | "disabled-server"
  | "denied"
  | "off"
  | "on"
  | "working"
  | "error";

/**
 * Explicit, user-initiated opt-in for wicket push notifications (B1).
 * Permission is only requested when the user clicks — never on page load.
 */
export function WicketAlertsToggle() {
  const [state, setState] = useState<State>("checking");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const support = detectPushSupport({
        isSecureContext: window.isSecureContext,
        hasServiceWorker: "serviceWorker" in navigator,
        hasPushManager: "PushManager" in window,
        hasNotification: "Notification" in window,
      });
      if (support !== "supported") return setState(support);
      if (Notification.permission === "denied") return setState("denied");
      try {
        const res = await fetch("/api/push/public-key", { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) {
            setState("error");
            setMessage("Could not verify notification status. Try again.");
          }
          return;
        }
        const { enabled } = (await res.json()) as { enabled: boolean };
        if (!enabled) return !cancelled && setState("disabled-server");
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager.getSubscription();
        if (!cancelled) setState(sub ? "on" : "off");
      } catch {
        if (!cancelled) {
          setState("error");
          setMessage("Could not verify notification status. Try again.");
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  async function enable() {
    setState("working");
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        setMessage("Notifications were not allowed. You can change this in your browser settings.");
        return;
      }

      const keyRes = await fetch("/api/push/public-key", { cache: "no-store" });
      if (!keyRes.ok) throw new Error("Could not load push configuration from the server.");
      const { publicKey, enabled } = (await keyRes.json()) as {
        publicKey: string | null;
        enabled: boolean;
      };
      if (!enabled || !publicKey) {
        setState("disabled-server");
        setMessage(null);
        return;
      }

      const reg =
        (await navigator.serviceWorker.getRegistration()) ??
        (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;

      const appServerKey = urlBase64ToUint8Array(publicKey);
      let sub: PushSubscription;
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        });
      } catch (subErr) {
        // Recover cleanly if a previous subscription used a rotated VAPID key.
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          await existing.unsubscribe();
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey,
          });
        } else {
          throw subErr;
        }
      }

      const serialized = sub.toJSON();
      if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys?.auth) {
        throw new Error("Browser returned an incomplete push subscription.");
      }

      const token = localStorage.getItem("krikbuzz:token");
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(serialized),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(errBody?.error?.message ?? `Subscription failed (${res.status}).`);
      }

      setState("on");
      setMessage("Wicket alerts are on. You'll be notified once per wicket.");
    } catch (err) {
      setState("error");
      setMessage(err instanceof Error ? err.message : "Could not enable wicket alerts.");
    }
  }

  async function disable() {
    setState("working");
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setState("off");
      setMessage("Wicket alerts are off.");
    } catch {
      setState("error");
      setMessage("Could not disable wicket alerts.");
    }
  }

  const base =
    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7f34a] disabled:opacity-60";

  const note: Partial<Record<State, string>> = {
    unsupported: "Wicket alerts aren't supported in this browser.",
    insecure: "Wicket alerts require a secure HTTPS connection.",
    "disabled-server": "Wicket notifications are currently unavailable.",
    denied: "Notifications are blocked for this site in your browser settings.",
  };

  return (
    <div className="flex flex-col items-start gap-1.5">
      {state === "on" ? (
        <button type="button" onClick={disable} className={`${base} border-[#b7f34a]/40 bg-[#b7f34a]/10 text-[#b7f34a]`}>
          <BellRing className="h-3.5 w-3.5" aria-hidden="true" /> Wicket alerts on
        </button>
      ) : state === "off" || state === "error" ? (
        <button type="button" onClick={enable} className={`${base} border-white/12 bg-white/5 text-white hover:border-[#b7f34a]/40`}>
          <Bell className="h-3.5 w-3.5" aria-hidden="true" /> Enable wicket alerts
        </button>
      ) : state === "working" || state === "checking" ? (
        <button type="button" disabled className={`${base} border-white/12 bg-white/5 text-[#93a1b5]`}>
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Wicket alerts
        </button>
      ) : (
        <span className={`${base} border-white/10 bg-white/5 text-[#93a1b5]`}>
          <BellOff className="h-3.5 w-3.5" aria-hidden="true" /> Alerts unavailable
        </span>
      )}
      <p role="status" aria-live="polite" className="text-[11px] text-[#93a1b5]">
        {message ?? note[state] ?? ""}
      </p>
    </div>
  );
}
