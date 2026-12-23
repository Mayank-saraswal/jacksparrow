import { expect, it } from "vitest";
import { googleReaders } from "./google-read";

it("constructs all five installed Corsair readers with only their own read scope", () => {
  expect(googleReaders().map((p) => [p.id, p.oauthConfig?.scopes])).toEqual([
    [
      "googledrive",
      ["https://www.googleapis.com/auth/drive.metadata.readonly"],
    ],
    ["googledocs", ["https://www.googleapis.com/auth/documents.readonly"]],
    ["googlesheets", ["https://www.googleapis.com/auth/spreadsheets.readonly"]],
    ["googlecontacts", ["https://www.googleapis.com/auth/contacts.readonly"]],
    [
      "googleslides",
      ["https://www.googleapis.com/auth/presentations.readonly"],
    ],
  ]);
});
