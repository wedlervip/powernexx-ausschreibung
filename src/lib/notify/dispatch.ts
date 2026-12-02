import { createHmac } from "node:crypto";
import nodemailer from "nodemailer";
import { prisma } from "@/lib/db";
import { COMPANY } from "@/lib/company";
import { redact } from "@/lib/format";

export async function dispatchEvent(event: string, payload: Record<string, unknown>) {
  const endpoints = await prisma.webhookEndpoint.findMany({ where: { active: true } });
  for (const endpoint of endpoints) {
    if (endpoint.events.length && !endpoint.events.includes(event) && !endpoint.events.includes("*")) continue;
    const body = JSON.stringify({ event, payload });
    const signature = createHmac("sha256", endpoint.secret).update(body).digest("hex");
    try {
      const response = await fetch(endpoint.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-PowerNexx-Event": event,
          "X-PowerNexx-Signature": signature,
        },
        body,
      });
      await prisma.webhookDelivery.create({
        data: { endpointId: endpoint.id, event, payload: payload as object, status: response.status, error: response.ok ? "" : `HTTP ${response.status}` },
      });
    } catch (error) {
      await prisma.webhookDelivery.create({
        data: {
          endpointId: endpoint.id,
          event,
          payload: redact(payload) as object,
          status: 0,
          error: error instanceof Error ? error.message : "Webhook fehlgeschlagen",
        },
      });
    }
  }
}

export async function sendMail(to: string, subject: string, text: string): Promise<{ sent: boolean; note: string }> {
  if (!to) return { sent: false, note: "Keine Empfängeradresse." };
  if (!process.env.SMTP_HOST) {
    return { sent: false, note: `SMTP ist nicht konfiguriert. Die Nachricht an ${to} liegt nur in der Anwendung.` };
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_PORT === "465",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  });
  await transport.sendMail({
    from: process.env.SMTP_FROM || `${COMPANY.name} <${COMPANY.email}>`,
    to,
    subject,
    text,
  });
  return { sent: true, note: `E-Mail an ${to} übergeben.` };
}
