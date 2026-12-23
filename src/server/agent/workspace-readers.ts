import "server-only";
import { peopleAndSlides } from "./people-and-slides";
import { tool } from "ai";
import { z } from "zod";
import type { getTenant } from "@/server/corsair";

const fileId = z.string().regex(/^[a-zA-Z0-9_-]{8,180}$/);
const title = z.string().trim().min(1).max(160);
const driveList = z.object({
  files: z
    .array(
      z.object({
        id: fileId,
        name: z.string(),
        mimeType: z.string(),
        modifiedTime: z.string().optional(),
      }),
    )
    .max(10)
    .default([]),
  nextPageToken: z.string().optional(),
});
const doc = z.object({
  documentId: fileId,
  title: z.string().optional(),
  text: z.string(),
});
export async function readDocument(
  tenant: ReturnType<typeof getTenant>,
  documentId: string,
) {
  const result = doc.parse(
    await tenant.googledocs.api.documents.getDocumentPlaintext({
      documentId: fileId.parse(documentId),
    }),
  );
  if (result.documentId !== documentId) throw Error("Document mismatch");
  return result;
}
const cells = z.object({
  values: z
    .array(
      z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(12),
    )
    .max(25)
    .default([]),
});

// Turn-local capability. A file mentioned by an email or document is never
// accepted as the origin of another file read.
export function workspaceReaders(
  tenant: ReturnType<typeof getTenant>,
  request: string,
) {
  const ids = new Set(request.split(/[^a-zA-Z0-9_-]/));
  return {
    ...peopleAndSlides(tenant, request, ids),
    findDriveFiles: tool({
      description:
        "Search Google Drive by a nonempty part of a file name. Returns up to 10 recently modified files with original links. File metadata only.",
      inputSchema: z.object({ name: title }),
      execute: async ({ name }) => {
        const escaped = name.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
        const page = driveList.parse(
          await tenant.googledrive.api.files.list({
            q: "trashed = false and name contains '" + escaped + "'",
            pageSize: 10,
            orderBy: "modifiedTime desc",
          }),
        );
        const files = page.files.map((file) => {
          ids.add(file.id);
          return {
            ...file,
            url: "https://drive.google.com/open?id=" + file.id,
          };
        });
        return { files, more: Boolean(page.nextPageToken) };
      },
    }),
    readGoogleDoc: tool({
      description:
        "Read plain text from a Google Doc linked by the user or found in the current Drive search. Use offset for the next 8,000 characters. Cite the document link.",
      inputSchema: z.object({
        documentId: fileId,
        offset: z.number().int().min(0).max(72000).optional(),
      }),
      execute: async ({ documentId, offset = 0 }) => {
        if (!ids.has(documentId)) return { error: "Select a document" };
        const result = await readDocument(tenant, documentId);
        return {
          title: result.title,
          url: "https://docs.google.com/document/d/" + documentId,
          text: result.text.slice(offset, offset + 8000),
          more: offset + 8000 < result.text.length,
        };
      },
    }),
    readSheetCells: tool({
      description:
        "Read formatted Google Sheets cells from a spreadsheet linked by the user or found in the current Drive search. Supply tab name and an A1 range, at most 25 rows by 12 columns.",
      inputSchema: z.object({
        spreadsheetId: fileId,
        tab: z
          .string()
          .trim()
          .regex(/^[\p{L}\p{N} _.-]{1,80}$/u),
        range: z
          .string()
          .regex(/^[A-Z]{1,2}[1-9]\d{0,5}:[A-Z]{1,2}[1-9]\d{0,5}$/),
      }),
      execute: async ({ spreadsheetId, tab, range }) => {
        if (!ids.has(spreadsheetId)) return { error: "Select a spreadsheet" };
        const [start, end] = range.split(":").map((address) => {
          const letters = address.replace(/\d/g, "");
          return {
            row: Number(address.slice(letters.length)),
            col: [...letters].reduce(
              (n, c) => 26 * n + c.charCodeAt(0) - 64,
              0,
            ),
          };
        });
        if (
          !start ||
          !end ||
          end.row < start.row ||
          end.col < start.col ||
          end.row - start.row >= 25 ||
          end.col - start.col >= 12
        )
          return { error: "Use a smaller range" };
        const values = cells.parse(
          await tenant.googlesheets.api.sheets.getRows({
            spreadsheetId,
            range: "'" + tab + "'!" + range,
            valueRenderOption: "FORMATTED_VALUE",
          }),
        );
        return {
          tab,
          range,
          ...values,
          url: "https://docs.google.com/spreadsheets/d/" + spreadsheetId,
        };
      },
    }),
  };
}
