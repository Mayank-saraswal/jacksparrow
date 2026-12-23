import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type { getTenant } from "@/server/corsair";

const contacts = z.object({
  results: z
    .array(
      z.object({
        person: z
          .object({
            names: z
              .array(z.object({ displayName: z.string().optional() }))
              .optional(),
            emailAddresses: z
              .array(z.object({ value: z.string().optional() }))
              .optional(),
          })
          .optional(),
      }),
    )
    .max(5)
    .default([]),
});
const deck = z.object({
  presentationId: z.string(),
  title: z.string().nullish(),
  slides: z.array(
    z.object({ objectId: z.string(), isSkipped: z.boolean().nullish() }),
  ),
});
const page = z.object({
  objectId: z.string(),
  pageElements: z
    .array(
      z.object({
        shape: z
          .object({
            text: z
              .object({
                textElements: z
                  .array(
                    z.object({
                      textRun: z
                        .object({ content: z.string().optional() })
                        .nullish(),
                    }),
                  )
                  .nullish(),
              })
              .nullish(),
          })
          .nullish(),
      }),
    )
    .nullish(),
});

export function peopleAndSlides(
  tenant: ReturnType<typeof getTenant>,
  request: string,
  files: Set<string>,
) {
  return {
    findGoogleContact: tool({
      description:
        "Look up a name the user typed in Google Contacts. Only names and email addresses are returned. Ask which person when multiple addresses fit. Never guess a recipient.",
      inputSchema: z.object({ name: z.string().trim().min(2).max(100) }),
      execute: async ({ name }) => {
        if (
          !request
            .normalize("NFC")
            .toLowerCase()
            .includes(name.normalize("NFC").toLowerCase())
        )
          return { error: "Provide a name in the request" };
        // Google requires a fresh search index. Discard the warm-up result.
        await tenant.googlecontacts.api.contacts.search({
          query: "",
          pageSize: 1,
          readMask: ["names"],
        });
        const result = contacts.parse(
          await tenant.googlecontacts.api.contacts.search({
            query: name,
            pageSize: 5,
            readMask: ["names", "emailAddresses"],
          }),
        );
        return result.results.map(({ person }) => ({
          name: person?.names?.[0]?.displayName?.slice(0, 120),
          addresses: (person?.emailAddresses ?? [])
            .map((a) => a.value)
            .filter((value): value is string =>
              Boolean(value && z.string().email().safeParse(value).success),
            )
            .slice(0, 3),
        }));
      },
    }),
    readGoogleSlides: tool({
      description:
        "Read visible shape text from up to three Google Slides pages in a linked presentation or a result of this turn's Drive search. Position starts at 1. Excludes notes, skipped pages, charts and images.",
      inputSchema: z.object({
        presentationId: z.string().regex(/^[a-zA-Z0-9_-]{8,180}$/),
        start: z.number().int().min(1).max(500).optional(),
      }),
      execute: async ({ presentationId, start = 1 }) => {
        if (!files.has(presentationId))
          return { error: "Select a presentation" };
        const slides = tenant.googleslides.api.slides;
        const info = deck.parse(await slides.list({ presentationId }));
        if (
          info.presentationId !== presentationId ||
          start > info.slides.length
        )
          return { error: "Check presentation and page" };
        const pages = [];
        for (const [offset, slide] of info.slides
          .slice(start - 1, start + 2)
          .entries()) {
          const number = start + offset;
          if (slide.isSkipped) {
            pages.push({ number, skipped: true });
            continue;
          }
          const data = page.parse(
            await slides.get({ presentationId, slideObjectId: slide.objectId }),
          );
          if (data.objectId !== slide.objectId) throw Error("Wrong page");
          const text = (data.pageElements ?? [])
            .map(
              (el) =>
                el.shape?.text?.textElements
                  ?.map((item) => item.textRun?.content ?? "")
                  .join("") ?? "",
            )
            .filter(Boolean)
            .join("\n");
          pages.push({
            number,
            text: text.slice(0, 3000),
            truncated: text.length > 3000,
          });
        }
        return {
          title: info.title,
          pages,
          total: info.slides.length,
          url: "https://docs.google.com/presentation/d/" + presentationId,
        };
      },
    }),
  };
}
