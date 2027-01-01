import { build } from "vite";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { mkdirSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const output = await build({
  configFile: false,
  oxc: { jsx: { runtime: "automatic" } },
  publicDir: false,
  logLevel: "error",
  define: { __DEV__: "false" },

  resolve: {
    dedupe: ["react", "react-dom"],
    alias: [
      {
        find: /^(expo-crypto|react-native-svg)$/,
        replacement: resolve("tests/bot-native-stubs.js"),
      },
      { find: "@clerk/nextjs", replacement: resolve("tests/browser-stubs.jsx") },
      { find: "next/link", replacement: resolve("tests/browser-stubs.jsx") },
      {
        find: "react-native",
        replacement: resolve(
          "mobile/node_modules/react-native-web/dist/index.js",
        ),
      },
      { find: "@", replacement: resolve("src") },
    ],
  },
  build: {
    write: false,
    rollupOptions: { input: "tests/bot-ui.jsx" },
    cssCodeSplit: false,
  },
});
const js = output.output.find((x) => x.type === "chunk").code;
const css = output.output.find((x) => x.fileName.endsWith(".css")).source;
const dir = process.env.SCREEN_DIR ?? "/tmp/bot-ui";
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
try {
  for (const [platform, width] of [
    ["desktop", 1280],
    ["web", 390],
    ["expo", 390],
  ]) {
    const native = platform === "expo";
    const p = await browser.newPage({
      viewport: { width, height: 844 },
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    const roster = {
      workspace: false,
      bots: [
        {
          id: randomUUID(),
          name: "Hedwigs",
          role: "primary",
          revision: 1,
          enabled: true,
        },
      ],
      rooms: [],
    };
    const turns = [];
    let posts = 0,
      polls = 0;
    await p.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (path === "/app.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: js,
        });
      if (path === "/api/bots") {
        if (native) assert.equal(req.headers().authorization, "Bearer fixture");
        if (req.method() === "POST") {
          const c = req.postDataJSON();
          if (c.action === "seen") return route.fulfill({ json: { id: c.id } });
          if (c.action === "group") {
            assert.deepEqual(
              c.members,
              roster.bots.slice(1).map((b) => b.id),
            );
            const id = "bot-" + randomUUID();
            roster.rooms.push({
              id,
              lead: roster.bots[0].id,
              members: roster.bots.map((b) => b.id),
              name: c.name,
              kind: "group",
              open: true,
              revision: 1,
            });
            return route.fulfill({ json: { id } });
          }
          assert.equal(c.action, "create");
          const id = randomUUID();
          roster.bots.push({ ...c, id, enabled: true, revision: 1 });
          roster.rooms.push({
            id: "bot-" + id,
            lead: id,
            members: [id],
            name: c.name,
            kind: "direct",
            revision: 1,
            open: true,
          });
          return route.fulfill({ json: { id: "bot-" + id } });
        }
        if (url.searchParams.has("room")) {
          const room = roster.rooms.find(
            (r) => r.id === url.searchParams.get("room"),
          );
          assert(room);
          const id = url.searchParams.get("result");
          return route.fulfill({
            json: {
              room,
              turns: turns.filter(
                (t) => t.room === room.id && (!id || id === t.id),
              ),
            },
          });
        }
        return route.fulfill({ json: roster });
      }
      if (path === "/api/chat") {
        const current = roster.rooms.at(-1);
        const headers = {
          "x-conversation-id": current.id,
          "x-turn-version": "1",
        };
        if (req.method() === "POST") {
          const c = req.postDataJSON();
          assert.equal(c.audience, 1);
          assert.equal(c.conversationId, current.id);
          assert.equal(c.draftRef, undefined);
          if(c.redirect){
             const previous=turns.at(-1);
             assert.deepEqual(c.redirect,{id:previous.id,version:previous.version});
             assert.equal(previous.state,"queued");
             assert.equal(c.messages[0].content,"pehle wali rok do, sirf summary");
             previous.state="canceled";previous.version++;
          }
          posts++;
          turns.push({
            id: c.requestId,
            room: current.id,
            seq: String(posts),
            actor: current.kind === "group" ? "Hedwigs" : "Mira",
            text: c.messages[0].content,
            state: "queued", version:1,
            result: null,
          });
          return route.fulfill({ status: 202, headers, body: "Working…" });
        }
        const row = turns.find(
          (t) => t.id === url.searchParams.get("requestId"),
        );
        assert(row);
        if (req.method() === "DELETE") {
          assert.equal(url.searchParams.get("version"),String(row.version));
          assert.equal(url.searchParams.get("conversationId"),current.id);
          row.state = "canceled";
          return route.fulfill({
            status: 409,
            headers: { ...headers, "x-turn-state": "canceled" },
          });
        }
        if (!polls++) return route.fulfill({ status: 304, headers });
        if (row.state === "canceled")
          return route.fulfill({ status: 409, headers });
        if (row.text === "Wait for me")
          return route.fulfill({ status: 202, headers });
        row.result =
          row.text==="pehle wali rok do, sirf summary"?"Here is the summary": current.kind === "group"
            ? "Mira · Review the deadline.\n\nKavi · Share a short outline."
            : "A scoped reply";
        row.state = "completed";
        return route.fulfill({ headers, body: row.result });
      }
      if (req.resourceType() === "document")
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><meta name="viewport" content="width=device-width"><style>' +
            css +
            ' html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}</style><div id="root"></div><script type="module" src="/app.js"></script>',
        });
      return route.abort();
    });
    const button = (name) => p.getByRole("button", { name, exact: true });
    const capture = async (label) => {
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
      await p.screenshot({ path: dir + "/" + platform + "-" + label + ".png" });
    };
    await p.goto(
      "http://localhost/" + (native ? "expo" : "dashboard?room=roster"),
    );
    await button("New Bot").click();
    await (
      native
        ? p.getByPlaceholder("Name")
        : p.getByRole("textbox", { name: /Name/ })
    ).fill("Mira");
    await button("Save").click();
    await button("Manage Mira").waitFor();
    await capture("roster");
    await (
      native ? button("Mira") : p.getByRole("link", { name: /Mira/ })
    ).click();
    const field = p.getByPlaceholder("Message Mira");
    await field.fill("Plan the week");
    if (native) await button("Send").click();
    else await field.press("Enter");
    await p.getByText("A scoped reply", { exact: true }).waitFor();
    assert.equal(posts, 1);
    await field.fill("Wait for me");
    await button(native ? "Send" : "Send message").click();
    await button("Stop").waitFor();
    await capture("waiting");
    await button("Stop").click();
    await p.getByText("Stopped.", { exact: true }).waitFor();
    assert.equal(posts, 2);
    assert.deepEqual(errors, []);
    if (!native) {
      await p.reload();
      await p.getByText("A scoped reply", { exact: true }).waitFor();
    }
    await button(native ? "Send" : "Send message").waitFor();
    await capture("complete");
    if (native)
      await p.goto(
        "http://localhost/expo?room=" + roster.rooms[0].id + "/" + turns[0].id,
      );
    else await p.getByRole("link", { name: "Open reply" }).click();
    await p.getByText("A scoped reply", { exact: true }).waitFor();
    assert.equal(await field.count(), 0);
    await (
      native
        ? button("Open full chat")
        : p.getByRole("link", { name: "Open full chat" })
    ).click();
    await field.waitFor();
    const back = native
      ? button("Bots")
      : p.getByRole("link", { name: "Bots", exact: true });
    await back.click();
    const name = native
      ? p.getByPlaceholder("Name")
      : p.getByRole("textbox", { name: /Name/ });
    await button("New Bot").click();
    await name.fill("Kavi");
    await button("Save").click();
    await button("Manage Kavi").waitFor();
    await button("New group").click();
    await name.fill("Launch");
    for (const member of ["Mira", "Kavi"]) {
      if (native)
        await p.getByLabel(member, { exact: true }).click({ force: true });
      else await p.getByRole("checkbox", { name: member }).check();
    }
    await button("Save").click();
    await button("Manage Launch").waitFor();
    await (
      native ? button("Launch") : p.getByRole("link", { name: /Launch/ })
    ).click();
    const group = p.getByPlaceholder("Message Launch");
    await group.fill("Plan ka review karo");
    await button("@Kavi").click();
    await button("@Mira").click();
    assert.equal(await group.inputValue(), "@Mira @Kavi Plan ka review karo");
    await button(native ? "Send" : "Send message").click();
    await p.getByText(/Mira · Review the deadline/).waitFor();
    assert.equal(posts, 3);
    assert.equal(
      await p.getByText("A scoped reply", { exact: true }).count(),
      0,
    );
    assert.deepEqual(errors, []);
    await capture("group");
    await group.fill("Wait for me");
    await button(native ? "Send" : "Send message").click();
    await button("Stop").waitFor();
    await group.fill("pehle wali rok do, sirf summary");
    await button("Stop and send instead").click();
    await p.getByText("Here is the summary",{exact:true}).waitFor();
    assert.equal(posts,5);
    assert.deepEqual(errors,[]);
    await capture("redirect");
    console.log(platform,"targeted group redirect passed");
    console.log(
      platform,
      "create, open, send, 304 reconciliation, result link, cancel, create group, two mentions and overflow checks passed",
    );
    await p.goto("http://localhost/"+(native?"expo":"dashboard")+"?room=memory");
    const note=p.getByLabel("Memory text",{exact:true});
    await note.fill("Orchid handover is Thursday");
    if(native)await button("Hedwigs only").click();
    else await p.getByLabel(/Visible to/).selectOption("shared");
    await p.getByText("Use semantic search",{exact:true}).click();
    await button("Save memory").click();
    await p.getByText(/All private Bots .*settings .*v1 .*Semantic search/).waitFor();
    assert.equal(await p.getByText(/linked chats/i).count(), 0);
    await p.getByText(/Effective 2025-01-01 .*Replaced on 2025-04-01/).waitFor();
    await button("Edit").click();
    await note.fill("Orchid handover is Friday");
    await button("Save memory").click();
    await p.getByText(/All private Bots .*settings .*v2 .*Semantic search/).waitFor();
    await p.getByText("Orchid handover is Friday",{exact:true}).waitFor();
    await capture("memory");
    p.once("dialog",d=>d.dismiss());
    await button("Forget").click();
    await button("Edit").waitFor();
    p.once("dialog",d=>d.accept());
    await button("Forget").click();
    await p.getByText("No saved notes here yet.",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(platform,"memory scope, opt-in, revision, edit, canceled and confirmed local deletion passed");
    await p.close();
  }
} finally {
  await browser.close();
}
