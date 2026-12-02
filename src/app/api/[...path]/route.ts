import { handleApi } from "@/server/api";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function entry(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleApi(request.method, path, request);
}

export const GET = entry;
export const POST = entry;
