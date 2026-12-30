import { expect, it } from "vitest";
import { mailDestination } from "./mail-destination";
it("preserves a personal thread bookmark, rejects lists and never forwards an arbitrary destination", () => {
  expect(mailDestination("a123", false)).toEqual({ id: "a123" });
  expect(mailDestination("a123", true)).toEqual({ redirect: "/dashboard" });
  for (const id of [undefined, ["a", "b"], "https://other.test", "..", "a/b"])
    expect(mailDestination(id, false)).toEqual({
      redirect: "/dashboard?mail=priorities",
    });
});
