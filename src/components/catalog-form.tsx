"use client";

import { useState } from "react";
import type { CatalogAnswers } from "@/lib/feg/catalog";

type SupplierOption = { id: string; name: string };
type Requirement = { category: string; title: string };

export function CatalogForm({
  tenderId,
  suppliers,
  requirements,
  initial,
}: {
  tenderId: string;
  suppliers: SupplierOption[];
  requirements: Requirement[];
  initial: CatalogAnswers | null;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const evidence = requirements.map((item) => {
    const known = initial?.evidence.find((entry) => entry.category === item.category);
    return {
      category: item.category,
      title: item.title,
      where: known?.where ?? "",
      how: known?.how ?? "",
      what: known?.what ?? "",
      available: known?.available ?? "",
    };
  });
  return (
    <form
      className="stack"
      style={{ marginTop: 12 }}
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const payload: CatalogAnswers = {
          supplierId: String(form.get("supplierId") ?? ""),
          supplierName: String(form.get("supplierName") ?? ""),
          submitter: String(form.get("submitter") ?? "") as CatalogAnswers["submitter"],
          workPriceCtKwh: String(form.get("workPriceCtKwh") ?? ""),
          basePriceEurMonth: String(form.get("basePriceEurMonth") ?? ""),
          bindingText: String(form.get("bindingText") ?? ""),
          modelContractAccepted: String(form.get("modelContractAccepted") ?? "") as CatalogAnswers["modelContractAccepted"],
          modelContractNote: String(form.get("modelContractNote") ?? ""),
          portalId: String(form.get("portalId") ?? ""),
          portalReady: String(form.get("portalReady") ?? "") as CatalogAnswers["portalReady"],
          commission: String(form.get("commission") ?? ""),
          evidence: requirements.map((item) => ({
            category: item.category,
            title: item.title,
            where: String(form.get(`where-${item.category}`) ?? ""),
            how: String(form.get(`how-${item.category}`) ?? ""),
            what: String(form.get(`what-${item.category}`) ?? ""),
            available: String(form.get(`available-${item.category}`) ?? "") as CatalogAnswers["evidence"][number]["available"],
          })),
        };
        setBusy(true);
        const response = await fetch(`/api/tenders/${tenderId}/katalog`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await response.json();
        setNote(data.message || data.error || "Gespeichert.");
        setBusy(false);
        if (response.ok) window.setTimeout(() => window.location.reload(), 600);
      }}
    >
      <div className="row">
        <select name="supplierId" defaultValue={initial?.supplierId ?? ""}>
          <option value="">Lieferant aus der Bibliothek</option>
          {suppliers.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
        <input name="supplierName" placeholder="oder neuer Name" defaultValue={initial?.supplierName ?? ""} />
        <select name="submitter" defaultValue={initial?.submitter ?? ""}>
          <option value="">Wer gibt ab?</option>
          <option value="LIEFERANT">Lieferant</option>
          <option value="POWERNEXX">PowerNexx</option>
          <option value="FEG">FEG</option>
        </select>
      </div>
      <div className="row">
        <input name="workPriceCtKwh" placeholder="Arbeitspreis ct/kWh" defaultValue={initial?.workPriceCtKwh ?? ""} />
        <input name="basePriceEurMonth" placeholder="Grundpreis EUR/Monat" defaultValue={initial?.basePriceEurMonth ?? ""} />
        <input name="bindingText" placeholder="Bindefrist" defaultValue={initial?.bindingText ?? ""} />
      </div>
      <div className="row">
        <select name="modelContractAccepted" defaultValue={initial?.modelContractAccepted ?? ""}>
          <option value="">Mustervertrag?</option>
          <option value="JA">unverändert akzeptiert</option>
          <option value="NEIN">Abweichung, Ausschlussrisiko</option>
        </select>
        <input name="modelContractNote" placeholder="Abweichung" defaultValue={initial?.modelContractNote ?? ""} />
        <input name="portalId" placeholder="Portal, z. B. vergabe-bayern" defaultValue={initial?.portalId ?? ""} />
        <select name="portalReady" defaultValue={initial?.portalReady ?? ""}>
          <option value="">Portalzugang?</option>
          <option value="JA">vorhanden</option>
          <option value="NEIN">fehlt</option>
        </select>
        <input name="commission" placeholder="Provision" defaultValue={initial?.commission ?? ""} />
      </div>
      {evidence.map((item) => (
        <div className="row" key={item.category}>
          <strong style={{ minWidth: 180 }}>{item.title}</strong>
          <select name={`available-${item.category}`} defaultValue={item.available}>
            <option value="">offen</option>
            <option value="JA">liegt vor</option>
            <option value="NEIN">fehlt</option>
          </select>
          <input name={`where-${item.category}`} placeholder="wo" defaultValue={item.where} />
          <input name={`how-${item.category}`} placeholder="wie" defaultValue={item.how} />
          <input name={`what-${item.category}`} placeholder="was" defaultValue={item.what} />
        </div>
      ))}
      <button type="submit" disabled={busy}>{busy ? "Speichert …" : "Antworten übernehmen"}</button>
      {note ? <span className="muted">{note}</span> : null}
    </form>
  );
}
