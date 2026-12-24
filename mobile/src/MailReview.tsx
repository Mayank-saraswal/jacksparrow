import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import type { MailPage, ReviewState, Service } from "./client";
import { Action, Label, s, usePalette } from "./theme";

// Keep subject lines and addresses as plain text, including apparent links.
function preview(value: string | null, limit: number) {
  const chars = Array.from(
    (value ?? "")
      .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return chars.length > limit
    ? chars.slice(0, limit).join("") + "…"
    : chars.join("");
}

function MailRow({
  item,
  api,
  offline,
}: {
  item: MailPage["items"][number];
  api: Service;
  offline: boolean;
}) {
  const p = usePalette();
  const [saved, setSaved] = useState<ReviewState>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const state =
    saved && saved.reviewVersion > item.reviewVersion ? saved : item;
  const label = state.reviewedAt ? "Undo review" : "Mark reviewed";
  async function changeReview() {
    if (offline) {
      setError("Preview only. Connect your account to save reviews.");
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      setSaved(
        await api.setMailReview({
          id: item.id,
          reviewed: !state.reviewedAt,
          version: state.reviewVersion,
        }),
      );
    } catch {
      setError("Couldn’t confirm that change. Refresh scheduled mail.");
    } finally {
      setSaving(false);
    }
  }
  const recipient = preview(item.recipient, 254);
  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: p.line,
        paddingVertical: 15,
        gap: 3,
      }}
    >
      <Label muted style={s.small}>
        Scheduled ·{" "}
        {item.sendAt.toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        })}
      </Label>
      <Label style={{ fontWeight: "600" }}>
        {preview(item.subject, 160) || "No subject"}
      </Label>
      <Label muted>
        {recipient ? "To " + recipient : "Recipient unavailable"}
        {recipient && item.recipientCount > 1
          ? " +" + (item.recipientCount - 1) + " more"
          : ""}
      </Label>
      <View style={[s.wrap, { justifyContent: "space-between" }]}>
        <Text
          accessibilityLiveRegion="polite"
          style={[s.small, { color: p.sub }]}
        >
          {state.reviewedAt
            ? "Reviewed " +
              state.reviewedAt.toLocaleDateString(undefined, {
                day: "numeric",
                month: "short",
                year: "numeric",
              })
            : "Needs review"}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Updates only this review. The email stays unconfirmed."
          accessibilityState={{ busy: saving, disabled: saving || !!error }}
          disabled={saving || !!error}
          onPress={() => void changeReview()}
          style={({ pressed }) => ({
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 14,
            backgroundColor: p.soft,
            borderRadius: 22,
            opacity: pressed || saving || error ? 0.55 : 1,
          })}
        >
          <Text style={{ fontWeight: "600", color: p.ink }}>
            {saving ? "Saving…" : label}
          </Text>
        </Pressable>
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={[s.small, { color: p.err }]}>
          {error}
        </Text>
      )}
    </View>
  );
}

export function MailReview({
  api,
  close,
  offline,
}: {
  api: Service;
  close: () => void;
  offline: boolean;
}) {
  const p = usePalette();
  // Keep only cursor IDs for backward navigation. A refresh starts at newest.
  const [trail, navigate] = useState<string[]>([]);
  const [page, show] = useState<MailPage | "error">();
  const cursor = trail.at(-1);
  const older = page && page !== "error" ? page.nextCursor : null;
  function open(next: string[]) {
    show(undefined);
    navigate(next);
  }
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => back.remove();
  }, [close]);
  useEffect(() => {
    let current = true;
    void api.reviewMail(trail.at(-1)).then(
      (result) => {
        if (current) show(result);
      },
      () => {
        if (current) show("error");
      },
    );
    return () => {
      current = false;
    };
  }, [api, trail]);

  return (
    <View
      style={{ flex: 1, width: "100%", maxWidth: 750, alignSelf: "center" }}
    >
      <View style={[s.row, { paddingHorizontal: 15, paddingVertical: 7 }]}>
        <Action name="Back to Activity" onPress={close}>
          <ArrowLeft size={21} color={p.ink} />
        </Action>
        <Text
          accessibilityRole="header"
          style={[s.heading, { flex: 1, color: p.ink, textAlign: "center" }]}
        >
          Scheduled mail
        </Text>
        <Action
          name="Refresh scheduled mail"
          disabled={!page}
          onPress={() => open([])}
        >
          <RefreshCw size={19} color={p.ink} />
        </Action>
      </View>
      {offline && (
        <Text style={{ color: p.accent, textAlign: "center", fontSize: 12 }}>
          Offline preview · sample data
        </Text>
      )}
      <ScrollView
        key={cursor ?? "latest"}
        contentContainerStyle={{ padding: 20, gap: 16 }}
      >
        {!page ? (
          <ActivityIndicator
            accessibilityLabel="Loading scheduled mail"
            color={p.accent}
          />
        ) : page === "error" ? (
          <>
            <Text accessibilityRole="alert" style={{ color: p.err }}>
              Couldn’t load scheduled mail. Check your connection.
            </Text>
            <Action name="Try again" onPress={() => open([...trail])} />
          </>
        ) : (
          <>
            {page.items.length ? (
              <>
                <View style={{ gap: 5 }}>
                  <Label style={s.title}>Check Gmail Sent</Label>
                  <Label muted>
                    These emails are unconfirmed. Marking one reviewed only
                    updates your list.
                  </Label>
                </View>
                <View>
                  {page.items.map((item) => (
                    <MailRow
                      key={item.id}
                      item={item}
                      api={api}
                      offline={offline}
                    />
                  ))}
                </View>
              </>
            ) : (
              <Label muted>
                {cursor
                  ? "No older emails to show. Refresh to see the latest."
                  : "No unconfirmed scheduled emails."}
              </Label>
            )}
            <View
              style={[
                s.wrap,
                { justifyContent: cursor ? "space-between" : "flex-end" },
              ]}
            >
              {cursor && (
                <Action name="Newer" onPress={() => open(trail.slice(0, -1))} />
              )}
              {older && (
                <Action name="Older" onPress={() => open([...trail, older])} />
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
