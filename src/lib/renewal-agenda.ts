export const renewalPrefix = "Subscription estimates · ";

// A complete, read-only question about personal subscriptions. Requests
// for charge history, payments or cancellation have different semantics.
export function renewalRequest(text: string) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/[?.!]$/, "")
    .replace(/[ \t]+/g, " ");
  if (
    /^(?:which|what) (?:of my |my )?subscriptions (?:renew|will renew|are renewing|are due(?: to renew)?) this week$/.test(
      q,
    ) ||
    /^(?:please )?(?:show|list)(?: me)? (?:my )?(?:subscription renewals (?:for )?this week|this week['’]s subscription renewals)$/.test(
      q,
    )
  )
    return { hinglish: false };
  if (
    /^iss? (?:hafte|week) (?:mein )?(?:meri )?kaun(?:[- ]kaun)? ?si subscriptions? renew (?:hongi|hogi|ho rahi (?:hai|hain))$/.test(
      q,
    ) ||
    /^(?:meri )?iss? (?:hafte|week) (?:ke |ki )?(?:meri )?subscription renewals (?:dikhao|batao)$/.test(
      q,
    )
  )
    return { hinglish: true };
}
