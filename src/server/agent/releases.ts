import "server-only";
import { z } from "zod";
import { githubRepository } from "@/lib/goal";

const release = z.object({
  id: z.number().int().positive(),
  tag_name: z.string().trim().min(1).max(160),
  draft: z.literal(false),
  prerelease: z.literal(false),
  published_at: z.string().datetime({ offset: true }),
});

// Explicit public repository only. No auth headers, redirects, user-provided
// hosts, private release descriptions, downloads or release instructions.
export async function checkRelease(repository: string, baseline?: string) {
  const repo = githubRepository.parse(repository);
  const api = "https://api.github.com/repos/" + repo;
  const fetchPublic = (url: string) =>
    fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Hedwigs-release-watch",
      },
      signal: AbortSignal.timeout(6000),
      redirect: "error",
      cache: "no-store",
    });
  const res = await fetchPublic(api + "/releases/latest");
  if (res.status === 404) {
    // GitHub uses the same status for an inaccessible repo and no releases.
    const check = await fetchPublic(api);
    if (!check.ok) throw Error("Public repository unavailable");
    const result = z
      .object({ full_name: z.string(), private: z.literal(false) })
      .parse(await check.json());
    if (result.full_name.toLowerCase() !== repo)
      throw Error("Repository mismatch");
    return { baseline: baseline ?? "none", message: null };
  }
  if (!res.ok) throw Error("Could not verify latest release");
  const latest = release.parse(await res.json());
  const time = Date.parse(latest.published_at);
  const stamp = String(time) + "/" + latest.id;
  if (
    baseline &&
    baseline !== "none" &&
    (baseline === stamp || Number(baseline.split("/")[0]) >= time)
  )
    return { baseline, message: null };
  return {
    baseline: stamp,
    message: baseline ? releaseMessage(repo, latest.tag_name) : null,
  };
}

export function releaseMessage(repo: string, tag: string) {
  const url =
    "https://github.com/" + repo + "/releases/tag/" + encodeURIComponent(tag);
  const label = tag.replace(/[^a-zA-Z0-9.+_-]/g, " ");
  return (
    "New release · " + repo + " · " + label + "\n\n[View release](" + url + ")"
  );
}
