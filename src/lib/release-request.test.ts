import { expect, it } from "vitest";
import { retryTimeRequest } from "./retry-time-request";
import {
  parseReleaseRequest,
  releaseStatusRequest,
  releaseTarget,
} from "./release-request";

const link = "https://github.com/Orbit/Tools";

it.each([
  ["Is repo ki releases track karo " + link, true],
  ["Iski releases pe nazar rakhna:\n" + link + "/releases/", true],
  [link + " ki nayi stable release aaye toh mujhe bata dena", true],
  ["Jab " + link + " ka naya version aaye to batana", true],
  ["Mujhe jab " + link + " ki nayi release aaye toh batana", true],
  ["GitHub releases ko monitor kro " + link, true],
  [link + " ke releases watch kar do", true],
  ["Watch releases for " + link, false],
  ["Monitor GitHub releases on " + link + "/releases", false],
  ["Track releases of " + link + "/", false],
] as const)(
  "binds a release command to a single repository in %s",
  (text, hinglish) => {
    expect(parseReleaseRequest(text)).toMatchObject({
      repository: "orbit/tools",
      hinglish,
    });
  },
);

it.each([
  "Is repo ki releases track karo",
  "Releases track kro https://github.com.invalid/Orbit/Tools",
  "Releases track kro " + link + "/issues",
  "Watch releases for " + link + "?ref=private",
  "Releases track kro " + link + " aur " + link,
  "Track releases on " + link + " or https://github.com/Else/Where",
])("asks for a single public repository in %s", (text) => {
  const request = parseReleaseRequest(text);
  expect(request).toBeDefined();
  expect(request?.repository).toBeUndefined();
  expect(releaseTarget(text)).toBeUndefined();
});

it.each([
  "Is repo ki releases track mat karo " + link,
  "GitHub releases nahi track karna " + link,
  "Inki releases track nhi karna " + link,
  "Do not monitor releases for " + link,
  "Don't watch releases for " + link,
  "Never notify me about releases for " + link,
  "Stop tracking releases for " + link,
  "Watch pull requests on " + link,
  "Notify me for beta releases of " + link,
  "Releases track mt karna " + link,
  "Summarize " + link,
  "https://github.com/track/releases",
])("does not authorize a release proposal for %s", (text) => {
  expect(parseReleaseRequest(text)?.repository).toBeUndefined();
  expect(releaseTarget(text)).toBeUndefined();
});

it.each([
  "Track releases for " + link + " until Friday",
  "Sirf beta releases track karo " + link,
  "Explain how to watch releases for " + link,
  "Show today's brief with GitHub releases",
])("does not turn a different request into a daily watch for %s", (text) => {
  expect(parseReleaseRequest(text)).toBeUndefined();
});

it.each([
  ["Is repo ki release watch kab check hogi? " + link, true],
  [link + "/releases/ ka agla release check kab hai?", true],
  ["GitHub release watch ka status dikhao " + link, true],
  ["When is the next release check for " + link + "?", false],
  ["When will you check releases for " + link + "/releases?", false],
  ["Show my release watch status for " + link, false],
] as const)("keeps release status read-only for %s", (text, hinglish) => {
  expect(releaseStatusRequest(text)).toEqual({
    repository: "orbit/tools",
    hinglish,
  });
  expect(parseReleaseRequest(text)).toBeUndefined();
  expect(releaseTarget(text)).toBeUndefined();
});

it.each([
  "",
  link + "/issues",
  link + "?ref=private",
  link + " or " + link,
  "https://github.com.invalid/Orbit/Tools",
])("clarifies an unclear release status target %s", (target) => {
  expect(releaseStatusRequest("Release watch status for " + target)).toEqual({
    repository: undefined,
    hinglish: false,
  });
});

it.each([
  "Watch releases for ",
  "Stop the release watch for ",
  "Show today's brief with GitHub releases ",
  "Release watch status and activate ",
])(
  "does not misread a different request as a release status lookup in %s",
  (request) => {
    expect(releaseStatusRequest(request + link)).toBeUndefined();
  },
);

it.each([
  ["Is repo ko last successfully kab check kiya tha? " + link, true],
  [link + "/releases/ ki releases last kab check ki thi?", true],
  [link + " ka last successful release check kab hua tha?", true],
  ["When did you last check releases for " + link + "?", false],
  ["When did you last successfully check GitHub releases for " + link, false],
  ["When was the last successful release check for " + link, false],
] as const)("asks for the last successful check in %s", (text, hinglish) => {
  expect(releaseStatusRequest(text)).toEqual({
    repository: "orbit/tools",
    hinglish,
    last: true,
  });
  expect(parseReleaseRequest(text)).toBeUndefined();
  expect(releaseTarget(text)).toBeUndefined();
});

it.each(["", link + "?ref=private", link + "/issues", link + " aur " + link])(
  "requires one public GitHub link for a last check in %s",
  (target) => {
    expect(
      releaseStatusRequest(
        "Is repo ko last successfully kab check kiya tha? " + target,
      ),
    ).toEqual({
      repository: undefined,
      hinglish: true,
      last: true,
    });
  },
);

it.each([
  "When did they last publish a release for ",
  "When was the last failed release check for ",
  "Check releases now for ",
])("does not use saved success time for %s", (request) => {
  expect(releaseStatusRequest(request + link)).toBeUndefined();
});

it.each([
  ["Which of my release watches are waiting for a retry?", false],
  ["Which GitHub release watches are retrying?", false],
  ["Show me my pending release watch retries", false],
  ["List pending GitHub release retries.", false],
  ["Meri kaun si GitHub release watches retry ka wait kar rahi hain?", true],
  ["Kon kon si release watches retry pe hai?", true],
  ["Pending release retries dikhao", true],
  ["Meri pending GitHub release retries batao", true],
] as const)("reads only pending release retries in %s", (text, hinglish) => {
  expect(releaseStatusRequest(text)).toEqual({ hinglish, retries: "list" });
  expect(parseReleaseRequest(text)).toBeUndefined();
  expect(releaseTarget(text)).toBeUndefined();
});

it.each([
  link,
  link + "/issues",
  link + " aur " + link,
  "https://example.test/",
])(
  "does not widen a targeted retry question to all watches for %s",
  (target) => {
    const text = "Pending GitHub release retries dikhao " + target;
    expect(releaseStatusRequest(text)).toEqual({
      hinglish: true,
      retries: "clarify",
    });
    expect(releaseTarget(text)).toBeUndefined();
  },
);

it.each([
  "Retry my release watches now",
  "Don't show pending release retries",
  "Show pending release retries and activate them",
  "Show job retries",
  "Release watch retry karo",
  "Show my release watch status for " + link,
])("does not list retries for %s", (text) => {
  expect(releaseStatusRequest(text)?.retries).toBeUndefined();
});

it.each([
  ["When did the first release watch last succeed?", 1, false],
  ["When did the second one last succeed?", 2, false],
  ["When did the 3rd repo last succeed?", 3, false],
  ["When did the fourth one last succeed?", 4, false],
  ["When did the 5th one last succeed?", 5, false],
  ["Pehli wali ka last successful release check kab hua tha?", 1, true],
  ["Doosri wali repo last successfully kab check hui thi?", 2, true],
  ["Dusri wali ka last successful release check kab tha?", 2, true],
  ["Teesri repo last successfully kab check hui thi?", 3, true],
  ["Chauthi wali ka last successful release check kab hua tha?", 4, true],
  ["Paanchvi wali repo last successfully kab check hui thi?", 5, true],
] as const)(
  "asks for saved success evidence at the displayed position in %s",
  (text, ordinal, hinglish) => {
    expect(releaseStatusRequest(text)).toEqual({ ordinal, hinglish });
    expect(releaseTarget(text)).toBeUndefined();
    expect(parseReleaseRequest(text)).toBeUndefined();
  },
);

it.each([
  "When did the first or second one last succeed?",
  "When did the second payment last succeed?",
  "When did the next one last succeed?",
  "Retry the second one",
  "When did the second one last succeed? " + link,
  link + " Doosri wali repo last successfully kab check hui thi?",
  "Dusri wali release watch activate karo",
])("does not select a retry by position for %s", (text) => {
  expect(releaseStatusRequest(text)?.ordinal).toBeUndefined();
});

it.each([
  ["When was the last successful release check? ", false],
  ["Last successful release check kab hua tha? ", true],
] as const)(
  "accepts the retry clarification example with a link in %s",
  (text, hinglish) => {
    expect(releaseStatusRequest(text + link)).toEqual({
      repository: "orbit/tools",
      last: true,
      hinglish,
    });
  },
);

it.each([
  ["When will the first release watch retry?", 1, false],
  ["When will the second one retry?", 2, false],
  ["When will the 3rd repo retry?", 3, false],
  ["When will the fourth one retry?", 4, false],
  ["When will the 5th one retry?", 5, false],
  ["Pehli wali ka agla retry kab hai?", 1, true],
  ["Doosri wali ka retry kab hoga?", 2, true],
  ["Dusri repo ka next retry kab hai?", 2, true],
  ["Teesri wali repo ka retry kab hoga?", 3, true],
  ["Chauthi wali ka retry kab hai?", 4, true],
  ["Paanchvi wali ka retry kab hoga?", 5, true],
] as const)("reads the saved retry time for %s", (text, ordinal, hinglish) => {
  expect(retryTimeRequest(text)).toEqual({
    kind: /repo|release watch/i.test(text) ? "release" : "either",
    ordinal,
    hinglish,
  });
  expect(releaseTarget(text)).toBeUndefined();
  expect(parseReleaseRequest(text)).toBeUndefined();
});

it.each([
  "When will the first or second one retry?",
  "When will the second payment retry?",
  "When will the second one retry and notify me?",
  "Retry the second release watch now",
  "Doosri wali ka retry abhi karo",
  "Doosri ya teesri wali ka retry kab hoga?",
])("does not select a retry time for %s", (text) => {
  expect(retryTimeRequest(text)).toBeUndefined();
});

it.each([
  "When will the second one retry? " + link,
  link + " Doosri wali ka retry kab hoga?",
  "When will the first one retry? " + link + " or " + link,
])("does not choose between an ordinal and links in %s", (text) => {
  const request = retryTimeRequest(text);
  expect(request?.kind).toBe("either");
  expect(request?.ordinal).toBeUndefined();
  expect(request).not.toHaveProperty("repository");
  expect(releaseTarget(text)).toBeUndefined();
});

it.each([
  ["Is this release retry still pending? " + link, false],
  ["Is my GitHub release retry pending for " + link + "?", false],
  ["Is the release retry for " + link + "/releases/ still pending?", false],
  ["Is the release watch retry for " + link + " still pending?", false],
  ["Is the release watch for " + link + " still pending retry?", false],
  ["Is my GitHub release watch pending retry? " + link, false],
  ["When will my release watch retry? " + link, false],
  ["When will the release watch for " + link + " retry?", false],
  ["Is repo ki release watch ka retry kab hoga? " + link, true],
  ["Is repo ka retry abhi bhi pending hai? " + link, true],
  ["Kya is repo ka retry abhi bhi pending hai? " + link, true],
  ["Is repo ka retry abhi bhi pending hai kya? " + link, true],
  ["Kya " + link + " ka release retry pending hai?", true],
  ["Kya is repo ki release watch ka retry pending hai? " + link, true],
  [link + " ka release retry pending hai?", true],
  ["Is repo ka GitHub release retry abhi bhi pending hai " + link, true],
] as const)(
  "checks the saved retry for one linked repo in %s",
  (text, hinglish) => {
    expect(releaseStatusRequest(text)).toEqual({
      repository: "orbit/tools",
      retries: "status",
      hinglish,
    });
    expect(releaseTarget(text)).toBeUndefined();
    expect(parseReleaseRequest(text)).toBeUndefined();
  },
);

it.each([
  "",
  link + "/issues",
  link + "?ref=private",
  link + " or " + link,
  "https://example.test/Orbit/Tools",
])(
  "clarifies a retry status question without one public target in %s",
  (target) => {
    expect(
      releaseStatusRequest("Is this release retry still pending? " + target),
    ).toEqual({ repository: undefined, retries: "status", hinglish: false });
  },
);

const other = "https://github.com/Acme/Other";
it.each([
  [
    "Is the release retry for " + link + " or " + other + " still pending?",
    false,
  ],
  [
    "Is my release watch for " + link + " and " + other + " pending retry?",
    false,
  ],
  ["Kya " + link + " ya " + other + " ka release retry pending hai?", true],
  ["Is repo ka retry " + link + " aur " + other + " pending hai kya?", true],
] as const)(
  "clarifies retry alternatives without choosing a repo in %s",
  (text, hinglish) => {
    expect(releaseStatusRequest(text)).toEqual({
      repository: undefined,
      retries: "status",
      hinglish,
    });
    expect(releaseTarget(text)).toBeUndefined();
    expect(parseReleaseRequest(text)).toBeUndefined();
  },
);

it.each([
  "Is the first release watch still pending retry?",
  "When will the second release watch retry and notify me?",
  "Is the release watch retry pending? Retry now",
])(
  "never authorizes a watch for an unsupported retry question in %s",
  (question) => {
    const text = question + " " + link;
    expect(releaseStatusRequest(text)).toBeUndefined();
    expect(releaseTarget(text)).toBeUndefined();
    expect(parseReleaseRequest(text)).toBeUndefined();
  },
);

it.each([
  "Is my payment retry still pending?",
  "Is the release watch still pending?",
  "Is the release watch retry still pending? Activate it",
  "Is the release retry for or still pending?",
  "Kya payment retry pending hai?",
  "Kya is repo ka retry pending hai aur use chalao",
  "Is this release retry still pending? Retry now",
  "Is repo ka retry abhi karo",
  "Is repo ka retry pending hai aur use chalao",
  "Watch releases and retry now for",
])("does not read retry status for %s", (text) => {
  expect(releaseStatusRequest(text + " " + link)).toBeUndefined();
});
