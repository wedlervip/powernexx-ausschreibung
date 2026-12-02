export class ApprovalRequiredError extends Error {
  constructor(message = "Kein Absenden ohne Freigabe. Das Angebot bleibt liegen.") {
    super(message);
    this.name = "ApprovalRequiredError";
  }
}

export function assertApproved(status: string): void {
  if (status !== "FREIGEGEBEN") throw new ApprovalRequiredError();
}

export type PortalCall = {
  status: "ready" | "stub";
  id: string;
  submitBid?: (input: { files: string[] }) => Promise<{ submitted: boolean; message: string }>;
};

export type SubmitResult = {
  ok: boolean;
  submitted: boolean;
  stub: boolean;
  message: string;
};

export async function submitPackage(input: {
  status: string;
  portal: PortalCall;
  files: string[];
}): Promise<SubmitResult> {
  assertApproved(input.status);
  if (input.portal.status !== "ready" || !input.portal.submitBid) {
    return {
      ok: false,
      submitted: false,
      stub: true,
      message: `Der Adapter „${input.portal.id}“ nimmt noch keine Angebote entgegen. Es wurde nichts an das Vergabeportal gesendet.`,
    };
  }
  const result = await input.portal.submitBid({ files: input.files });
  return { ok: result.submitted, submitted: result.submitted, stub: false, message: result.message };
}

export function approvalBlockers(input: { hardFail: boolean; summary: string; matches: { title: string; status: string; note: string; exclusionRisk: boolean }[] }): string[] {
  const blockers: string[] = [];
  if (input.hardFail) blockers.push(input.summary || "Der Fit ist ein harter Ausschluss.");
  for (const match of input.matches) {
    if (match.status === "NICHT_ERFUELLBAR") blockers.push(`${match.title}: ${match.note}`);
  }
  return [...new Set(blockers)];
}
