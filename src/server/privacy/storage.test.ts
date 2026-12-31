import { beforeEach, expect, it, vi } from "vitest";
import {
  getPart,
  purgeLegacyExports,
  purgeParts,
  storePart,
} from "@/server/storage";
const store = vi.hoisted(() => ({
  getBucket: vi.fn(),
  upload: vi.fn(),
  download: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  createSignedUrl: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: {
    NEXT_PUBLIC_SUPABASE_URL: "https://storage.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "fiction",
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    storage: {
      getBucket: store.getBucket,
      from: (bucket: string) => {
        expect(bucket).toBe("exports");
        return store;
      },
    },
  }),
}));
beforeEach(() => {
  vi.resetAllMocks();
  store.getBucket.mockResolvedValue({ data: { public: false } });
  store.remove.mockResolvedValue({});
});
it("M3 refuses public export stores before reads, writes and cleanup", async () => {
  store.getBucket.mockResolvedValue({ data: { public: true } });
  await expect(storePart("fixture", "[]")).rejects.toThrow();
  await expect(getPart("fixture")).rejects.toThrow();
  await expect(purgeLegacyExports("fiction")).rejects.toThrow();
  expect(store.list).not.toHaveBeenCalled();
  expect(store.download).not.toHaveBeenCalled();
  expect(store.upload).not.toHaveBeenCalled();
});
it("M3 server downloads are capped and never create a bearer URL", async () => {
  store.upload.mockResolvedValue({});
  await storePart("fixture", "[]");
  expect(store.upload).toHaveBeenCalledWith(
    "fixture",
    "[]",
    expect.objectContaining({ cacheControl: "0" }),
  );
  store.download
    .mockResolvedValueOnce({ data: new Blob(["[]"]) })
    .mockResolvedValueOnce({ data: { size: 1048577 } });
  expect(await getPart("fixture")).toBe("[]");
  await expect(getPart("fixture")).rejects.toThrow();
  expect(store.createSignedUrl).not.toHaveBeenCalled();
});
it("M3 legacy cleanup refuses path traversal, mixed contents and unverified removals", async () => {
  await expect(purgeLegacyExports("../org")).rejects.toThrow();
  expect(store.list).not.toHaveBeenCalled();
  const files = [{ name: "export-1.json" }];
  store.list
    .mockResolvedValueOnce({ data: [...files, { name: "audit-2.csv" }] })
    .mockResolvedValue({ data: files });
  await expect(purgeLegacyExports("alice")).rejects.toThrow();
  expect(store.remove).not.toHaveBeenCalled();
  await expect(purgeLegacyExports("alice")).rejects.toThrow(
    "cleanup incomplete",
  );
  expect(store.remove).toHaveBeenCalledWith(["user/alice/export-1.json"]);
});
it("M3 cleanup batches only opaque parts and verifies the empty prefix", async () => {
  const files = Array.from({ length: 201 }, (_, n) => ({
    name: n + "-" + "a".repeat(64) + ".json",
  }));
  store.list
    .mockResolvedValueOnce({ data: files })
    .mockResolvedValueOnce({ data: [] });
  await purgeParts("personal/fiction");
  expect(store.list).toHaveBeenCalledTimes(2);
  expect(store.remove).toHaveBeenCalledTimes(3);
  expect(store.remove).toHaveBeenLastCalledWith([
    "personal/fiction/" + files[200]!.name,
  ]);
});
