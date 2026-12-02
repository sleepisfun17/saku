export async function readUploadResponse(response: Response, fallback: string) {
  const data = await response.json().catch(() => undefined);
  if (!response.ok || !data) {
    throw new Error(typeof data?.error === "string" && data.error ? data.error : fallback);
  }
  return data;
}
