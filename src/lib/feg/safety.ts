export const FEG_WORKSPACE_URL = "https://feg.tools/";
export const FEG_WORKSPACE_USERNAME = "info@powernexx.de";

export function isBindingFegAction(label: string): boolean {
  const text = label.replace(/\s+/g, " ").trim().toLowerCase();
  if (!text) return false;
  if (text.includes("entwurf")) return false;
  return /absenden|abschicken|verbindlich|einreichen|anfrage senden|angebot abgeben/.test(text);
}

export function redactSecrets(text: string): string {
  const secrets = [process.env.FEG_PASSWORD, process.env.CREDENTIALS_KEY, process.env.SMTP_PASSWORD].filter(
    (value): value is string => Boolean(value && value.length >= 4),
  );
  let out = text;
  for (const secret of secrets) out = out.split(secret).join("***");
  return out;
}

export function fegTarget(): { mode: "live" | "mock"; baseUrl: string; username: string } {
  const password = process.env.FEG_PASSWORD?.trim() ?? "";
  const baseUrl = (process.env.FEG_BASE_URL?.trim() || FEG_WORKSPACE_URL).replace(/\/?$/, "/");
  const username = process.env.FEG_USERNAME?.trim() || FEG_WORKSPACE_USERNAME;
  if (process.env.FEG_USE_MOCK === "1" || !password) {
    return { mode: "mock", baseUrl, username };
  }
  return { mode: "live", baseUrl, username };
}
