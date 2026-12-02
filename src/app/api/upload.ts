export class UploadTooLarge extends RangeError {}

export function boundedBody(request: Request, maxBytes: number) {
  if (Number(request.headers.get("content-length")) > maxBytes) throw new UploadTooLarge();
  let received = 0;
  const body = request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maxBytes) throw new UploadTooLarge();
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, { headers: request.headers });
}

export async function uploadForm(request: Request, maxBytes: number, fields: readonly string[]) {
  let form: FormData;
  try {
    form = await boundedBody(request, maxBytes).formData();
  } catch (error) {
    if (error instanceof UploadTooLarge) throw error;
    throw new RangeError("Send a valid upload form.");
  }
  const seen = new Set<string>();
  for (const name of form.keys()) {
    if (!fields.includes(name) || seen.has(name)) throw new RangeError("The upload contains unexpected or repeated fields.");
    seen.add(name);
  }
  return form;
}

export function uploadError(error: unknown, operation: string, tooLarge: string, fallback: string, status = 400) {
  if (error instanceof UploadTooLarge) return Response.json({ error: tooLarge }, { status: 413 });
  if (error instanceof RangeError) return Response.json({ error: error.message }, { status: 400 });
  console.error(`Saku ${operation} failed.`);
  return Response.json({ error: fallback }, { status });
}
