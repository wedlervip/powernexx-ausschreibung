export type DownloadedFile = {
  filename: string;
  mime: string;
  bytes: Buffer;
  sourceUrl: string;
  kind: string;
};

export type DownloadResult = {
  files: DownloadedFile[];
  needsLogin: boolean;
  note: string;
};

export type PortalAdapter = {
  id: string;
  name: string;
  hosts: string[];
  requiresLogin: boolean;
  status: "ready" | "stub";
  documentation: string;
  downloadPublic?: (url: string) => Promise<DownloadResult>;
  submitBid?: (input: { files: { filename: string; bytes: Buffer }[]; targetDir: string }) => Promise<{ submitted: boolean; message: string; receiptPath?: string }>;
};
