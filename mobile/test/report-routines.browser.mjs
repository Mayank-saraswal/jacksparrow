// node mobile/test/report-routines.browser.mjs
// Real Home + tRPC client in React Native Web. No backend or native device.
import assert from "node:assert/strict";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import superjson from "superjson";
import { build } from "vite";

const root = resolve(import.meta.dirname, "..");
const input = resolve(root, "fixture.js"),
  stub = resolve(root, "native-stubs.js");
const bundle = await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "error",
  oxc: { jsx: { runtime: "automatic" } },
  define: { __DEV__: "false" },
  resolve: {
    dedupe: ["react", "react-dom"],
    extensions: [".web.js", ".js", ".jsx", ".ts", ".tsx", ".json", ".mjs"],
    alias: [
      {
        find: /^(expo-crypto|expo-document-picker|expo-file-system|@react-native\/assets-registry\/registry|.*NativeSvgSoundModule)$/,
        replacement: stub,
      },
      {
        find: "react-native",
        replacement: resolve(
          root,
          "node_modules/react-native-web/dist/index.js",
        ),
      },
      {
        find: "react-native-svg",
        replacement: resolve(
          root,
          "node_modules/react-native-svg/lib/module/elements.web.js",
        ),
      },
    ],
  },
  plugins: [
    {
      name: "offline-fixture",
      resolveId(id) {
        if (id === input || id === stub) return id;
      },
      load(id) {
        if (id === stub)
          return "export const randomUUID=()=>crypto.randomUUID(),getAssetByID=()=>null,File=class{},getDocumentAsync=async()=>({canceled:true}); export default null;";
        if (id === input)
          return `
      import {createElement} from 'react';
      import {createRoot} from 'react-dom/client';
      import {Home} from './src/Home';
      import {preview} from './src/preview';
      import {service} from './src/client';
      const url = location.pathname==='/offline' ? '' : location.origin;
      const api = url ? service(url, async()=>'fictional', window.fetch.bind(window)) : preview;
      createRoot(document.querySelector('main')).render(createElement(Home,{api,url,name:'Reva',workspace:location.pathname==='/workspace'}));
    `;
      },
    },
  ],
  build: { write: false, rollupOptions: { input } },
});
const js = bundle.output.find((x) => x.type === "chunk").code;
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
try {
  const origin = "https://fictional.test";
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    timezoneId: "UTC",
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const errors = [],
    writes = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  const expiresAt = new Date(Date.now() + 86400000);
  const watches = ["Paused", "Active", "Expired"].map((goal, i) => ({
    goal,
    id: "w" + i,
    kind: "reply",
    state: "waiting_for_event",
    scope: {},
    paused: i === 0,
    expiresAt: i === 2 ? new Date(0) : expiresAt,
  }));
  const text =
    "Simulation only · fictional data.\nDaily at 08:30 (UTC).\nPrivate chat and Activity.";
  let report;
  function mutation(input) {
    writes.push(input);
    const { action, spec } = input;
    if (action === "preview") {
      const version = (input.target?.version ?? 0) + 1;
      report = {
        id: "report",
        kind: "routine",
        goal: "Personal report",
        state: "waiting_for_approval",
        version,
        expiresAt,
        routine: {
          spec,
          history: [],
          status: "Preview ready",
          revision: version,
          preview: {
            text: spec.skill === "reply" ? "Expired sample" : text,
            proof: String(version).repeat(64),
            until: (spec.skill === "reply"
              ? new Date(0)
              : new Date(Date.now() + 600000)
            ).toISOString(),
          },
        },
      };
    } else {
      report.version++;
      report.state = action === "cancel" ? "canceled" : "waiting_for_event";
      report.paused = action === "pause";
      report.routine.preview = undefined;
      report.routine.status = {
        enable: "Enabled",
        pause: "Paused",
        resume: "Resumed",
        stop_run: "Run stopped",
        cancel: "Canceled",
      }[action];
      report.routine.history = ["Last check · No change"];
    }
    return { id: report.id, version: report.version, routine: report.routine };
  }
  await p.route("**/*", (r) => {
    const req = r.request(),
      u = new URL(req.url()),
      path = u.pathname;
    if (u.origin !== origin) {
      errors.push("Unexpected origin");
      return r.abort();
    }
    if (path === "/app.js")
      return r.fulfill({ contentType: "application/javascript", body: js });
    if (path === "/api/live")
      return r.fulfill({ contentType: "text/event-stream", body: "" });
    if (path === "/api/chat")
      return r.fulfill({ json: { items: [], next: null, task: null } });
    if (path.startsWith("/api/trpc/")) {
      if (req.headers().authorization !== "Bearer fictional")
        errors.push("Missing fixture identity");
      const json = path
        .slice("/api/trpc/".length)
        .split(",")
        .map((method, i) => {
          let value = [];
          if (req.method() === "POST") {
            if (method !== "assistant.routine")
              errors.push("Unexpected mutation");
            value = mutation(superjson.deserialize(req.postDataJSON()[i]));
          } else if (method === "assistant.list")
            value = {
              events: [],
              tasks: report ? [report, ...watches] : watches,
              prefs: null,
            };
          return { result: { data: superjson.serialize(value) } };
        });
      return r.fulfill({ json });
    }
    if (!["/", "/workspace", "/offline"].includes(path)) return r.abort();
    return r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta charset=utf-8><style>body,main,html{margin:0;display:flex;flex-direction:column;height:100%;background:#fffdfa}</style><main></main><script type=module src="/app.js"></script>',
    });
  });
  const by = (role, name) => p.getByRole(role, { name, exact: true });
  const button = (name) => by("button", name).first();
  const tap = (name) => button(name).click(),
    tab = (name) => by("tab", name).click(),
    pick = (name) => by("radio", name).click();
  const see = (name) => p.getByText(name, { exact: true }).first().waitFor();
  async function capture(name) {
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (!process.env.SCREEN_DIR) return;
    mkdirSync(process.env.SCREEN_DIR, { recursive: true });
    await p.screenshot({
      path: resolve(process.env.SCREEN_DIR, "expo-report-" + name + ".png"),
    });
  }
  await p.goto(origin);
  await tab("Watches");
  await tap("New report routine");
  const time = p.getByPlaceholder("HH:MM (24-hour)");
  await time.fill("25:30");
  assert(await button("Test and preview").isDisabled());
  await time.fill("08:30");
  await pick("Private chat");
  await capture("form");
  await tap("Test and preview");
  await see("Enable routine");
  assert.deepEqual(writes[0], {
    action: "preview",
    spec: {
      skill: "upcoming",
      trigger: "daily",
      zone: "UTC",
      destination: "chat",
      time: "08:30",
    },
  });
  assert.equal(await p.getByText(/Simulation only/).textContent(), text);
  assert(!(await p.locator("body").innerText()).includes("1".repeat(64)));
  assert.equal(await button("Activate").count(), 0);
  await capture("preview");

  await tab("Activity");
  await tap("Edit and test");
  await tap("Test and preview");
  await see("Enable routine");
  assert.deepEqual(writes[1].target, { id: "report", version: 1 });
  await tap("Enable routine");
  await see("Report · Enabled");
  assert.deepEqual(writes[2], {
    action: "enable",
    id: "report",
    version: 2,
    proof: "2".repeat(64),
  });
  await tap("Run history");
  await see("Last check · No change");
  await capture("history");
  await tap("Pause");
  await see("Report · Paused");
  await tap("Resume");
  await see("Report · Resumed");
  report.state = "running";
  report.version++;
  await tab("Watches");
  await see("Stop this run");
  await tap("Stop this run");
  await see("Report · Run stopped");
  assert.deepEqual(writes.at(-1), {
    id: "report",
    action: "stop_run",
    version: 6,
  });
  await tap("Cancel routine");
  await see("Report · Canceled");

  report = undefined;
  await p.goto(origin + "/workspace");
  await tab("Watches");
  await tap("New report routine");
  await pick("Unread reply");
  assert.equal(
    await p.getByRole("radio", { name: /Paused|Expired/ }).count(),
    0,
  );
  assert(await button("Test and preview").isDisabled());
  await pick("Active");
  await pick("Daily");
  await time.fill("06:45");
  await pick("After a reply");
  await capture("watch");
  await tap("Test and preview");
  await see("Test again to get a fresh preview.");
  assert.deepEqual(writes.at(-1).spec, {
    skill: "reply",
    trigger: "after_reply",
    time: "09:00",
    zone: "UTC",
    watchId: "w1",
    destination: "activity",
  });
  assert.equal(await button("Enable routine").count(), 0);
  await tap("Decline");
  await see("Report · Canceled");
  await p.goto(origin + "/offline");
  await tab("Watches");
  await see("New reminder");
  assert.equal(await button("New report routine").count(), 0);
  assert.deepEqual(
    writes.map((x) => x.action),
    [
      "preview",
      "preview",
      "enable",
      "pause",
      "resume",
      "stop_run",
      "cancel",
      "preview",
      "cancel",
    ],
  );
  assert.deepEqual(errors, []);
  console.log(
    "Expo web report controls passed. Personal, workspace and offline with 9 intercepted mutations.",
  );
} finally {
  await browser.close();
}
