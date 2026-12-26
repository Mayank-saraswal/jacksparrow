import { expect, it } from "vitest";
import { parseReleaseRequest, releaseTarget } from "./release-request";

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
