import { expect, it } from "vitest";
import {
  cloudPageExample,
  cloudPlugins,
  cloudTurn,
  isCloudPlugin,
  supabaseProjectStates,
  supabaseRegions,
  validCloudflareAccountId,
  validCloudflareZoneName,
  validNeonSearch,
  validSupabaseProjectName,
  validSupabaseProjectRef,
} from "./cloud-request";

const id = "89d6c110-7c69-46ce-b5f7-30b797262ab0";

it("accepts only the exact registered connector keys", () => {
  expect(cloudPlugins).toHaveLength(8);
  expect(cloudPlugins.every(isCloudPlugin)).toBe(true);
  for (const key of ["Stripe", " stripe", "neon/", "__proto__", "github"])
    expect(isCloudPlugin(key)).toBe(false);
});

it.each([
  ["Show my Supabase projects", "supabase", false],
  ["Mere Supabase projects dikhao", "supabase", true],
  ["  Could you please list  my NEON projects? ", "neon", false],
  ["Mujhe Neon ke projects dikha do", "neon", true],
  ["Show me my Cloudflare zones!", "cloudflare", false],
  ["Cloudflare ke zones list kro", "cloudflare", true],
  ["Cloudflare ke zones batao", "cloudflare", true],
  ["List Sentry organizations", "sentry", false],
  ["Meri Sentry organizations dikhao", "sentry", true],
  ["Show my PagerDuty incidents", "pagerduty", false],
  ["Mere PagerDuty incidents dikhao", "pagerduty", true],
  ["Show my active Stripe products", "stripe", false],
  ["List Stripe active products", "stripe", false],
  ["Stripe ke active products list karo", "stripe", true],
  ["Show my Granola notes", "granola", false],
  ["List my Granola notes", "granola", false],
  ["Show my Granola note titles", "granola", false],
  ["Mere Granola notes dikhao", "granola", true],
  ["Granola ke notes dikhao", "granola", true],
  ["Granola ke note titles batao", "granola", true],
] as const)("allows one named read for %s", (text, plugin, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({ plugin, hinglish });
});

it.each([
  ["Show my Neon projects with Postgres versions", false],
  ["List PostgreSQL versions for my Neon projects", false],
  ["Which Postgres versions are my Neon projects using?", false],
  ["Mere Neon projects ke Postgres versions batao", true],
  ["Neon ke projects ka PostgreSQL version dikhao", true],
] as const)(
  "requests the Postgres version for each Neon project in %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonVersions: true,
      hinglish,
    });
  },
);

it.each([
  ["Show my Sentry organizations in the EU", "EU", false],
  ["List Sentry orgs in US", "US", false],
  ["Could you please list my Sentry DE organisations?", "EU", false],
  ["Show Sentry US organizations", "US", false],
  ["Meri EU wali Sentry organizations dikhao", "EU", true],
  ["Mujhe Sentry ki US wali orgs batao", "US", true],
  ["Sentry organizations EU mein dikhao", "EU", true],
] as const)(
  "binds a single Sentry region for %s",
  (text, sentryRegion, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "sentry",
      sentryRegion,
      hinglish,
    });
  },
);

it.each([
  ["Show the next 5 Sentry organizations", false],
  ["List my next five Sentry organisations", false],
  ["Agle 5 Sentry organizations dikhao", true],
  ["Sentry ki agli paanch orgs batao", true],
] as const)("continues the previous Sentry list for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "sentry",
    next: true,
    hinglish,
  });
});

it.each([
  ["Show the next 5 active Stripe products", false],
  ["List my next five Stripe active products", false],
  ["Agle 5 active Stripe products dikhao", true],
  ["Stripe ke agle 5 active products batao", true],
] as const)("continues the active Stripe list for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "stripe",
    next: true,
    hinglish,
  });
});

it.each([
  ["Check my Stripe product prod_Orchid7x status", false],
  ["Is my Stripe product prod_Orchid7x active?", false],
  ["Show Stripe product prod_Orchid7x", false],
  ["Stripe product prod_Orchid7x ka status batao", true],
  ["Mera Stripe product prod_Orchid7x active hai kya?", true],
  ["Mujhe Stripe ke product prod_Orchid7x ka status dikhao", true],
] as const)("keeps the exact Stripe product ID for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "stripe",
    stripeProductId: "prod_Orchid7x",
    hinglish,
  });
});

it.each([
  "PROD_Orchid7x",
  "prod_",
  "prod_अ",
  "prod_Orchid７x",
  "prod_" + "A".repeat(65),
  "prod_Orchid7x\n",
  "prod_Orchid7x?expand[]=default_price",
  "prod_Orchid7x/price",
  "https://example.test/prod_Orchid7x",
  "price_Orchid7x",
  "rk_test_synthetic",
  "prod_Orchid7x and prod_Other",
  "prod_Orchid7x and activate it",
  "prod_Orchid7x page 2",
])("never turns invalid Stripe product input %j into a list", (term) => {
  const turn = cloudTurn("Check my Stripe product " + term);
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("product ID"),
  );
  expect(turn).not.toHaveProperty("plugin");
  expect(JSON.stringify(turn)).not.toMatch(/Orchid|synthetic|example\.test/);
});

it.each([
  ["Show my open PagerDuty incidents", "open", false],
  ["Show my PagerDuty open incidents", "open", false],
  ["Mere PagerDuty ke open incidents dikhao", "open", true],
  ["Pager Duty ke unresolved incidents dikhao", "open", true],
  ["List TRIGGERED Pager Duty incidents?", "triggered", false],
  ["PagerDuty ke acknowledged incidents batao", "acknowledged", true],
  ["Show my PagerDuty resolved incidents", "resolved", false],
] as const)(
  "binds one PagerDuty filter for %s",
  (text, incidentStatus, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "pagerduty",
      incidentStatus,
      hinglish,
    });
  },
);

it.each([
  ["Show my high-urgency open PagerDuty incidents", "high", "open", false],
  [
    "Mere PagerDuty ke open high urgency incidents dikhao",
    "high",
    "open",
    true,
  ],
  ["List low urgency Pager Duty incidents", "low", undefined, false],
  [
    "PagerDuty ke low-urgency resolved incidents batao",
    "low",
    "resolved",
    true,
  ],
] as const)(
  "binds an explicit PagerDuty urgency for %s",
  (text, incidentUrgency, incidentStatus, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "pagerduty",
      incidentUrgency,
      ...(incidentStatus && { incidentStatus }),
      hinglish,
    });
  },
);

it.each([
  ["Show the next 5 PagerDuty incidents", false],
  ["Agle 5 PagerDuty incidents dikhao", true],
  ["PagerDuty ke agle paanch incidents batao", true],
] as const)(
  "continues only the previous PagerDuty list for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "pagerduty",
      next: true,
      hinglish,
    });
  },
);

it.each([
  "Show my high priority PagerDuty incidents",
  "Show the next 5 resolved PagerDuty incidents",
  "Show the next 5 PagerDuty incidents and acknowledge them",
  "Next PagerDuty incidents offset=5",
  "Agle 5 PagerDuty incidents dikhao\n",
  "Show the next 10 PagerDuty incidents",
  "Show my high urgency\nPagerDuty incidents",
  "List high urgency pending PagerDuty incidents",
  "Show open low urgency resolved PagerDuty incidents",
  "Show my PagerDuty high urgency low urgency incidents",
  "PagerDuty ke high urgency incidents resolve karo",
  "Show my high urgency PagerDuty incident #1763",
])("does not broaden ambiguous PagerDuty commands for %s", (text) => {
  expect(cloudTurn(text)).toHaveProperty("clarification");
});

it.each([
  ["Check PagerDuty incident #1763", 1763, false],
  ["Show my PagerDuty incident #1763 status", 1763, false],
  ["Check the status of PagerDuty incident #1763", 1763, false],
  ["What is the status of PagerDuty incident #1763?", 1763, false],
  ["What's the status of my Pager Duty incident 1763?", 1763, false],
  ["PagerDuty incident #1763 ka status kya hai?", 1763, true],
  ["Check PagerDuty incident 9007199254740991", Number.MAX_SAFE_INTEGER, false],
  ["PagerDuty incident #1763 ka status batao", 1763, true],
  ["Mere Pager Duty incident #1763 ka status dikhao", 1763, true],
  ["PagerDuty ke incident 1 check karo", 1, true],
] as const)(
  "binds one exact PagerDuty incident for %s",
  (text, incidentNumber, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "pagerduty",
      incidentNumber,
      hinglish,
    });
  },
);

it.each([
  ["Has my PagerDuty incident status changed?", false],
  ["Did the Pager Duty incident status change?", false],
  ["Recheck PagerDuty incident status", false],
  ["Mere PagerDuty incident ka status badla kya?", true],
  ["Kya PagerDuty incident ka status change hua hai?", true],
  ["PagerDuty incident ka status dobara check karo", true],
] as const)(
  "requests one PagerDuty status comparison for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "pagerduty",
      recheckIncident: true,
      hinglish,
    });
  },
);

it.each([
  "Has my PagerDuty incident status changed? Resolve it",
  "Recheck PagerDuty incident status and acknowledge it",
  "Recheck PagerDuty incident status for #1763",
  "Recheck PagerDuty incident status\n",
  "PagerDuty incident ka status badla",
  "PagerDuty incident ka status badla kya aur title dikhao",
  "Check PagerDuty incident #0",
  "Check PagerDuty incident #01763",
  "Check PagerDuty incident #-1763",
  "Check PagerDuty incident 1.5",
  "Check PagerDuty incident #9007199254740992",
  "Check PagerDuty incident #1763 and #1764",
  "Check PagerDuty incident https://example.test/1763",
  "Show my PagerDuty incident #1763 title",
  "Show my open PagerDuty incident #1763",
  "Do not check PagerDuty incident #1763",
  "PagerDuty incident #1763 ka status mat dikhao",
  "PagerDuty incident #1763 dikhao aur resolve karo",
  "PagerDuty incident #1763 ka status kya hai aur title dikhao",
])(
  "clarifies without exposing or broadening an incident lookup for %s",
  (text) => {
    const turn = cloudTurn(text);
    expect(turn).not.toHaveProperty("plugin");
    expect(turn).toHaveProperty(
      "clarification",
      expect.stringContaining("#<number>"),
    );
    expect(JSON.stringify(turn)).not.toMatch(/\d/);
  },
);

it.each([
  ["Show my pending PagerDuty incidents", "Show my open PagerDuty incidents"],
  ["PagerDuty incidents resolve karo", "PagerDuty ke open incidents dikhao"],
])("offers a read-only correction for %s", (text, example) => {
  expect(cloudTurn(text)).toHaveProperty(
    "clarification",
    expect.stringContaining(example),
  );
  expect(cloudTurn(example)).toMatchObject({
    plugin: "pagerduty",
    incidentStatus: "open",
  });
});

it.each([
  ["Show my Granola notes using grn_synthetic", false],
  ["Show my Granola notes from today using grn_synthetic", false],
  ["Show the next 5 Granola notes using grn_synthetic", false],
  ["How do I use my Granola key grn_synthetic?", false],
  ["Granola ke notes grn_synthetic se dikhao", true],
] as const)(
  "keeps a pasted Granola key out of the reply for %s",
  (text, hinglish) => {
    const turn = cloudTurn(text);
    expect(turn).toHaveProperty("hinglish", hinglish);
    expect(turn).not.toHaveProperty("plugin");
    expect(turn).toHaveProperty(
      "clarification",
      expect.stringContaining("Connectors"),
    );
    expect(JSON.stringify(turn)).not.toContain("grn_synthetic");
  },
);

it.each([
  ["Show my Granola notes from today", "today", false],
  ["Show my Granola notes from yesterday", "yesterday", false],
  ["List my Granola notes for yesterday", "yesterday", false],
  ["Could you please show me today's Granola note titles?", "today", false],
  ["Show my Granola note titles yesterday", "yesterday", false],
  ["Aaj ke Granola notes dikhao", "today", true],
  ["Mujhe Granola ke aaj ke note titles batao", "today", true],
  ["Beete kal ke Granola notes dikhao", "yesterday", true],
  ["Mere Granola ke beete kal ke notes dikha do", "yesterday", true],
] as const)(
  "requests one local day of Granola titles for %s",
  (text, period, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "granola",
      period,
      hinglish,
    });
  },
);

it("asks for an explicit past day before reading Granola for kal", () => {
  const turn = cloudTurn("Kal ke Granola notes dikhao");
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("Beete kal"),
  );
});

it.each([
  ["Show the next 5 Granola notes", false],
  ["Please list my next five Granola note titles?", false],
  ["Next Granola notes", false],
  ["Agle 5 Granola notes dikhao", true],
  ["Granola ke agle paanch notes dikha do", true],
  ["Mujhe agle panch Granola note titles batao", true],
] as const)("requests only a Granola continuation for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "granola",
    next: true,
    hinglish,
  });
});

it.each([
  ["How many of my Neon projects use PostgreSQL 16?", 16, false],
  ["How many Neon projects are on Postgres 14?", 14, false],
  ["Count my Neon projects using Postgres 15", 15, false],
  ["Could you please count Neon projects on PostgreSQL 19?", 19, false],
  ["Mere kitne Neon projects Postgres 16 par hain?", 16, true],
  ["PostgreSQL 17 pe kitne Neon projects hain?", 17, true],
  ["Postgres 18 par mere kitne Neon projects hai?", 18, true],
] as const)(
  "counts one Neon major version for %s",
  (text, neonMajor, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonCount: true,
      neonMajor,
      hinglish,
    });
  },
);

it.each([
  ["Count my Neon projects on Postgres 16 in Singapore", "aws-ap-southeast-1", 16, false],
  ["How many of my Neon projects in Singapore use PostgreSQL 16?", "aws-ap-southeast-1", 16, false],
  ["How many Neon projects are running Postgres 17 in São Paulo?", "aws-sa-east-1", 17, false],
  ["Please count Neon projects in AWS-EU-WEST-2 using Postgres 14", "aws-eu-west-2", 14, false],
  ["Singapore mein mere kitne Neon projects Postgres 16 par hain?", "aws-ap-southeast-1", 16, true],
  ["Mere kitne Neon projects N. Virginia mein PostgreSQL 18 pe hain?", "aws-us-east-1", 18, true],
] as const)(
  "counts a Neon major version within one region for %s",
  (text, neonRegion, neonMajor, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonCount: true,
      neonRegion,
      neonMajor,
      hinglish,
    });
  },
);

it.each([
  "Count my Neon projects on Postgres 13",
  "Count my Neon projects on Postgres 20",
  "Count my Neon projects on PostgreSQL 16.2",
  "Count my Neon projects on Postgres 016",
  "Count my Neon projects on Postgres 16\n",
  "How many Neon projects use Postgres 16 or 17?",
  "Count my Neon projects on Postgres 16 in Singapore and Oregon",
  "Count my Neon projects on Postgres 16 in Singapore and email them",
  "Count my Neon projects in Singapore on PostgreSQL 16.2",
  "How many Neon projects in Mumbai use Postgres 16?",
  "How many Neon projects in Singapore use Postgres 16 or 17?",
  "How many Neon projects in Singapore use Postgres 16?\n",
  "Singapore mein kitne Neon projects Postgres 20 par hain?",
  "Singapore mein kitne Neon projects Postgres 16 par hain aur upgrade karo",
  'Count my Neon projects matching "Orchid" on Postgres 16',
  "Postgres 16 pe kitne Neon projects hain aur upgrade karo",
])("clarifies unsupported Neon version filters for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("clarification");
});

it.each([
  ["Count my Neon projects by Postgres version", false],
  ["Could you please count Neon projects by PostgreSQL version?", false],
  ["How many of my Neon projects use each Postgres version?", false],
  ["Mere Neon projects ka Postgres version wise count batao", true],
  ["Mujhe Neon ke projects ka PostgreSQL version-wise count dikhao", true],
  ["Har Postgres version par kitne Neon projects hain?", true],
] as const)(
  "counts Neon projects by Postgres version in %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonVersionCounts: true,
      hinglish,
    });
  },
);

it.each([
  ['Count my Neon projects matching "demo" by Postgres version', "demo", false],
  [
    'Count my Neon projects by PostgreSQL version matching "Orchid API"',
    "Orchid API",
    false,
  ],
  [
    "How many Neon projects matching “prod-2” use each Postgres version?",
    "prod-2",
    false,
  ],
  [
    'Har Postgres version par kitne Neon projects "Orchid API" se match karte hain?',
    "Orchid API",
    true,
  ],
  [
    "Mere Neon projects mein “prod-2” ka PostgreSQL version-wise count batao",
    "prod-2",
    true,
  ],
] as const)(
  "groups Neon matches by version for %s",
  (text, search, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonVersionCounts: true,
      search,
      hinglish,
    });
  },
);

it("keeps the filter in the example for rejected Neon version queries", () => {
  const turn = cloudTurn(
    'Count my Neon projects matching "Orchid" by Postgres version and upgrade them',
  );
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining('matching "demo" by Postgres version'),
  );
  expect(JSON.stringify(turn)).not.toContain("Orchid");
});

it.each([
  [
    "Count my Neon projects in Singapore by PostgreSQL version",
    "aws-ap-southeast-1",
    false,
  ],
  ["Count Neon projects by Postgres version in AZURE-GWC", "azure-gwc", false],
  [
    "How many of my Neon projects in São Paulo use each Postgres version?",
    "aws-sa-east-1",
    false,
  ],
  [
    "Singapore mein mere Neon projects ka Postgres version wise count batao",
    "aws-ap-southeast-1",
    true,
  ],
  [
    "Oregon mein har PostgreSQL version par kitne Neon projects hain?",
    "aws-us-west-2",
    true,
  ],
] as const)(
  "groups versions only in the requested Neon region for %s",
  (text, neonRegion, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonVersionCounts: true,
      neonRegion,
      hinglish,
    });
  },
);

it.each([
  "Count Neon projects in Singapore and Oregon by Postgres version",
  "Count Neon projects by Postgres version in Singapore and upgrade them",
  "Count Neon projects in Singapore by Postgres version\n",
  "Count Neon projects in aws-ap-southeast-1&org_id=other by Postgres version",
  'Count Neon projects matching "demo" in Singapore by Postgres version',
  "Oregon mein har Postgres version par kitne Neon projects hain aur names batao",
])("refuses mixed or ambiguous Neon breakdowns for %s", (text) => {
  expect(cloudTurn(text)).toHaveProperty("clarification");
});

it("clarifies unsupported Neon version counts without suggesting a named list", () => {
  const turn = cloudTurn(
    "Count my Neon projects by Postgres version in Mumbai",
  );
  expect(turn).toStrictEqual({
    hinglish: false,
    clarification:
      "No apps accessed. Use one supported region, like “Count my Neon projects in Singapore by Postgres version”.",
  });
});

it.each([
  ["Count my Neon projects by region", false],
  ["How many Neon projects do I have in each region?", false],
  ["Could you please count NEON projects by region?", false],
  ["Mere Neon projects ka region wise count batao", true],
  ["Mujhe Neon ke projects ka region-wise count dikhao", true],
  ["Har region mein mere kitne Neon projects hain?", true],
] as const)("counts Neon projects by region for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "neon",
    neonRegionCounts: true,
    hinglish,
  });
});

it.each([
  ["Count my Neon projects", false],
  ["How many Neon projects do I have?", false],
  ["Can you please count my Neon projects?", false],
  ["Mere kitne Neon projects hain?", true],
  ["Neon mein mere kitne projects hain?", true],
  ["Mujhe Neon ke projects ka total count batao", true],
  ["Mere Neon projects ka count dikhao", true],
] as const)("asks only for the visible Neon total for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "neon",
    neonCount: true,
    hinglish,
  });
});

it.each([
  ['Count my Neon projects matching "Orchid"', "Orchid", false],
  ["How many of my Neon projects match “Orchid API”?", "Orchid API", false],
  ['How many Neon projects match "prod-2"?', "prod-2", false],
  [
    'Mere kitne Neon projects "Orchid API" se match karte hain?',
    "Orchid API",
    true,
  ],
  [
    "Mere Neon projects mein “Orchid” se kitne match hote hain?",
    "Orchid",
    true,
  ],
] as const)(
  "counts only the quoted Neon matches for %s",
  (text, search, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      search,
      neonCount: true,
      hinglish,
    });
  },
);

it.each([
  [
    'Count my Neon projects matching "Orchid API" by region',
    "Orchid API",
    false,
  ],
  ['Count my Neon projects by region matching "Orchid"', "Orchid", false],
  ["How many Neon projects match “prod-2” in each region?", "prod-2", false],
  [
    'Har region mein mere kitne Neon projects "Orchid API" se match karte hain?',
    "Orchid API",
    true,
  ],
  [
    "Mere Neon projects mein “Orchid” ka region-wise count batao",
    "Orchid",
    true,
  ],
] as const)(
  "counts Neon matches by region for %s",
  (text, search, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonRegionCounts: true,
      search,
      hinglish,
    });
  },
);

it.each([
  ["Count my Neon projects in Singapore", "aws-ap-southeast-1", false],
  ["How many Neon projects do I have in São Paulo?", "aws-sa-east-1", false],
  [
    "How many of my Neon projects are in AWS-EU-WEST-2?",
    "aws-eu-west-2",
    false,
  ],
  ["How many Neon projects in Oregon?", "aws-us-west-2", false],
  ["How many Neon projects are there in Ohio?", "aws-us-east-2", false],
  ["Please count Neon projects in N. Virginia", "aws-us-east-1", false],
  ["Singapore mein mere kitne Neon projects hain?", "aws-ap-southeast-1", true],
  ["Mere kitne Neon projects Frankfurt mein hain?", "aws-eu-central-1", true],
  ["Azure-GWC mein kitne Neon projects hain?", "azure-gwc", true],
  ["Mere Neon projects ka count Sydney mein batao", "aws-ap-southeast-2", true],
] as const)(
  "counts only one Neon region for %s",
  (text, neonRegion, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "neon",
      neonCount: true,
      neonRegion,
      hinglish,
    });
  },
);

it.each([
  "Count my Neon projects in Singapore and London",
  "Count my Neon projects in Singapore and send names",
  "Count my Neon projects in Singapore\n",
  "Count my Neon projects in Mumbai",
  "Count my Neon projects in aws-us-east-1&org_id=other",
  "Singapore mein kitne Neon projects hain aur delete karo",
  'Count my Neon projects matching "demo" in Singapore',
  "Count my Neon projects in Singapore page 2",
  "Count my Neon projects page 2",
  "Count my Neon projects matching Orchid",
  'Count my Neon projects matching “Orchid"',
  'Count my Neon projects matching "Orchid" and show names',
  'Count my Neon projects matching "Orchid" page 2',
  'Count my Neon projects matching "Orchid"\n',
  'Count my Neon projects matching "Orchid" or "Rose"',
  'Mere kitne Neon projects "Orchid" se match karte hain aur email karo',
  "Count my Neon projects\n",
  "Mere Neon projects ka count mat batao",
  "Mere kitne Neon projects hain aur names bhi dikhao",
  "Count my Neon projects by region in Singapore",
  'Count my Neon projects by region matching "Orchid" or "Rose"',
  'Count my Neon projects matching "Orchid" by region page 2',
  'Count my Neon projects matching "Orchid" by region\n',
  'Count my Neon projects matching "Orchid" by region and email them',
  'Count my Neon projects matching "Orchid" by region in Singapore',
  'Count my Neon projects matching "Orchid&org_id=other" by region',
  'Mere Neon projects mein "Orchid" ka region wise count mat batao',
  "Count my Neon projects by region page 2",
  "Count my Neon projects by region and email them",
  "Count my Neon projects by region\n",
  "Mere Neon projects ka region wise count mat batao",
  "Har region mein mere kitne Neon projects hain aur names bhi dikhao",
])("does not widen an unsupported Neon count for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("region"),
  );
  expect(JSON.stringify(turn)).not.toMatch(/Orchid|Singapore/);
});

it.each([
  ["Show the next 5 Neon projects", false],
  ["Show my next Neon projects", false],
  ["Next five Neon projects", false],
  ["Please show me the next  5 NEON projects?", false],
  ["Agle 5 Neon projects dikhao", true],
  ["Neon ke agle projects dikhao", true],
  ["Mujhe agle paanch Neon projects dikha do!", true],
  ["Neon ke next 5 projects batao", true],
] as const)("requests only a Neon continuation for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "neon",
    next: true,
    hinglish,
  });
});

it.each([
  "Show the next 6 Neon projects",
  "Neon ke agle 05 projects dikhao",
  "Don't show my next Neon projects",
  "Agle 5 Neon projects mat dikhao",
  "Show the next 5 Neon projects page 2",
  'Show the next Neon projects matching "Orchid"',
  'Neon ke agle projects mein "Orchid" dhoondo',
  "Show the next Neon projects and email them",
  "Agle 5 Neon projects dikhao aur delete karo",
  "Next 5 Neon projects\n",
  "Next 5 Neon projects cursor=private",
])("clarifies instead of changing the Neon scope for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("5 Neon projects"),
  );
  expect(JSON.stringify(turn)).not.toMatch(/Orchid|private/);
});

it.each([
  ['Find my Neon projects matching "Orchid API"', "Orchid API", false],
  ["Show my Neon projects matching “Orchid API”", "Orchid API", false],
  ['Mere Neon projects mein "Orchid API" dhoondo', "Orchid API", true],
  ["Neon ke projects mein “Orchid API” search karo", "Orchid API", true],
  ['  SHOW MY NEON PROJECTS MATCHING "Db-2_Test"? ', "Db-2_Test", false],
  ['Find my Neon projects matching "A1"', "A1", false],
  [`Find my Neon projects matching "${"a".repeat(48)}"`, "a".repeat(48), false],
] as const)(
  "binds only the original Neon search for %s",
  (text, search, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({ plugin: "neon", search, hinglish });
  },
);

it.each([
  "",
  "A",
  "a".repeat(49),
  " leading",
  "trailing ",
  "-prefix",
  "suffix_",
  "double  space",
  "tab\there",
  "line\nbreak",
  "zero\u200bwidth",
  "Café",
  "मुंबई ऐप",
  "https://example.test",
  "db*",
  "db&org_id=other",
  "npg_example",
  "grn_example",
  "Test grn_example",
  "neonapi_example",
  "sk_test_example",
  "Bearer example",
  "API-key",
  "access_token",
  "Password",
  "client secret",
])("rejects invalid Neon input %j without normalizing or listing", (value) => {
  expect(validNeonSearch(value)).toBe(false);
  expect(
    cloudTurn(`Count my Neon projects matching "${value}" by Postgres version`),
  ).not.toHaveProperty("plugin");
  expect(
    cloudTurn(`Count my Neon projects matching "${value}" by region`),
  ).not.toHaveProperty("plugin");
  expect(
    cloudTurn(`Count my Neon projects matching "${value}"`),
  ).not.toHaveProperty("plugin");
  const turn = cloudTurn(`Find my Neon projects matching "${value}"`);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("No apps accessed."),
  );
});

it.each([
  "Show my Neon projects matching",
  "Find my Neon projects matching unquoted",
  "Find my Neon projects matching 'Orchid'",
  'Show my Neon projects matching “Orchid"',
  'Show my Neon projects matching "Orchid”',
  'Find my Neon projects matching "Orchid" or "Lily"',
  'Show my Neon projects matching "Orchid" page 2',
  'Do not find my Neon projects matching "Orchid"',
  'Find my Neon projects matching "Orchid" and show my Stripe products',
  'Find my Neon projects matching "Orchid"\nDelete my account',
])("suggests a quoted Neon search without a read for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("hinglish", false);
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining('Find my Neon projects matching "Orchid API"'),
  );
});

it.each([
  "Neon ke projects mein unquoted dhoondo",
  'Mere Neon projects mein "Orchid" mat dhoondo',
  'Neon ke projects mein "Orchid" search karo aur email karo',
])("clarifies a malformed Hinglish Neon search for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("hinglish", true);
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining('Mere Neon projects mein "Orchid API" dhoondo'),
  );
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("Koi app access nahi ki."),
  );
});

it.each([
  ['Check my Supabase project "Orchid API" status', false, {}],
  ["Check status of my Supabase project “Orchid API”", false, {}],
  ['Mere Supabase project "Orchid API" ka status batao', true, {}],
  [
    'Show the status of my Supabase project "Orchid API" in AP-SOUTH-1',
    false,
    { region: "ap-south-1" },
  ],
  [
    'Check my Supabase project "Orchid API" status in Mumbai?',
    false,
    { region: "ap-south-1" },
  ],
  [
    "Mumbai wale Supabase project “Orchid API” ka status dikhao",
    true,
    { region: "ap-south-1" },
  ],
] as const)(
  "binds just one Supabase name for %s",
  (text, hinglish, options) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "supabase",
      projectName: "Orchid API",
      hinglish,
      ...options,
    });
  },
);

const projectRef = "abcdefghijklmnopqrst";
it.each([
  ["Check my Supabase project ref " + projectRef + " status", false],
  [
    "Show the status of my Supabase project reference " + projectRef + "?",
    false,
  ],
  ["Supabase project ref " + projectRef + " ka status batao", true],
  ["Mere Supabase project ref " + projectRef + " ka status dikhao", true],
] as const)("checks one Supabase project ref for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "supabase",
    projectRef,
    hinglish,
  });
});

it.each([
  projectRef.slice(1),
  projectRef + "u",
  projectRef.toUpperCase(),
  projectRef.slice(1) + "0",
  projectRef + "\n",
  " " + projectRef,
  "https://" + projectRef + ".supabase.co",
  "sbp_synthetic_key",
])("rejects malformed project ref %j without echoing it", (ref) => {
  expect(validSupabaseProjectRef(ref)).toBe(false);
  const turn = cloudTurn("Check my Supabase project ref " + ref + " status");
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("Never paste keys"),
  );
  expect(JSON.stringify(turn)).not.toContain(ref.trim());
});

it.each([
  ["Has my Supabase project status changed?", false],
  ["Did the Supabase project status change?", false],
  ["Recheck my Supabase project status", false],
  ["Mere Supabase project ka status badla kya?", true],
  ["Kya Supabase project ka status change hua hai", true],
  ["Supabase project ka status dobara check karo", true],
] as const)(
  "requests only a Supabase project recheck for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "supabase",
      recheckProject: true,
      hinglish,
    });
  },
);

const byRef = "Check Supabase project ref " + projectRef + " status";
it.each([
  "Recheck my Supabase project status in Mumbai",
  "Has my Supabase project status changed? Restart it",
  "Has my Supabase project status changed?\n",
  "Mere Supabase project ka status badla hai.",
  "Supabase project ka status dobara check mat karo",
  "Recheck Supabase project status " + projectRef,
  "Recheck Supabase project ref " + projectRef.slice(1) + " status",
  byRef + " in Mumbai",
  byRef + " page 1",
  byRef + "es",
  byRef + " and email it",
  byRef + "\n",
  byRef.replace("project ref", 'project "Orchid" ref'),
  "Supabase project ref " + projectRef + " ka status mat dikhao",
])("does not widen a Supabase ref request for %j", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("clarification");
  expect(JSON.stringify(turn)).not.toContain(projectRef);
});

it("keeps a quoted Devanagari name and the Mumbai region together", () => {
  expect(
    cloudTurn("Mumbai wale Supabase project “क़िला API” ka status dikhao"),
  ).toStrictEqual({
    plugin: "supabase",
    projectName: "क़िला API",
    region: "ap-south-1",
    hinglish: true,
  });
});

it.each([
  "A1",
  "DB-2_Test",
  "a".repeat(48),
  "मुंबई ऐप",
  "क़िला-API_२",
  "क़".repeat(24), // Each precomposed qa expands to two code points in NFC.
])("retains the spelling of a Supabase project named %s", (projectName) => {
  expect(
    cloudTurn(`Check my Supabase project "${projectName}" status`),
  ).toStrictEqual({ plugin: "supabase", projectName, hinglish: false });
});

it.each([
  "",
  "A",
  "a".repeat(49),
  "Orchid  API",
  "Orchid _API",
  "Orchid_ API",
  "Orchid__API",
  "Orchid-_API",
  "Orchid\nAPI",
  "Orchid\u200bAPI",
  "Orchid*",
  "क",
  "Key", // NFC would convert the Kelvin sign to an ASCII K.
  "मुंबई।ऐप",
  "मुंबई_-ऐप",
  "मुंबई secret-key",
  "क़".repeat(25),
  "मुंबईAPI",
  "APIमुंबई",
  "A\u093f",
  "२\u093e",
  "\u093fनाम",
  "मुंबई_\u093fऐप",
  "मुंबई\u200dऐप",
  "मुंबई\u202eऐप",
  "मुंबई sbp_example",
  "मुंबई sb_publishable_example",
  "sbp_example",
  "sb_publishable_example",
  "Test sb_secret_example",
  "Bearer example",
])("refuses unsafe project names %j before a Supabase read", (name) => {
  expect(validSupabaseProjectName(name)).toBe(false);
  const turn = cloudTurn(`Check my Supabase project "${name}" status`);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("clarification");
  expect(JSON.stringify(turn)).not.toContain("example");
});

it.each([
  "Check Supabase project Orchid status",
  'Check my Supabase project “Orchid" status',
  'Check Supabase project "Orchid" or "Lily" status',
  'Check Supabase project "Orchid" status page 1',
  'Check Supabase project "Orchid" status in Europe',
  'Check Supabase project "Orchid" status in Mumbai and Singapore',
  'Check Supabase project "Orchid" status and email it',
  'Supabase project "मुंबई ऐप" ka status dikhao aur email karo',
  'Mere Supabase project "Orchid" ka status mat batao',
  'APAC wale Supabase project "Orchid" ka status dikhao',
  'Supabase project "Orchid" ka status batao aur delete karo',
])("clarifies a malformed named status request for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining('"My App"'),
  );
  expect(JSON.stringify(turn)).not.toContain("Orchid");
});

it.each([
  ["Count my Supabase projects", false, {}],
  [
    "How many of my Supabase projects have failed operations?",
    false,
    { projectStatus: "failed operations" },
  ],
  [
    "Mere Supabase projects mein kitne healthy hain?",
    true,
    { projectStatus: "ACTIVE_HEALTHY" },
  ],
  [
    "How many Supabase projects do I have in Singapore?",
    false,
    { region: "ap-southeast-1" },
  ],
  ["Mere kitne Supabase projects hain?", true, {}],
  [
    "Mere Frankfurt wale Supabase projects ka count batao",
    true,
    { region: "eu-central-1" },
  ],
  [
    "Count my INACTIVE Supabase projects in us-east-1",
    false,
    { region: "us-east-1", projectStatus: "INACTIVE" },
  ],
  [
    "Count my Supabase projects with failed operations in Mumbai",
    false,
    { region: "ap-south-1", projectStatus: "failed operations" },
  ],
  [
    "Mumbai mein kitne failed operations wale Supabase projects hain?",
    true,
    { region: "ap-south-1", projectStatus: "failed operations" },
  ],
  [
    "How many of my Supabase projects are unhealthy in Mumbai?",
    false,
    { region: "ap-south-1", projectStatus: "ACTIVE_UNHEALTHY" },
  ],
  [
    "Mumbai mein mere kitne Supabase projects unhealthy hain?",
    true,
    { region: "ap-south-1", projectStatus: "ACTIVE_UNHEALTHY" },
  ],
  [
    "How many of my Supabase projects in Mumbai are unhealthy or failed?",
    false,
    { region: "ap-south-1", projectStatus: "unhealthy or failed" },
  ],
  [
    "Mere kitne unhealthy ya failed Supabase projects hain?",
    true,
    { projectStatus: "unhealthy or failed" },
  ],
] as const)(
  "requests one scoped Supabase total for %s",
  (text, hinglish, scope) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "supabase",
      supabaseCount: true,
      hinglish,
      ...scope,
    });
  },
);

it.each([
  ["Show those Supabase projects", false],
  ["List those Supabase projects.", false],
  ["Wahi Supabase projects dikhao", true],
  ["Mujhe woh Supabase projects dikhao", true],
] as const)("requests a Supabase count follow-up for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "supabase",
    countedProjects: true,
    hinglish,
  });
});

it.each([
  "Count my failed Supabase projects",
  "Show those Supabase projects in Mumbai",
  "Show those Supabase projects page 2",
  "Show those Supabase projects and send them",
  "Wahi Supabase projects mat dikhao",
  "Wahi Supabase projects dikhao aur restart karo",
  "Show those Supabase projects\n",
  "How many of my Supabase projects are not healthy?",
  "Count my Supabase projects with failed operations in Pune",
  "How many of my Supabase projects in Mumbai are healthy in Singapore?",
  "Count my healthy Supabase projects with failed operations",
  "Count my Supabase projects in us-east-1 page 2",
  "Count my Supabase projects\n",
  "Mere kitne Supabase projects healthy ya failed hain?",
  "Mere Mumbai wale Supabase projects ka count mat batao",
  "Mumbai mein kitne Supabase projects hain aur unko restart karo",
])(
  "clarifies unsupported Supabase count scope for %s without reading",
  (text) => {
    expect(cloudTurn(text)).toHaveProperty("clarification");
  },
);

it.each([
  ["Count my Supabase projects by region", false, {}],
  [
    "Count my Supabase projects with failed operations by region",
    false,
    { projectStatus: "failed operations" },
  ],
  [
    "Har region mein kitne failed operations wale Supabase projects hain?",
    true,
    { projectStatus: "failed operations" },
  ],
  [
    "Mere failed operations wale Supabase projects ka region wise count batao",
    true,
    { projectStatus: "failed operations" },
  ],
  ["How many Supabase projects do I have in each region?", false, {}],
  [
    "How many Supabase projects with failed operations do I have in each region?",
    false,
    { projectStatus: "failed operations" },
  ],
  ["Har region mein mere kitne Supabase projects hain?", true, {}],
  ["Mere Supabase projects ka region wise count batao", true, {}],
  [
    "Count unhealthy Supabase projects by region",
    false,
    { projectStatus: "ACTIVE_UNHEALTHY" },
  ],
  [
    "Mere INACTIVE Supabase projects ka region-wise count dikhao",
    true,
    { projectStatus: "INACTIVE" },
  ],
  [
    "Count my unhealthy or failed Supabase projects by region",
    false,
    { projectStatus: "unhealthy or failed" },
  ],
  [
    "Har region mein kitne unhealthy ya failed Supabase projects hain?",
    true,
    { projectStatus: "unhealthy or failed" },
  ],
] as const)(
  "binds only the requested Supabase regional counts for %s",
  (text, hinglish, filter) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "supabase",
      supabaseRegionCounts: true,
      hinglish,
      ...filter,
    });
  },
);

it.each([
  ["Count my failed Supabase projects by region", false],
  ["Mere failed Supabase projects dikhao", true],
] as const)("offers a narrower opt-in count for %s", (text, hinglish) => {
  const turn = cloudTurn(text);
  if (!turn || !("clarification" in turn))
    throw Error("Expected clarification");
  const prompt = /“([^”]+)”/.exec(turn.clarification)?.[1];
  expect(cloudTurn(prompt ?? "")).toStrictEqual({
    plugin: "supabase",
    supabaseRegionCounts: true,
    projectStatus: "failed operations",
    hinglish,
  });
});

it.each([
  "Count my failed Supabase projects by region",
  "Count my Supabase projects with failed operations by region page 2",
  "Count my healthy Supabase projects with failed operations by region",
  "Count my Supabase projects with failed operations by region and retry",
  "Count my unavailable Supabase projects by region",
  "Count my Supabase projects in Mumbai by region",
  "Count my Supabase projects by region page 2",
  "Count my Supabase projects\nby region",
  "Mere Supabase projects ka region wise count mat batao",
  "Count my Supabase projects by region and restart them",
])("clarifies ambiguous Supabase counts for %s", (text) => {
  expect(cloudTurn(text)).toHaveProperty("clarification");
});

it.each([
  ["Summarize my Supabase project statuses", false, {}],
  ["Show my Supabase project status summary", false, {}],
  ["Mere Supabase projects ka status summary dikhao", true, {}],
  [
    "Mere Mumbai wale Supabase projects ka status summary dikhao",
    true,
    { region: "ap-south-1" },
  ],
  [
    "Mujhe Singapore wale Supabase ke projects ke status ki summary batao",
    true,
    { region: "ap-southeast-1" },
  ],
  [
    "Could you summarise my Supabase project statuses in US-EAST-1?",
    false,
    { region: "us-east-1" },
  ],
  [
    "Show my Supabase project status summary in Frankfurt",
    false,
    { region: "eu-central-1" },
  ],
] as const)("requests counts alone for %s", (text, hinglish, options) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "supabase",
    summary: true,
    hinglish,
    ...options,
  });
});

it.each([
  "Summarize my Supabase project statuses page 1",
  "Show page 2 of my Supabase project status summary",
  "Mere Supabase projects ka status summary page 2 dikhao",
  'Show my Supabase project "Orchid" status summary',
  "Summarize my Supabase project statuses in Europe",
  "Summarize my Supabase project statuses in Mumbai and Singapore",
  "Mumbai wale Supabase projects ka status summary in Frankfurt dikhao",
  "Supabase projects ka status summary mat dikhao",
  "Do not summarize my Supabase project statuses",
  "Summarize my Supabase project statuses and restart them",
  "Summarize my Supabase project statuses and show my Neon projects",
])("clarifies unsupported Supabase summaries for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("Supabase project"),
  );
  expect(JSON.stringify(turn)).not.toContain("Orchid");
});

it.each([
  [
    "Show my healthy Supabase projects",
    false,
    { projectStatus: "ACTIVE_HEALTHY" },
  ],
  [
    "Show my unhealthy Supabase projects in Mumbai page 2",
    false,
    { projectStatus: "ACTIVE_UNHEALTHY", region: "ap-south-1", page: 2 },
  ],
  [
    "Show my Supabase projects with failed operations in Mumbai page 2",
    false,
    { projectStatus: "failed operations", region: "ap-south-1", page: 2 },
  ],
  [
    "Mere Mumbai wale Supabase projects mein failed operations dikhao",
    true,
    { projectStatus: "failed operations", region: "ap-south-1" },
  ],
  [
    "Mere failed operations wale Supabase projects dikhao",
    true,
    { projectStatus: "failed operations" },
  ],
  [
    "Show my unhealthy or failed Supabase projects in Mumbai page 2",
    false,
    { projectStatus: "unhealthy or failed", region: "ap-south-1", page: 2 },
  ],
  [
    "Mere Mumbai wale unhealthy ya failed Supabase projects dikhao",
    true,
    { projectStatus: "unhealthy or failed", region: "ap-south-1" },
  ],
  [
    "Supabase projects mein unhealthy ya failed dikhao",
    true,
    { projectStatus: "unhealthy or failed" },
  ],
  [
    "Show my Supabase projects with status active_unhealthy in Mumbai page 2",
    false,
    { projectStatus: "ACTIVE_UNHEALTHY", region: "ap-south-1", page: 2 },
  ],
  [
    "Mere Mumbai wale unhealthy Supabase projects dikhao",
    true,
    { projectStatus: "ACTIVE_UNHEALTHY", region: "ap-south-1" },
  ],
  [
    "Mere healthy Supabase projects ka page 2 dikhao",
    true,
    { projectStatus: "ACTIVE_HEALTHY", page: 2 },
  ],
  [
    "Mere Mumbai wale Supabase ke unhealthy projects dikhao",
    true,
    { projectStatus: "ACTIVE_UNHEALTHY", region: "ap-south-1" },
  ],
  [
    "Mere Mumbai wale Supabase projects mein ACTIVE_UNHEALTHY dikhao",
    true,
    { projectStatus: "ACTIVE_UNHEALTHY", region: "ap-south-1" },
  ],
  ["Show my Supabase projects page 2", false, { page: 2 }],
  ["Show page 2 of my Supabase projects", false, { page: 2 }],
  ["Supabase projects ka page 2 dikhao", true, { page: 2 }],
  ["Mujhe Supabase ke projects page 9999 dikha do!", true, { page: 9999 }],
  ["Show my Supabase project statuses", false, { statuses: true }],
  ["Check my Supabase projects status", false, { statuses: true }],
  ["Mere Supabase projects ka status dikhao", true, { statuses: true }],
  ["Show my Supabase projects in Mumbai", false, { region: "ap-south-1" }],
  ["Mumbai wale Supabase projects dikhao", true, { region: "ap-south-1" }],
  [
    "Show my Supabase project statuses in US-EAST-1 page 2",
    false,
    { region: "us-east-1", page: 2, statuses: true },
  ],
  [
    "Mere Mumbai wale Supabase projects ka status page 2 dikhao",
    true,
    { region: "ap-south-1", page: 2, statuses: true },
  ],
  [
    "Show page 3 of my Supabase projects in Frankfurt",
    false,
    { region: "eu-central-1", page: 3 },
  ],
  [
    "Mujhe Singapore wale Supabase ke projects ka page 2 batao",
    true,
    { region: "ap-southeast-1", page: 2 },
  ],
  [
    "Show my Supabase project statuses page 2",
    false,
    { statuses: true, page: 2 },
  ],
  [
    "Show page 1 of my Supabase project statuses",
    false,
    { statuses: true, page: 1 },
  ],
  [
    "Supabase projects ka status page 2 dikhao",
    true,
    { statuses: true, page: 2 },
  ],
  [
    "Supabase ke projects ka status page 9999 batao",
    true,
    { statuses: true, page: 9999 },
  ],
] as const)(
  "binds the requested Supabase fields and page for %s",
  (text, hinglish, options) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "supabase",
      hinglish,
      ...options,
    });
  },
);

it.each([
  ...supabaseProjectStates,
  "unhealthy or failed",
  "failed operations",
] as const)("preserves %s in Supabase page prompts", (projectStatus) => {
  for (const hinglish of [true, false]) {
    for (const fields of [
      { projectStatus },
      { projectStatus, region: "ap-south-1" },
    ]) {
      const prompt = cloudPageExample("supabase", 2, hinglish, fields);
      expect(cloudTurn(prompt)).toStrictEqual({
        plugin: "supabase",
        page: 2,
        hinglish,
        ...fields,
      });
    }
  }
});

it.each([
  "Show my active Supabase projects",
  "Show my Supabase projects with status PAUSED",
  "Show my Supabase projects with status UNKNOWN in Europe",
  "Show my Supabase projects with status healthy page 0",
  "Show my unhealthy Supabase projects with status ACTIVE_HEALTHY",
  "Show my unhealthy or failed Supabase projects in Europe",
  "Show my Supabase projects with failed operations in Europe",
  "Show my Supabase projects with failed operations yesterday",
  "Show my Supabase projects with failed operations page 0",
  "Show my Supabase projects with failed operations and resume them",
  "Mere Supabase projects mein failed operations mat dikhao",
  "Show my Supabase projects with failed operations\nin Mumbai",
  "Show my unhealthy or failed Supabase projects page 0",
  "Show my unhealthy or failed Supabase projects and restart them",
  "Show my unhealthy or failed or inactive Supabase projects",
  "Mere unhealthy ya failed Supabase projects mat dikhao",
  "Mere Mumbai wale Supabase projects mein unhealthy ya failed aur inactive dikhao",
  "Show my Supabase projects with status ACTIVE_UNHEALTHY and restart them",
  "Mere Supabase projects mein unhealthy aur inactive dikhao",
  "Mere Mumbai wale Supabase ke unhealthy projects mat dikhao",
  "Mere Mumbai wale unhealthy Supabase projects in Frankfurt dikhao",
  "Mere APAC wale healthy Supabase projects dikhao",
  "Mere Mumbai wale unhealthy Supabase projects mat dikhao",
])("never widens an invalid Supabase filter for %s", (text) => {
  expect(cloudTurn(text)).toHaveProperty("clarification");
});

it.each(supabaseRegions)(
  "preserves %s and field selection in page prompts",
  (region) => {
    for (const hinglish of [true, false]) {
      for (const fields of [{ region }, { region, statuses: true }] as const) {
        const prompt = cloudPageExample("supabase", 3, hinglish, fields);
        expect(cloudTurn(prompt)).toStrictEqual({
          plugin: "supabase",
          page: 3,
          hinglish,
          ...fields,
        });
      }
    }
  },
);

it.each([
  "Show my Supabase projects in Europe",
  "Show my Supabase projects in ap-south-99",
  "Show my Supabase projects in constructor",
  "Show my Supabase projects in sbp_private",
  "Show my Supabase projects in Mumbai and Singapore",
  "Show my Supabase project statuses in us-east-1 page 0",
  "Show my Supabase projects in Mumbai page 1 and email them",
  "Mere APAC wale Supabase projects ka status batao",
  "Mumbai wale Supabase projects ka status page 10000 dikhao",
  "Mumbai wale Supabase projects in Singapore dikhao",
  "Singapore wale Supabase projects mat dikhao",
])("clarifies without widening a regional request for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("region code"),
  );
  expect(JSON.stringify(turn)).not.toContain("sbp_private");
});

const longestZone = ("a".repeat(63) + ".").repeat(3) + "d".repeat(61);
const zoneAccountId = "0123456789abcdef".repeat(2);

it.each([
  ["Show the next 5 paused Cloudflare zones", false],
  ["Agle 5 paused Cloudflare zones dikhao", true],
] as const)(
  "continues a paused list without accepting a new scope for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zonePauseList: true,
      next: true,
      hinglish,
    });
  },
);

it.each([
  ["Which of my Cloudflare zones are paused?", false, false],
  ["List my paused Cloudflare zones", false, false],
  ["Mere kaun se Cloudflare zones paused hain?", true, false],
  ["Kaunse Cloudflare zones paused hain?", true, false],
  ["Cloudflare ke paused zones dikhao", true, false],
  [
    `Show paused Cloudflare zones in account ID ${zoneAccountId.toUpperCase()}`,
    false,
    true,
  ],
  [
    `Cloudflare account ${zoneAccountId} mein kaun se zones paused hain?`,
    true,
    true,
  ],
] as const)(
  "lists only paused Cloudflare zones for %s",
  (text, hinglish, scoped) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zonePauseList: true,
      ...(scoped && { zoneAccountId }),
      hinglish,
    });
  },
);

it.each([
  ["How many of my Cloudflare zones are paused?", false, false],
  ["Count my paused Cloudflare zones", false, false],
  ["Mere kitne Cloudflare zones paused hain?", true, false],
  ["Cloudflare ke paused zones ka count batao", true, false],
  [
    `How many Cloudflare zones are paused in account ID ${zoneAccountId.toUpperCase()}?`,
    false,
    true,
  ],
  [`Count paused Cloudflare zones in account ${zoneAccountId}`, false, true],
  [
    `Cloudflare account ${zoneAccountId} mein kitne zones paused hain?`,
    true,
    true,
  ],
] as const)(
  "counts paused Cloudflare zones for %s",
  (text, hinglish, scoped) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zonePauseCount: true,
      ...(scoped && { zoneAccountId }),
      hinglish,
    });
  },
);

it.each([
  ["Show my Cloudflare nameservers for Orchid.test", false],
  ["What are the Cloudflare name servers for orchid.test?", false],
  ["Cloudflare zone orchid.test ke nameservers batao", true],
  ["Orchid.test ke Cloudflare nameservers dikhao", true],
] as const)(
  "reads only assigned Cloudflare nameservers for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneName: "orchid.test",
      zoneNameservers: true,
      hinglish,
    });
  },
);

it.each([
  [
    `Show Cloudflare nameservers for मुंबई.test in account ${zoneAccountId}`,
    false,
  ],
  [
    `Cloudflare account ID ${zoneAccountId.toUpperCase()} mein zone मुंबई.test ke nameservers batao`,
    true,
  ],
] as const)("requires a single domain and account for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "cloudflare",
    zoneName: "xn--i1bm1ig9g.test",
    zoneNameservers: true,
    zoneAccountId,
    hinglish,
  });
});

it.each([
  ["Show my Cloudflare zone status and nameservers for Orchid.test", false],
  ["Check Cloudflare status and name servers for orchid.test", false],
  ["Cloudflare zone orchid.test ka status aur nameservers batao", true],
  ["Orchid.test ka Cloudflare status aur nameservers dikhao", true],
] as const)(
  "requests Cloudflare status and assigned nameservers together for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneName: "orchid.test",
      zoneNameservers: "withStatus",
      hinglish,
    });
  },
);

it.each([
  [
    `Show Cloudflare status and nameservers for मुंबई.test in account ${zoneAccountId}`,
    false,
  ],
  [
    `Cloudflare account ID ${zoneAccountId} mein zone मुंबई.test ka status aur nameservers dikhao`,
    true,
  ],
] as const)("keeps both scopes while checking %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "cloudflare",
    zoneName: "xn--i1bm1ig9g.test",
    zoneNameservers: "withStatus",
    zoneAccountId,
    hinglish,
  });
});

it.each([
  [
    "Cloudflare zone orchid.test ka status pause state aur nameservers batao",
    true,
  ],
  ["Show Cloudflare status pause state and nameservers for orchid.test", false],
  [
    "Show my Cloudflare zone status, pause state and nameservers for Orchid.test",
    false,
  ],
  [
    "Check Cloudflare status, pause state, and name servers for orchid.test",
    false,
  ],
  [
    "Cloudflare zone orchid.test ka status, pause state aur nameservers batao",
    true,
  ],
  [
    "Orchid.test ka Cloudflare status, pause state aur nameservers dikhao",
    true,
  ],
] as const)(
  "requests all three Cloudflare zone fields for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneName: "orchid.test",
      zoneNameservers: "withStatusAndPause",
      hinglish,
    });
  },
);

it.each([
  [
    `Show Cloudflare status, pause state and nameservers for मुंबई.test in account ${zoneAccountId}`,
    false,
  ],
  [
    `Cloudflare account ID ${zoneAccountId} mein zone मुंबई.test ka status, pause state aur nameservers dikhao`,
    true,
  ],
] as const)(
  "retains the requested Cloudflare account and zone for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneName: "xn--i1bm1ig9g.test",
      zoneNameservers: "withStatusAndPause",
      zoneAccountId,
      hinglish,
    });
  },
);

it.each([
  "Show Cloudflare status, pause state and nameservers for orchid.test and unpause it",
  "Show Cloudflare status, pause state and nameservers for orchid.test and rose.test",
  "Check Cloudflare status, pause state and nameservers for https://orchid.test",
  "Check Cloudflare status, pause state and nameservers for orchid.test in account bad",
  "Cloudflare zone orchid.test ka status, pause state aur nameservers badlo",
  "Show Cloudflare status and nameservers for orchid.test and update DNS",
  "Show Cloudflare status and nameservers for orchid.test and rose.test",
  "Check Cloudflare status and nameservers for https://orchid.test",
  "Check Cloudflare status and nameservers for orchid.test in account bad",
  "Cloudflare zone orchid.test ka status aur nameservers badlo",
  "Show Cloudflare nameservers for *.orchid.test",
  "Show Cloudflare nameservers for https://orchid.test",
  "Show Cloudflare nameservers for orchid.test and change them",
  "Show Cloudflare nameservers for orchid.test or rose.test",
  "Show Cloudflare nameservers for orchid.test in account bad",
  "Show Cloudflare nameservers for orchid.test\n",
  "Cloudflare zone मुंbई.test ke nameservers batao",
  "Update the Cloudflare nameservers for orchid.test",
  "What are the Cloudflare nameservers for orchid.test&match=any?",
])("refuses unsafe Cloudflare nameserver requests for %s", (text) => {
  expect(cloudTurn(text)).toHaveProperty("clarification");
});

it.each([
  ["Show my Cloudflare zone status and pause state for Orchid.test", false],
  ["Check Cloudflare status and pause state for orchid.test", false],
  ["Cloudflare zone orchid.test ka status aur pause state batao", true],
] as const)("requests both Cloudflare fields for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "cloudflare",
    zoneName: "orchid.test",
    zonePause: "withStatus",
    hinglish,
  });
});

it.each([
  [
    `Show Cloudflare status and pause state for मुंबई.test in account ID ${zoneAccountId.toUpperCase()}`,
    false,
  ],
  [
    `Cloudflare account ${zoneAccountId} mein zone मुंबई.test ka status aur pause state dikhao`,
    true,
  ],
] as const)("keeps both selectors for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "cloudflare",
    zoneName: "xn--i1bm1ig9g.test",
    zoneAccountId,
    zonePause: "withStatus",
    hinglish,
  });
});

it.each([
  ["Is Cloudflare paused for Orchid.test?", false, "orchid.test"],
  ["Is my Cloudflare zone orchid.test paused?", false, "orchid.test"],
  ["Cloudflare zone Orchid.test paused hai kya?", true, "orchid.test"],
  ["Kya orchid.test par Cloudflare paused hai?", true, "orchid.test"],
  ["मुंबई.test pe Cloudflare paused hai kya?", true, "xn--i1bm1ig9g.test"],
] as const)(
  "checks only the Cloudflare pause flag for %s",
  (text, hinglish, zoneName) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneName,
      zonePause: true,
      hinglish,
    });
  },
);

it.each([
  [
    `Is Cloudflare paused for orchid.test in account ID ${zoneAccountId.toUpperCase()}?`,
    false,
  ],
  [
    `Cloudflare account ${zoneAccountId} mein zone Orchid.test paused hai kya?`,
    true,
  ],
] as const)("preserves both selectors in %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "cloudflare",
    zoneName: "orchid.test",
    zoneAccountId,
    zonePause: true,
    hinglish,
  });
});

it.each([
  "Show Cloudflare status and pause state for orchid.test and resume it",
  "Show Cloudflare status and pause state for orchid.test or rose.test",
  "Show Cloudflare status and pause state for https://orchid.test",
  "Show Cloudflare status and pause state for orchid.test in account bad",
  "Show Cloudflare status and pause state for orchid.test\n",
  "Cloudflare zone orchid.test ka status aur pause state badlo",
  "Check Cloudflare status and pause orchid.test",
  "Pause Cloudflare for orchid.test",
  "Is Cloudflare paused for https://orchid.test?",
  "Is Cloudflare paused for orchid.test and enable it",
  "Is Cloudflare paused for orchid.test or rose.test?",
  "Is Cloudflare paused for orchid.test\n",
  "Is Cloudflare paused for *.orchid.test?",
  "Is Cloudflare paused for orchid.test&match=any?",
  "Cloudflare zone orchid.test pause karo",
  "Cloudflare zone orchid.test paused hai",
  "Kya मुंbई.test par Cloudflare paused hai?",
  "Is Cloudflare paused for orchid.test in account " + zoneAccountId + "\n",
  "Cloudflare zone orchid.test paused hai kya aur resume karo",
  "Is Cloudflare paused for orchid.test in account bad?",
  `Is Cloudflare paused for orchid.test in account ${zoneAccountId}&match=any`,
])("never reads or changes Cloudflare for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("clarification");
});

it.each([
  [`Count my Cloudflare zones by status in account ${zoneAccountId}`, false],
  [
    `Count Cloudflare zones by status in account ID ${zoneAccountId.toUpperCase()}?`,
    false,
  ],
  [
    `Cloudflare account ${zoneAccountId} mein zones ka status wise count batao`,
    true,
  ],
  [
    `Cloudflare account ID ${zoneAccountId} mein zones ka status-wise count dikhao`,
    true,
  ],
] as const)(
  "binds an account to a Cloudflare breakdown for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneAccountId,
      zoneSummary: true,
      hinglish,
    });
  },
);

it.each([
  [`Check my Cloudflare zone Orchid.test in account ${zoneAccountId}`, false],
  [
    `Show Cloudflare zone orchid.test in account ID ${zoneAccountId.toUpperCase()}?`,
    false,
  ],
  [
    `Cloudflare account ${zoneAccountId} mein zone Orchid.test ka status batao`,
    true,
  ],
  [
    `Cloudflare zone orchid.test ka status account ${zoneAccountId} mein batao`,
    true,
  ],
] as const)("binds a zone and its account for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "cloudflare",
    zoneName: "orchid.test",
    zoneAccountId,
    hinglish,
  });
});

it("supports the longest zone with an explicit account", () => {
  expect(
    cloudTurn(
      "Check my Cloudflare zone zones.test in account " + zoneAccountId,
    ),
  ).toMatchObject({
    zoneName: "zones.test",
    zoneAccountId,
  });
  expect(
    cloudTurn(
      `Check my Cloudflare zone ${longestZone} in account ${zoneAccountId}`,
    ),
  ).toMatchObject({ zoneName: longestZone, zoneAccountId });
});

it.each([
  "",
  zoneAccountId.slice(1),
  zoneAccountId + "0",
  zoneAccountId.slice(1) + "g",
  zoneAccountId.slice(1) + "０",
  "Bearer secret",
  zoneAccountId + "&match=any",
  zoneAccountId + " page 2",
  zoneAccountId + " and email it",
  zoneAccountId + "\n",
])("never drops a malformed account filter %j", (account) => {
  expect(validCloudflareAccountId(account)).toBe(false);
  const summary = cloudTurn(
    "Count my Cloudflare zones by status in account " + account,
  );
  expect(summary).toHaveProperty(
    "clarification",
    expect.stringContaining("account ID"),
  );
  expect(JSON.stringify(summary)).not.toMatch(/secret|0123456789/);
  const turn = cloudTurn(
    "Check my Cloudflare zone orchid.test in account " + account,
  );
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("account ID"),
  );
  expect(JSON.stringify(turn)).not.toMatch(/orchid|secret|0123456789/);
});

it.each([
  `Cloudflare account ${zoneAccountId} mein zone orchid.test ka status mat batao`,
  `Show my Cloudflare zones in account ${zoneAccountId}`,
  `Count my Cloudflare zones by status in account ${zoneAccountId} or ${zoneAccountId}`,
  `Cloudflare account ${zoneAccountId} mein zones ka status wise count mat batao`,
  `Cloudflare account ${zoneAccountId} mein zones ka status wise count batao aur bhejo`,
  `Check Cloudflare zone https://orchid.test in account ${zoneAccountId}`,
  `Check Cloudflare zone K.test in account ${zoneAccountId}`,
  `Check Cloudflare zone orchid.test in account ${zoneAccountId} or ${zoneAccountId}`,
])("refuses broader account reads for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).toHaveProperty("clarification");
  expect(JSON.stringify(turn)).not.toContain(zoneAccountId);
});

it.each([
  ["Check my Cloudflare zone Orchid.test", "orchid.test", false],
  ["Check my Cloudflare zone count.test", "count.test", false],
  ["Check my Cloudflare zone many.test", "many.test", false],
  ["Show my Cloudflare zone orchid.test", "orchid.test", false],
  ["Show the status of my Cloudflare zone pending.test", "pending.test", false],
  [
    "Could you check Cloudflare zone 2a-B.ORCHID.test?",
    "2a-b.orchid.test",
    false,
  ],
  ["Cloudflare zone Orchid.test ka status batao", "orchid.test", true],
  ["Mere Cloudflare zone orchid.test ka status dikhao", "orchid.test", true],
  [
    "Mujhe Cloudflare ke zone xn--bcher-kva.test dikha do",
    "xn--bcher-kva.test",
    true,
  ],
  [`Check my Cloudflare zone ${longestZone}`, longestZone, false],
] as const)("binds one exact zone for %s", (text, zoneName, hinglish) => {
  expect(validCloudflareZoneName(zoneName.toUpperCase())).toBe(true);
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "cloudflare",
    zoneName,
    hinglish,
  });
});

it.each([
  [
    "Check my Cloudflare zone मुंबई.TEST",
    "मुंबई.test",
    "xn--i1bm1ig9g.test",
    false,
  ],
  [
    "Cloudflare zone दिल्ली.भारत ka status batao",
    "दिल्ली.भारत",
    "xn--j2bya4ch0f.xn--h2brj9c",
    true,
  ],
  [
    "Mere Cloudflare zone क़िला.test ka status dikhao",
    "क़िला.test",
    "xn--11b2d3ajd.test",
    true,
  ],
  [
    "Show my Cloudflare zone किला.test",
    "किला.test",
    "xn--11b2drbc.test",
    false,
  ],
] as const)(
  "binds the Devanagari zone in %s",
  (text, zoneLabel, zoneName, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneName,
      zoneLabel,
      hinglish,
    });
    expect(validCloudflareZoneName(zoneLabel)).toBe(false);
  },
);

it("keeps the Cloudflare account filter when converting a zone to Punycode", () => {
  expect(
    cloudTurn(
      `Cloudflare account ${zoneAccountId} mein zone मुंबई.test ka status batao`,
    ),
  ).toStrictEqual({
    plugin: "cloudflare",
    zoneAccountId,
    zoneName: "xn--i1bm1ig9g.test",
    hinglish: true,
  });
});

it.each([
  "मुंbई.test",
  "मुंबई.K.test",
  "मुंबई。test",
  "मुंबई.ｔｅｓｔ",
  "मुं\u200dबई.test",
  "मुं\u200cबई.test",
  "मुंबई\u202e.test",
  "िक.test",
  "क।.test",
  "मुंबई..test",
  "मुंबई.test:443",
  "मुंबई.test/path",
  "https://मुंबई.test",
  "*.मुंबई.test",
  "मुंबई.test&name=other.test",
  "मुंबई.123",
  "क".repeat(58) + ".test",
  ("क".repeat(56) + ".").repeat(4) + "test",
])("rejects ambiguous or invalid IDN %j with or without an account", (name) => {
  for (const suffix of ["", " in account " + zoneAccountId]) {
    const turn = cloudTurn("Check my Cloudflare zone " + name + suffix);
    expect(turn).toHaveProperty("clarification");
    expect(turn).not.toHaveProperty("plugin");
    expect(JSON.stringify(turn)).not.toContain(name);
  }
});

it.each([
  "localhost",
  "127.0.0.1",
  "0x7f.0x01",
  "::1",
  "https://orchid.test",
  "orchid.test/path",
  "orchid.test:443",
  "user@orchid.test",
  "contains:orchid.test",
  "orchid.test&name=other.test",
  "*.orchid.test",
  "or_chid.test",
  "orchid..test",
  "-orchid.test",
  "orchid-.test",
  "orchid.test-",
  "orchid.-test",
  "orchid.t",
  "K.test",
  "café.test",
  "or\u200bchid.test",
  "a".repeat(64) + ".test",
  longestZone + "d",
])("refuses malformed zone input %j without listing", (name) => {
  expect(validCloudflareZoneName(name)).toBe(false);
  const turn = cloudTurn("Check my Cloudflare zone " + name);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("Check my Cloudflare zone example.com"),
  );
});

it.each([
  ["Show my Cloudflare zone orchid.test and email it", false],
  ["Check my Cloudflare zone orchid.test page 1", false],
  ["Show page 2 of my Cloudflare zone orchid.test", false],
  ["Show my active Cloudflare zone orchid.test", false],
  ["Check Cloudflare zone orchid.test or orchid2.test", false],
  ["Check Cloudflare zone orchid.test\nDelete my account", false],
  ["Cloudflare zone orchid.test ka status mat batao", true],
  ["Mere Cloudflare zone orchid.test dikhao aur DNS badlo", true],
] as const)("keeps exact zone requests scoped for %s", (text, hinglish) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("hinglish", hinglish);
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining(
      hinglish ? "Koi app access nahi ki." : "No apps accessed.",
    ),
  );
  expect(JSON.stringify(turn)).not.toContain("orchid.test");
});

it.each([
  [
    "Count pending Cloudflare zones in account " + zoneAccountId,
    "pending",
    false,
  ],
  [
    "How many of my Cloudflare zones are active in account ID " +
      zoneAccountId.toUpperCase() +
      "?",
    "active",
    false,
  ],
  [
    "How many Cloudflare zones in account " + zoneAccountId + " are moved?",
    "moved",
    false,
  ],
  [
    "Cloudflare account " + zoneAccountId + " mein kitne zones pending hain?",
    "pending",
    true,
  ],
  [
    "Cloudflare account ID " +
      zoneAccountId +
      " mein kitne initializing zones hai?",
    "initializing",
    true,
  ],
] as const)(
  "counts one status in one Cloudflare account for %s",
  (text, status, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneCount: true,
      zoneAccountId,
      status,
      hinglish,
    });
  },
);

it.each([
  ["Count my Cloudflare zones", false, {}],
  ["How many Cloudflare zones do I have?", false, {}],
  ["Mere kitne Cloudflare zones hain?", true, {}],
  [
    "How many pending Cloudflare zones do I have?",
    false,
    { status: "pending" },
  ],
  [
    "How many of my Cloudflare zones are pending?",
    false,
    { status: "pending" },
  ],
  ["Count my pending Cloudflare zones", false, { status: "pending" }],
  ["Count my Cloudflare moved zones", false, { status: "moved" }],
  ["Mere kitne Cloudflare zones pending hain?", true, { status: "pending" }],
  ["Cloudflare ke kitne zones pending hain?", true, { status: "pending" }],
  ["Mere pending Cloudflare zones kitne hain?", true, { status: "pending" }],
  ["Mere kitne active Cloudflare zones hain?", true, { status: "active" }],
  [
    "Cloudflare ke initializing zones ka count batao",
    true,
    { status: "initializing" },
  ],
] as const)(
  "requests only a Cloudflare zone count for %s",
  (text, hinglish, options) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneCount: true,
      hinglish,
      ...options,
    });
  },
);

it.each([
  ["Count my Cloudflare zones by status", false],
  ["Show my Cloudflare zone status summary", false],
  ["How many Cloudflare zones do I have in each status?", false],
  ["Mere Cloudflare zones ka status wise count batao", true],
  ["Cloudflare ke zones ka status-wise count dikhao!", true],
  ["Har status mein mere kitne Cloudflare zones hain?", true],
] as const)(
  "requests a Cloudflare status breakdown for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      zoneSummary: true,
      hinglish,
    });
  },
);

it.each([
  "Count my Cloudflare zones by status page 2",
  "Count my pending Cloudflare zones by status",
  "Count my Cloudflare zones by status in account abc",
  "Count my Cloudflare zones by status and send the names",
  "Count my Cloudflare zones by status\n",
  "Don't count my Cloudflare zones by status",
  "Mere Cloudflare zones ka status wise count mat batao",
  "Cloudflare ke zones ka status-wise count dikhao aur DNS badlo",
  "Count my Cloudflare zones page 2",
  "How many of my Cloudflare zones are not paused?",
  "Count my paused Cloudflare zones\n",
  "Count my paused Cloudflare zones page 2",
  "Count paused Cloudflare zones in account abc",
  "Count pending Cloudflare zones in account " + zoneAccountId.slice(1),
  "Count pending Cloudflare zones in account " + zoneAccountId + "&match=any",
  "Count pending Cloudflare zones in account " + zoneAccountId + "\n",
  "Count pending Cloudflare zones in account " + zoneAccountId + " and email them",
  "Count pending and active Cloudflare zones in account " + zoneAccountId,
  "Count deleted Cloudflare zones in account " + zoneAccountId,
  "Cloudflare account " + zoneAccountId + " mein kitne zones pending hain aur DNS badlo",
  `Count paused Cloudflare zones in account ${zoneAccountId}&match=any`,
  "Mere kitne Cloudflare zones paused hain aur resume karo",
  "Count my active and pending Cloudflare zones",
  "Count my Cloudflare zone orchid.test",
  "Count my Cloudflare zones and delete them",
  "Mere Cloudflare zones ka count mat batao",
  "Mere kitne pending Cloudflare zones active hain?",
  "Mere pending Cloudflare zones kitne hain aur DNS badlo",
])("never broadens an unsupported count for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).toHaveProperty("clarification");
  expect(turn).not.toHaveProperty("plugin");
});

it.each([
  ["Show my Cloudflare zones page 2", 2, false],
  ["Show page 2 of my Cloudflare zones", 2, false],
  ["  Could you please list page 1 of CLOUDFLARE zones? ", 1, false],
  ["Cloudflare ke zones ka page 2 dikhao", 2, true],
  ["Mere Cloudflare zones page 2 batao", 2, true],
  ["Mujhe Cloudflare ke zones page 9999 dikha do!", 9999, true],
] as const)("binds one Cloudflare zone page for %s", (text, page, hinglish) => {
  expect(cloudTurn(text)).toEqual({ plugin: "cloudflare", page, hinglish });
});

it.each([
  ["Show my pending Cloudflare zones", false, { status: "pending" }],
  ["Mere pending Cloudflare zones dikhao", true, { status: "pending" }],
  ["List Cloudflare INITIALIZING zones", false, { status: "initializing" }],
  ["Cloudflare ke moved zones batao", true, { status: "moved" }],
  [
    "Show my active Cloudflare zones page 2",
    false,
    { status: "active", page: 2 },
  ],
  [
    "Show page 1 of my Cloudflare pending zones",
    false,
    { status: "pending", page: 1 },
  ],
  [
    "Mujhe Cloudflare ke active zones ka page 9999 dikha do!",
    true,
    { status: "active", page: 9999 },
  ],
] as const)(
  "binds one Cloudflare status and optional page for %s",
  (text, hinglish, options) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "cloudflare",
      hinglish,
      ...options,
    });
  },
);

it.each(["initializing", "pending", "active", "moved"] as const)(
  "keeps the %s filter in both Cloudflare continuation prompts",
  (status) => {
    for (const hinglish of [true, false]) {
      const prompt = cloudPageExample("cloudflare", 2, hinglish, { status });
      expect(cloudTurn(prompt)).toStrictEqual({
        plugin: "cloudflare",
        status,
        page: 2,
        hinglish,
      });
    }
  },
);

it.each([
  ["Show my active and pending Cloudflare zones", "Choose one"],
  ["Cloudflare ke pending/active zones ka page 2 dikhao", "ek Cloudflare"],
])("asks for one zone status without broadening %s", (text, hint) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty("clarification", expect.stringContaining(hint));
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining("pending, active"),
  );
});

it.each([
  ["Show my Supabase projects page 0", "Show my Supabase projects page 2"],
  [
    "Show my RESTORING Supabase projects page 0",
    "Show my Supabase projects with status RESTORING page 2",
  ],
  [
    "Mere Mumbai wale unhealthy Supabase projects ka page 10000 dikhao",
    "ap-south-1 wale Supabase projects mein ACTIVE_UNHEALTHY page 2 dikhao",
  ],
  [
    "Supabase projects ka page 10000 dikhao",
    "Supabase projects ka page 2 dikhao",
  ],
  [
    "Show my Supabase project statuses page 10000",
    "Show my Supabase project statuses page 2",
  ],
  [
    "Supabase projects ka status page 0 dikhao",
    "Supabase projects ka status page 2 dikhao",
  ],
  ["Show my Cloudflare zones page 0", "Show my Cloudflare zones page 2"],
  [
    "Show my pending Cloudflare zones page 0",
    "Show my pending Cloudflare zones page 2",
  ],
  [
    "Cloudflare ke moved zones ka page 10000 dikhao",
    "Cloudflare ke moved zones ka page 2 dikhao",
  ],
  [
    "Cloudflare ke zones ka page 10000 dikhao",
    "Cloudflare ke zones ka page 2 dikhao",
  ],
])("suggests a valid page without reading for %s", (text, example) => {
  const turn = cloudTurn(text);
  expect(turn).not.toHaveProperty("plugin");
  expect(turn).toHaveProperty(
    "clarification",
    expect.stringContaining(example),
  );
});

it.each([
  ["Show my Higgsfield request " + id + " status", false],
  ["Check Higgsfield status " + id.toUpperCase(), false],
  ["Show the status of my Higgsfield request " + id, false],
  ["Mere Higgsfield request " + id + " ka status dikhao", true],
] as const)("binds the full Higgsfield request for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "higgsfield",
    requestId: id,
    hinglish,
  });
});

it.each([
  ["Recheck Higgsfield status", false],
  ["Check my Higgsfield status again", false],
  ["  Please RECHECK my  Higgsfield status? ", false],
  ["Check Higgsfield status again!", false],
  ["Higgsfield status dobara check karo", true],
  ["Higgsfield ka status phir se check karo", true],
  ["HIGGSFIELD ka status dobara check kro.", true],
  ["Has my Higgsfield status changed?", false],
  ["Did the Higgsfield request status change?", false],
  ["Higgsfield ka status badla kya?", true],
  ["Higgsfield status change hua kya?", true],
  ["Higgsfield ka status badla hai kya?", true],
  ["Kya Higgsfield request ka status badla hai?", true],
] as const)(
  "requests a scoped Higgsfield follow-up for %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "higgsfield",
      recheck: true,
      hinglish,
    });
  },
);

it.each([
  [
    `Will my Higgsfield request ${id.toUpperCase()} expire within 2 hours?`,
    false,
    true,
    120,
  ],
  [
    `Kya meri Higgsfield request ${id} agle 30 minute mein expire hogi`,
    true,
    true,
    30,
  ],
  ["Will my Higgsfield request expire in the next 1 minute?", false, false, 1],
  [
    "Meri Higgsfield request agle 2 ghante mein expire hogi kya?",
    true,
    false,
    120,
  ],
  ["Will my Higgsfield output links expire within 1 hour?", false, false, 60],
  [
    "Mere Higgsfield output links agle 20 minute mein expire honge?",
    true,
    false,
    20,
  ],
] as const)(
  "bounds the Higgsfield expiry check for %s",
  (text, hinglish, direct, expiryWindowMinutes) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "higgsfield",
      ...(direct ? { requestId: id } : { recheck: true }),
      expiry: true,
      expiryWindowMinutes,
      hinglish,
    });
  },
);

it.each([
  [`When does my Higgsfield request ${id.toUpperCase()} expire?`, false, true],
  [`Meri Higgsfield request ${id} kab expire hogi?`, true, true],
  [
    `When do the output links for Higgsfield request ${id} expire?`,
    false,
    true,
  ],
  ["When will my Higgsfield request expire?", false, false],
  ["When do my Higgsfield output links expire?", false, false],
  ["Mere Higgsfield output links kab expire honge?", true, false],
  ["Higgsfield ke output links kab expire honge?", true, false],
  ["Higgsfield request ki expiry kab hai?", true, false],
  ["Meri Higgsfield request ke links kab expire honge?", true, false],
] as const)(
  "requests only Higgsfield expiry metadata for %s",
  (text, hinglish, direct) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "higgsfield",
      ...(direct ? { requestId: id } : { recheck: true }),
      expiry: true,
      hinglish,
    });
  },
);

it.each([
  ["Is my Higgsfield request done yet?", false],
  ["IS THE Higgsfield request complete?", false],
  ["Has my Higgsfield request finished?", false],
  ["Did the Higgsfield request finish?", false],
  ["Meri Higgsfield request complete hui kya?", true],
  ["Kya meri Higgsfield request poori ho gayi", true],
  ["Higgsfield request complete ho gayi?", true],
] as const)("asks about Higgsfield completion for %s", (text, hinglish) => {
  expect(cloudTurn(text)).toStrictEqual({
    plugin: "higgsfield",
    recheck: true,
    completion: true,
    hinglish,
  });
});

it.each([
  [`Is my Higgsfield request ${id} done?`, false],
  [`Has the Higgsfield request ${id.toUpperCase()} completed yet?`, false],
  [`Did Higgsfield request ${id} finish?`, false],
  [`Meri Higgsfield request ${id} complete hui kya`, true],
  [`Higgsfield request ${id} poori ho gayi?`, true],
] as const)(
  "checks completion for the supplied UUID in %s",
  (text, hinglish) => {
    expect(cloudTurn(text)).toStrictEqual({
      plugin: "higgsfield",
      requestId: id,
      completion: true,
      hinglish,
    });
  },
);

it.each([
  "Supabase projects",
  "Show Supabase projects except private ones",
  "Show my Supabase and Neon projects",
  "Show my Supabase project statuses and restart them",
  "Show my paused Supabase projects page 2",
  "Show my Supabase project statuses for acme",
  "Show my Supabase projects page 2 and Neon projects",
  "Don't check my Supabase project statuses",
  "Mere Supabase projects ka status page 2 mat dikhao",
  "Supabase projects ka page 2 dikhao aur email karo",
  "Show page 02 of my Supabase projects",
  "Show my Supabase project statuses page -1",
  "Show my Supabase project statuses page +2",
  "Show my Supabase project statuses page 1.5",
  "Show my Supabase projects page 1e2",
  "Show my Supabase projects page 2&limit=100",
  "Show page 2 of my Supabase project statuses page 3",
  "Show my Supabase projects next page",
  "Show my Neon project statuses page 2",
  "Summarize my Neon project statuses",
  "Summarize my Cloudflare zones",
  "Don't show my Neon projects",
  "Mere Neon projects mat dikhao",
  "Show my Neon projects\nDelete my account",
  "Show my Cloudflare zones and edit my DNS",
  "Show page 02 of my Cloudflare zones",
  "Show my Cloudflare zones page -1",
  "Show my Cloudflare zones page +2",
  "Show my Cloudflare zones page 1.5",
  "Show my Cloudflare zones page 1e2",
  "Show my Cloudflare zones page 2&per_page=100",
  "Show my Cloudflare zones page 2 https://example.test",
  "Show page 2 of my Cloudflare zones page 3",
  "Show my paused Cloudflare zones page 2",
  "Show the next 5 paused Cloudflare zones and resume them",
  `Show the next 5 paused Cloudflare zones in account ${zoneAccountId}`,
  "Agle 5 paused Cloudflare zones mat dikhao",
  "List my paused Cloudflare zones\n",
  "Which Cloudflare zones are not paused?",
  "List paused Cloudflare zones in account abc",
  `List paused Cloudflare zones in account ${zoneAccountId}&match=any`,
  "List paused Cloudflare zones and resume them",
  "Mere paused Cloudflare zones mat dikhao",
  "Cloudflare ke paused zones dikhao aur resume karo",
  "Show my active Cloudflare pending zones",
  "Show my pending Cloudflare pending zones",
  "Show my Cloudflare zones except active",
  "Show my pending Cloudflare zones page 02",
  "Show page 2 of my moved Cloudflare zones page 3",
  "Show my pending Cloudflare zones page 2&status=active",
  "Show my active Cloudflare zones and update DNS",
  "Cloudflare ke pending zones ka page 2 mat dikhao",
  "Mere pending Cloudflare zones dikhao aur email karo",
  "Show my Cloudflare zones page 2 and edit DNS",
  "Mere Cloudflare zones page 2 mat dikhao",
  "Cloudflare ke zones ka page 2 dikhao aur email karo",
  "Show my Neon projects page 2",
  "List PostgreSQL versions for my Neon projects in Mumbai",
  "Count my Neon projects by Postgres version page 2",
  "Count my Neon projects by Postgres version\n",
  'Count my Neon projects matching "demo" by Postgres version page 2',
  'Count my Neon projects matching "demo" by Postgres version\n',
  'Count my Neon projects matching "demo" or "prod" by Postgres version',
  'Count my Neon projects matching "demo" by Postgres version and upgrade them',
  'Mere Neon projects mein "demo" ka Postgres version wise count mat batao',
  "Count my Neon projects by Postgres version and upgrade them",
  "Har Postgres version par kitne Neon projects hain aur names batao",
  "Mere Neon projects ka Postgres version wise count mat batao",
  "Show my Neon projects with Postgres versions and upgrade them",
  "Show my Neon projects with Postgres versions\n",
  "Mere Neon projects ke Postgres versions mat dikhao",
  "Upgrade my Neon projects to Postgres 18",
  'List Postgres versions for my Neon projects matching "Orchid"',
  "Create a Cloudflare zone",
  "Show my Sentry organizations https://example.test",
  "List Sentry organizations in EU and US",
  "List Sentry organizations in APAC",
  "Show my Sentry organizations in https://de.sentry.io",
  "Show Sentry US organizations page 2",
  "Show the next 5 Sentry organizations in the EU",
  "Next Sentry orgs cursor=123",
  "Next 10 Sentry organizations",
  "Agle 5 Sentry organizations dikhao\n",
  "Show the next 5 Sentry orgs and email them",
  "List Sentry organizations in US\n",
  "Show my Sentry organizations in EU and email them",
  "Meri EU wali Sentry organizations mat dikhao",
  "Meri EU wali Sentry organizations dikhao aur bhejo",
  "Sentry organizations US mein delete karo",
  "Show my Sentry issues",
  "PagerDuty incidents resolve karo",
  "Show my PagerDuty incident titles",
  "Show my pending PagerDuty incidents",
  "Show my open PagerDuty resolved incidents",
  "Show my PagerDuty triggered incidents page 2",
  "Show my open PagerDuty incidents and acknowledge them",
  "PagerDuty ke open incidents mat dikhao",
  "PagerDuty ke triggered incidents dikhao aur resolve karo",
  "Show my Stripe products",
  "Refund my Stripe payment",
  "Show my active Stripe products and email them",
  "Show the next 5 Stripe products",
  "Show the next 6 active Stripe products",
  "Next 5 active Stripe products starting_after prod_Secret",
  "Next 5 active Stripe products\n",
  "Agle 5 active Stripe products dikhao aur refund karo",
  "Granola notes",
  "Show the next 6 Granola notes",
  "Granola ke agle 05 notes dikhao",
  "Agle 5 Granola notes mat dikhao",
  "Show the next 5 Granola notes page 2",
  "Next 5 Granola notes cursor=private",
  "Show the next Granola notes https://example.test",
  "Next 5 Granola notes\n",
  "Show the next 5 Granola transcripts",
  "Summarize the next 5 Granola notes",
  "Agle 5 Granola notes dikhao aur share karo",
  "Neon ke agle 5 Granola notes dikhao",
  "Show my Granola notes page 2",
  "List my Granola notes for tomorrow",
  "Show my Granola notes from 2026-12-27",
  "Show my Granola notes from today and yesterday",
  "Show my Granola notes from today page 2",
  "Show the next 5 Granola notes from yesterday",
  "Show my Granola notes from today and email them",
  "Show my Granola notes from today\n",
  "Granola ke kal ke notes dikhao",
  "Aaj ke Granola notes mat dikhao",
  "Aaj ke Granola notes dikhao aur share karo",
  "Beete kal ke Granola notes ka summary dikhao",
  "Show my Granola transcripts",
  "Summarize my Granola meeting",
  "Show my Granola note details",
  "Show my Granola notes and Neon projects",
  "Delete my Granola notes",
  "Show my Granola notes and email them",
  "Mere Granola notes mat dikhao",
  "Granola ke notes dikhao aur share karo",
  "Higgsfield status",
  "Recheck Higgsfield",
  "Do not recheck Higgsfield status",
  "Recheck Higgsfield status and download it",
  "Recheck Higgsfield status in 5 minutes",
  "Recheck Higgsfield status " + id,
  "Check my Higgsfield status " + id + " again",
  "Recheck Higgsfield status https://example.test/" + id,
  "Higgsfield status dobara mat check karo",
  `Will my Higgsfield request ${id.slice(1)} expire within 2 hours?`,
  `Will my Higgsfield request https://private.test/${id} expire within 2 hours?`,
  `Will my Higgsfield request ${id} expire within 2 hours? Download it`,
  "Will my Higgsfield request expire within 0 minutes?",
  "Will my Higgsfield request expire within 1.5 hours?",
  "Will my Higgsfield request expire within 1000 hours?",
  "Will my Higgsfield output links expire within 20 minutes?\n",
  "Meri Higgsfield request agle 2 ghante mein expire hogi.",
  "Kya mere Higgsfield output links agle 5 minute mein expire honge aur video bhejo",
  `When does my Higgsfield request ${id.slice(1)} expire?`,
  `When does my Higgsfield request https://private.test/${id} expire?`,
  `When does my Higgsfield request ${id} expire? Download it`,
  "When does my Higgsfield request expire?\n",
  "Meri Higgsfield request kab expire hogi aur video bhejo",
  "When do my Higgsfield output links expire? Download them",
  "When do my Higgsfield output links expire?\n",
  "Mere Higgsfield output links kab expire honge aur video bhejo",
  "When do my Higgsfield output links expire for " + id + "?",
  "Higgsfield ka status phir se check karo aur bhejo",
  "Higgsfield status dobara check karo\nCancel it",
  "Has my Higgsfield status changed since yesterday?",
  "Has my Higgsfield status changed? Send it to me",
  "Has my Higgsfield status changed for " + id,
  "Has my Higgsfield status changed?\n",
  "Higgsfield ka status badla kya aur video bhejo",
  "Higgsfield status change hua kya 5 min baad check karo",
  "Higgsfield ka status mat check karo",
  "Is my Higgsfield request done yet? Download it",
  "Is my Higgsfield request done yet?\n",
  `Is my Higgsfield request ${id.slice(1)} done?`,
  `Is my Higgsfield request https://example.test/${id} done?`,
  `Is my Higgsfield request ${id} and ${id} done?`,
  `Is my Higgsfield request ${id} done? Download it`,
  `Is my Higgsfield request ${id} done?\n`,
  `Meri Higgsfield request ${id} complete hui.`,
  `Meri Higgsfield request ${id} poori ho gayi kya aur bhejo`,
  "Is her Higgsfield request complete?",
  "Is my Higgsfield request done in five minutes?",
  "Meri Higgsfield request complete hui.",
  "Meri Higgsfield request complete hui kya aur video bhejo",
  "Higgsfield request complete mat karo",
  "Finish my Higgsfield request",
  "Show my Higgsfield request " + id.slice(1) + " status",
  "Check Higgsfield status https://example.test/" + id,
  "Check Higgsfield status " + id + "/cancel",
  "Check Higgsfield status " + id + " and " + id,
  "Generate a Higgsfield video",
])("clarifies without authorizing a read for %s", (text) => {
  const turn = cloudTurn(text);
  expect(turn).toHaveProperty("clarification");
  expect(turn).not.toHaveProperty("plugin");
  expect(JSON.stringify(turn)).not.toContain(id);
});

it.each([
  "What is Supabase?",
  "Summarize my project statuses",
  "Give me a summary of Supabase",
  "Remind me to summarize my Supabase project statuses",
  "Check again",
  "Recheck status",
  "Has the status changed?",
  "Is it done yet?",
  "Request complete hui kya?",
  "Status badla kya?",
  "Dobara check karo",
  "Remind me to recheck Higgsfield status",
  "How do I create a Neon project?",
  "Remind me to check my Stripe products tomorrow",
  "Watch this job https://jobs.lever.co/stripe/" + id,
  "Is job ko track karo https://jobs.lever.co/sentry/" + id,
  "Show my release watch status for https://github.com/supabase/supabase",
  "Show my GitHub PR https://github.com/cloudflare/example/pull/5",
  "Show my Railway projects",
  "Show the next 5 projects",
  "Next",
  "Show the next 5 notes",
  "Remind me to check the next 5 Neon projects",
  "Add granola to my shopping list",
  "Mujhe granola ki recipe batao",
  "How do I connect Granola notes?",
  "Remind me to check my Granola notes tomorrow",
  "Show my GitHub PR https://github.com/granola/notes/pull/5",
])("preserves unrelated workflows for %s", (text) => {
  expect(cloudTurn(text)).toBeUndefined();
});
