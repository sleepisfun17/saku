import { describe, expect, it, vi } from "vitest";
import { boundedBody, uploadError, uploadForm } from "./upload";
import { readUploadResponse } from "../../components/upload-response";

describe("bounded uploads", () => {
  it("accepts a multipart form at its byte limit and validates field multiplicity", async () => {
    const form = new FormData();
    form.set("operation", "preview");
    const request = new Request("http://localhost", { method: "POST", body: form });
    const size = (await request.clone().arrayBuffer()).byteLength;
    expect((await uploadForm(request.clone(), size, ["operation"])).get("operation")).toBe("preview");
    await expect(uploadForm(request, size - 1, ["operation"])).rejects.toThrow();
    form.append("operation", "remove");
    await expect(uploadForm(new Request("http://localhost", { method: "POST", body: form }), 4096, ["operation"]))
      .rejects.toThrow(/repeated/);
  });

  it("enforces the limit on received data without a content-length header", async () => {
    const request = new Request("http://localhost", { method: "POST", body: JSON.stringify({ operation: "preview" }) });
    expect(request.headers.has("content-length")).toBe(false);
    await expect(boundedBody(request, 8).json()).rejects.toThrow();
  });

  it("handles non-JSON gateway responses and redacts unexpected server failures", async () => {
    await expect(readUploadResponse(new Response("<html>Gateway error</html>", { status: 502 }), "Upload failed."))
      .rejects.toThrow("Upload failed.");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = uploadError(new Error("Private transaction detail"), "backup", "Too large.", "Upload failed.");
      expect(await response.json()).toEqual({ error: "Upload failed." });
      expect(log).toHaveBeenCalledWith("Saku backup failed.");
    } finally { log.mockRestore(); }
  });
});
