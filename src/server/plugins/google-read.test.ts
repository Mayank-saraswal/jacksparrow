import { expect, it } from "vitest";
import { googleReaders } from "./google-read";

it("constructs all three installed Corsair readers with only their own read scope", () => {
  expect(googleReaders().map((p) => [p.id, p.oauthConfig?.scopes])).toEqual([
    [
      "googledrive",
      ["https://www.googleapis.com/auth/drive.metadata.readonly"],
    ],
    ["googledocs", ["https://www.googleapis.com/auth/documents.readonly"]],
    ["googlesheets", ["https://www.googleapis.com/auth/spreadsheets.readonly"]],
  ]);
});
