import { useEffect, useRef, useState } from "react";
import { ClerkProvider, SignIn, useClerk, useAuth } from "@clerk/react";
import { ChatWelcome } from "@/app/(app)/dashboard/_components/chat-home";
import { useChatScroll } from "@/app/_components/use-chat-scroll";
import { composing } from "@/lib/ime";
import { ArrowUp } from "@phosphor-icons/react";
const connection = { current: null };
function Room({ getToken, sessionId, scope }) {
  const [chat, show] = useState(null);
  const [locked, lock] = useState(false);
  const [version, reload] = useState(0);
  const [pending, wait] = useState(false);
  const [confirm, ask] = useState(false);
  const dialog = useRef(null);
  const clerk = useClerk();
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const drop = () => {
      controller.abort();
      clearTimeout(timer);
      connection.current = null;
      show(null);
      lock(true);
      ask(false);
    };
    const session = {
      token: getToken,
      sessionId,
      signal: controller.signal,
      drop,
    };
    const check = async (first = false) => {
      clearTimeout(timer);
      try {
        const view = await request(session, { op: "read" });
        if (controller.signal.aborted) return;
        if (!first && view.seq !== session.seq) {
          drop();
          return;
        }
        session.seq = view.seq;
        if (first) {
          connection.current = session;
          show(view.messages);
        }
        timer = setTimeout(() => check(), 30000);
      } catch {
        if (!controller.signal.aborted) drop();
      }
    };
    const visibility = () => {
      if (document.hidden) drop();
    };
    document.addEventListener("visibilitychange", visibility);
    const expiry = setTimeout(
      drop,
      Math.min(15 * 60000, Math.max(0, Date.parse(scope.expires) - Date.now())),
    );
    lock(false);
    show(null);
    check(true);
    return () => {
      clearTimeout(expiry);
      clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", visibility);
      if (connection.current === session) connection.current = null;
    };
  }, [version, sessionId, getToken, scope.expires]);
  async function clear() {
    const session = connection.current;
    if (!session) return;
    wait(true);
    try {
      await request(session, {
        op: "erase",
        seq: session.seq,
        confirm: "erase this test chat",
      });
      dialog.current?.close();
      reload((v) => v + 1);
    } catch {
      session.drop();
    } finally {
      ask(false);
      wait(false);
    }
  }
  return (
    <>
      <header className="bar">
        <button onClick={() => dialog.current.showModal()}>
          Private test · {scope.revision.slice(0, 8)}
        </button>
        <span>Fictional data only · Chat saved · AI and actions off</span>
        <button
          onClick={() => {
            connection.current?.drop();
            void clerk.signOut({ redirectUrl: scope.origin + "/" });
          }}
        >
          Sign out
        </button>
      </header>
      {locked ? (
        <section className="notice" role="alert">
          Chat locked or changed. Check access and reload before retrying. A
          previous turn may have been saved.
          <button onClick={() => reload((v) => v + 1)}>Recheck</button>
        </section>
      ) : chat ? (
        <Chat disabled={pending} initialMessages={chat} key={version} />
      ) : (
        <p role="status">Checking test access…</p>
      )}
      <dialog
        className="help"
        ref={dialog}
        aria-labelledby="heading"
        onClose={() => ask(false)}
      >
        <h2 id="heading">Your private test chat</h2>
        <p>
          Use fictional examples only. This test stores up to 32 turns. Access
          ends by {new Date(scope.expires).toLocaleString()}. Clear your chat
          when done. Backups may persist.
        </p>
        <p>
          Try “Kal Sam ke saath 6 baje reminder”, “Prepare an email” or “Remind
          me every Friday at 5 PM to plan next week”. Examples only. Nothing is
          scheduled or sent.
        </p>
        <p>Bots, connectors, AI, voice and external actions are unavailable.</p>
        {confirm ? (
          <button disabled={pending} onClick={clear}>
            Confirm erase this test chat
          </button>
        ) : (
          <button disabled={!chat || pending} onClick={() => ask(true)}>
            Clear test chat
          </button>
        )}
        <button onClick={() => dialog.current.close()}>Close</button>
      </dialog>
    </>
  );
}
function App({ scope }) {
  const a = useAuth();
  if (!a.isLoaded) return <p role="status">Checking sign-in…</p>;
  if (!a.isSignedIn)
    return (
      <main className="login">
        <h1>Hedwigs · Owner test</h1>
        <p>Sign in with the designated owner account.</p>
        <SignIn
          appearance={{ elements: { footerAction: "hidden" } }}
          routing="virtual"
          forceRedirectUrl={scope.origin + "/"}
          withSignUp={false}
        />
      </main>
    );
  if (a.orgId || !a.sessionId)
    return <p role="alert">Switch to the designated personal session.</p>;
  return (
    <Room
      scope={scope}
      key={a.sessionId}
      sessionId={a.sessionId}
      getToken={a.getToken}
    />
  );
}
async function request(session, body, signal) {
  const token = await session.token({ skipCache: true });
  if (!token || session.signal.aborted) throw Error("No session");
  const r = await fetch("/api/chat", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([
      session.signal,
      AbortSignal.timeout(10000),
      ...(signal ? [signal] : []),
    ]),
    headers: {
      "content-type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
  if (!r.ok || session.signal.aborted) throw Error("Unavailable");
  const data = await r.json();
  if (!Number.isSafeInteger(data.seq) || session.signal.aborted)
    throw Error("Stale");
  return data;
}

function Chat({ initialMessages, disabled }) {
  const [messages, show] = useState(initialMessages),
    [text, edit] = useState(""),
    [busy, wait] = useState(false);
  const scroll = useChatScroll(messages);
  const empty = !messages.length;
  const box = useRef(null);
  const current = useRef(false);
  async function send() {
    const s = connection.current,
      content = text.trim();
    if (!s || current.current || disabled || !content) return;
    current.current = true;
    wait(true);
    try {
      const seq = s.seq;
      const result = await request(s, {
        op: "say",
        seq,
        id: crypto.randomUUID(),
        text: content,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (s !== connection.current || result.seq !== seq + 1 || !result.answer)
        throw Error();
      s.seq = result.seq;
      scroll.follow();
      show([
        ...messages,
        { role: "user", content },
        { role: "assistant", content: result.answer },
      ]);
      edit("");
    } catch {
      s.drop();
    } finally {
      current.current = false;
      wait(false);
    }
  }
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!empty && (
        <div
          ref={scroll.attach}
          role="log"
          aria-label="Conversation"
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4"
        >
          <div className="mx-auto max-w-2xl py-4">
            {messages.map((m, i) => (
              <div
                key={i}
                className={
                  "my-4 [overflow-wrap:anywhere] whitespace-pre-wrap " +
                  (m.role === "user"
                    ? "bg-muted ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md px-4 py-2.5"
                    : "prose-answer")
                }
              >
                {m.content}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className={empty ? "letter-home" : "letter-footer"}>
        <div className="letter-column">
          {empty && <ChatWelcome firstName="Mayank" />}
          <div className="letter-composer">
            <textarea
              ref={box}
              aria-label="Message Hedwigs"
              rows={2}
              maxLength={500}
              spellCheck={false}
              autoComplete="off"
              value={text}
              readOnly={busy || disabled}
              placeholder="Try a reminder or routine…"
              className="letter-input"
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !composing(e.nativeEvent)
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="contents md:flex md:items-center md:justify-between">
              <span className="text-xs" role="status">
                {busy ? "Saving…" : ""}
              </span>
              <button
                className="letter-send"
                aria-label="Send"
                disabled={!text.trim() || busy || disabled}
                onClick={() => void send()}
              >
                <ArrowUp weight="bold" size={20} />
              </button>
            </div>
          </div>
          {empty && (
            <div className="flex flex-wrap gap-3 py-4 text-sm">
              {[
                "Kal Sam ke saath 6 baje reminder",
                "Remind me every Friday at 5 PM to plan next week",
                "Prepare an email",
              ].map((example) => (
                <button
                  className="bg-muted min-h-11 rounded-xl px-3 text-left"
                  key={example}
                  disabled={busy || disabled}
                  onClick={() => {
                    edit(example);
                    box.current?.focus();
                  }}
                >
                  {example}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
export default function Owner({ pk, expires, origin, revision }) {
  useEffect(() => {
    const hide = () => connection.current?.drop();
    const restore = (e) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  if (location.href !== origin + "/" || self !== top)
    return <p>Private test locked.</p>;
  return (
    <ClerkProvider
      publishableKey={pk}
      telemetry={{ disabled: true }}
      allowedRedirectOrigins={[origin]}
      signInForceRedirectUrl={origin + "/"}
      afterSignOutUrl={origin + "/"}
    >
      <App scope={{ origin, expires, revision }} />
    </ClerkProvider>
  );
}
