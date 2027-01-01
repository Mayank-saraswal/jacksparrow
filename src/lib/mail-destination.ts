export function mailDestination(
  thread: unknown,
  workspace: boolean,
): { redirect: string } | { id: string } {
  if (workspace) return { redirect: "/dashboard" };
  if (typeof thread !== "string" || !/^[-a-zA-Z0-9_=+]{1,512}$/.test(thread))
    return { redirect: "/dashboard?mail=priorities" };
  return { id: thread };
}
