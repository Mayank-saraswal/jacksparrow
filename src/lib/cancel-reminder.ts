// Only an explicit reference to a single reminder. "Cancel" by itself
// could refer to a draft, a pending change or a different task.
export function cancelReminderRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[.!]$/, "")
    .replace(/[ \t]+/g, " ");
  if (/^(?:please )?cancel (?:this|that) reminder(?: please)?$/.test(q))
    return { action: "cancel", hinglish: false } as const;
  if (
    /^(?:please )?(?:wahi|wo|woh|usi|us|isi|is|ye|yeh) reminder (?:ko )?cancel (?:kar do|kardo|kr do|kro|karo)$/.test(
      q,
    )
  )
    return { action: "cancel", hinglish: true } as const;
}

export type CancelReminderRequest = NonNullable<
  ReturnType<typeof cancelReminderRequest>
>;
