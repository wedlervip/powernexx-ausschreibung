"use client";

import { useState } from "react";

export function ApiButton({ href, label, ghost = false, confirm }: { href: string; label: string; ghost?: boolean; confirm?: string }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <span className="row">
      <button
        className={ghost ? "ghost" : ""}
        disabled={busy}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setBusy(true);
          setNote("");
          try {
            const response = await fetch(href, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
            const data = await response.json();
            setNote(data.message || data.error || (response.ok ? "Erledigt." : "Das hat nicht geklappt."));
            if (response.ok) window.setTimeout(() => window.location.reload(), 600);
          } catch {
            setNote("Keine Verbindung zur Anwendung.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Läuft …" : label}
      </button>
      {note ? <span className="muted">{note}</span> : null}
    </span>
  );
}

export function CredentialForm({ supplierId }: { supplierId: string }) {
  const [note, setNote] = useState("");
  return (
    <form
      className="stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const response = await fetch(`/api/suppliers/${supplierId}/credentials`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ portalId: form.get("portalId"), username: form.get("username"), password: form.get("password") }),
        });
        const data = await response.json();
        setNote(data.message || data.error);
        if (response.ok) (event.currentTarget as HTMLFormElement).reset();
      }}
    >
      <div className="row">
        <input name="portalId" placeholder="Portal-ID, z. B. vergabe-bayern" required />
        <input name="username" placeholder="Benutzername" required />
        <input name="password" type="password" placeholder="Passwort" required autoComplete="new-password" />
        <button type="submit">Verschlüsselt speichern</button>
      </div>
      {note ? <span className="muted">{note}</span> : null}
    </form>
  );
}

export function ApprovalForm({ token }: { token: string }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(decision: "approve" | "reject") {
    setBusy(true);
    const response = await fetch(`/api/freigabe/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, name: "Sven Wedler", reason: decision === "reject" ? "Nicht freigegeben." : "" }),
    });
    const data = await response.json();
    setNote(data.message || data.error);
    setBusy(false);
    if (response.ok) window.setTimeout(() => window.location.reload(), 700);
  }
  return (
    <div className="stack">
      <div className="row">
        <button disabled={busy} onClick={() => send("approve")}>Freigeben und übergeben</button>
        <button className="ghost" disabled={busy} onClick={() => send("reject")}>Ablehnen</button>
      </div>
      {note ? <p>{note}</p> : null}
    </div>
  );
}
