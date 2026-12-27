import type { KeyBuilderContext } from "corsair/core";
import { z } from "zod";
import type { CloudInput, CloudPage, CloudPlugin } from "@/lib/cloud-request";
import { label } from "../agent/reader-label";
import { decodeCloudKey } from "./cloud-key";
import { readPage } from "./reader-page";

const empty = z.strictObject({});
const request = z.strictObject({ requestId: z.guid() });
const noErrors = z.object({
  error: z.never().optional(),
  errors: z.array(z.never()).optional(),
});
const name = z.string().trim().min(1).max(1024);
const region = z.string().regex(/^[a-z0-9-]{1,64}$/);
const named = z.object({ name });
const projects = z.array(named.extend({ region }));
const neon = z.object({
  projects: z
    .array(named.extend({ region_id: region, org_id: z.string().optional() }))
    .max(6),
  unavailable_project_ids: z.array(z.never()).optional(),
  pagination: z.object({ cursor: z.string().min(1).nullish() }).optional(),
});
const zone = z.object({
  name: z
    .string()
    .max(253)
    .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i),
  status: z.enum(["active", "initializing", "pending", "moved"]).optional(),
});
const zones = z.object({
  success: z.literal(true),
  result: z.array(zone).max(6),
  result_info: z
    .object({
      page: z.literal(1).optional(),
      total_pages: z.int().nonnegative().optional(),
      total_count: z.int().nonnegative().optional(),
    })
    .optional(),
});
const generation = z.object({
  request_id: z.guid(),
  status: z.enum([
    "queued",
    "in_progress",
    "completed",
    "failed",
    "nsfw",
    "canceled",
  ]),
});
const incidents = z.object({
  incidents: z
    .array(
      z.object({
        incident_number: z.int().positive(),
        status: z.enum(["triggered", "acknowledged", "resolved"]),
      }),
    )
    .max(6),
  more: z.boolean(),
});
const products = z.object({
  object: z.literal("list"),
  data: z
    .array(
      named.extend({ object: z.literal("product"), active: z.literal(true) }),
    )
    .max(6),
  has_more: z.boolean(),
});
const organizations = z.array(named).max(6);

function page(items: string[], more = false): CloudPage {
  return { items: items.slice(0, 5), more: more || items.length > 5 };
}

async function readCloud(id: CloudPlugin, key: string, input: CloudInput) {
  const { token, orgId } = decodeCloudKey(id, key);
  if (id !== "higgsfield") empty.parse(input);
  const get = async (url: string) => {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization:
          (id === "pagerduty"
            ? "Token token="
            : id === "higgsfield"
              ? "Key "
              : "Bearer ") + token,
        Accept:
          id === "pagerduty"
            ? "application/vnd.pagerduty+json;version=2"
            : "application/json",
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    const data = await readPage(response);
    // A failed Higgsfield job can include its own error. Never return that text.
    if (id !== "higgsfield" && !Array.isArray(data)) noErrors.parse(data);
    return { data, next: response.headers.get("link") };
  };
  const display = (value: string, detail?: string) => {
    if (value.includes(token) || detail?.includes(token))
      throw Error("Invalid label");
    return label(value, false) + (detail ? " · " + detail : "");
  };
  switch (id) {
    case "supabase": {
      const { data } = await get("https://api.supabase.com/v1/projects");
      return page(projects.parse(data).map((p) => display(p.name, p.region)));
    }
    case "neon": {
      if (!orgId) throw Error("Missing organization");
      const { data } = await get(
        "https://console.neon.tech/api/v2/projects?limit=6&org_id=" +
          encodeURIComponent(orgId),
      );
      const result = neon.parse(data);
      if (
        result.projects.some(
          (p) => p.org_id !== undefined && p.org_id !== orgId,
        )
      )
        throw Error("Different organization");
      // Neon can include a cursor on the last page. Look for a sixth item.
      return page(result.projects.map((p) => display(p.name, p.region_id)));
    }
    case "cloudflare": {
      const { data } = await get(
        "https://api.cloudflare.com/client/v4/zones?page=1&per_page=6&order=name&direction=asc",
      );
      const { result, result_info: info } = zones.parse(data);
      return page(
        result.map((z) => display(z.name, z.status)),
        (info?.total_pages ?? 0) > 1 ||
          (info?.total_count ?? 0) > result.length,
      );
    }
    case "higgsfield": {
      const requestId = request.parse(input).requestId.toLowerCase();
      const { data } = await get(
        "https://api.higgsfield.ai/requests/" + requestId + "/status",
      );
      const result = generation.parse(data);
      if (result.request_id.toLowerCase() !== requestId)
        throw Error("Different request");
      return page([result.status]);
    }
    case "sentry": {
      const { data, next } = await get(
        "https://sentry.io/api/0/organizations/?per_page=6",
      );
      // Sentry supplies a next URL even on the final page. Never follow it.
      const more = next
        ?.split(",")
        .some(
          (part) =>
            part.includes('rel="next"') && part.includes('results="true"'),
        );
      return page(
        organizations.parse(data).map((o) => display(o.name)),
        more,
      );
    }
    case "pagerduty": {
      const { data } = await get(
        "https://api.pagerduty.com/incidents?limit=6&sort_by=created_at:desc",
      );
      const result = incidents.parse(data);
      return page(
        result.incidents.map((i) => `#${i.incident_number} · ${i.status}`),
        result.more,
      );
    }
    case "stripe": {
      const { data } = await get(
        "https://api.stripe.com/v1/products?active=true&limit=6",
      );
      const result = products.parse(data);
      return page(
        result.data.map((p) => display(p.name)),
        result.has_more,
      );
    }
  }
}

export function cloudReader<Id extends CloudPlugin>(id: Id) {
  return {
    id,
    options: { authType: "api_key" as const },
    async keyBuilder(
      ctx: KeyBuilderContext<{ authType: "api_key" }>,
      source: "endpoint" | "webhook",
    ) {
      if (
        source !== "endpoint" ||
        ctx.authType !== "api_key" ||
        !ctx.tenantId ||
        ctx.tenantId === "default" ||
        ctx.tenantId.startsWith("org:")
      )
        throw Error("Unsupported cloud reader authorization");
      try {
        const key = await ctx.keys.get_api_key();
        if (!key) throw Error();
        return key;
      } catch {
        throw Error("Could not authorize cloud reader");
      }
    },
    // Do not log caller input or retry a failed read.
    errorHandlers: {
      DEFAULT: { match: () => true, handler: async () => ({ maxRetries: 0 }) },
    },
    endpointMeta: {
      "items.list": {
        riskLevel: "read" as const,
        description: "Read one cloud service page",
      },
    },
    endpoints: {
      items: {
        async list(
          { key }: { key: string },
          input: CloudInput,
        ): Promise<CloudPage> {
          try {
            return await readCloud(id, key, input);
          } catch {
            throw Error("Could not verify cloud reader results");
          }
        },
      },
    },
  };
}
