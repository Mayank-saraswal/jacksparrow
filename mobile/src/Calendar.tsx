import React, { useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Platform,
  Text,
  View,
  Pressable,
} from "react-native";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import ArrowUpDown from "lucide-react-native/icons/arrow-up-down";
import Svg, { Path } from "react-native-svg";
import { siNetflix, siNotion, siDropbox, siSpotify } from "./brands";
import type { Task } from "./client";
import { renewals } from "./renewals";
import { Label, Action, s, usePalette } from "./theme";
const money = (n: number) => "$" + (n / 100).toFixed(2);
function Icon({ name }: { name: string }) {
  const label = name.toLowerCase(),
    icon = [siNetflix, siNotion, siDropbox, siSpotify].find((i) =>
      label.includes(i.title.toLowerCase()),
    );
  const light = icon === siNotion || label.includes("google");
  return (
    <View
      style={{
        height: 30,
        width: 30,
        backgroundColor: light
          ? "#fff"
          : icon === siDropbox
            ? "#0669f8"
            : "#111",
        borderWidth: 1,
        borderColor: "#0001",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 9,
      }}
    >
      {icon ? (
        <Svg width={23} height={23} viewBox="0 0 24 24">
          <Path
            fill={icon === siDropbox ? "white" : "#" + icon.hex}
            d={icon.path}
          />
        </Svg>
      ) : label === "figma" ? (
        <View style={{ width: 16, flexDirection: "row", flexWrap: "wrap" }}>
          {["#f24e1e", "#ff7262", "#a259ff", "#1abcfe", "#0acf83"].map((c) => (
            <View
              key={c}
              style={{
                backgroundColor: c,
                width: 8,
                height: 8,
                borderRadius: 4,
              }}
            />
          ))}
        </View>
      ) : (
        <Text style={{ color: light ? "#4285f4" : "white", fontWeight: "800" }}>
          {name[0]}
        </Text>
      )}
    </View>
  );
}
export function Calendar({ tasks, add }: { tasks: Task[]; add: () => void }) {
  const p = usePalette(),
    today = new Date();
  const [offset, setOffset] = useState(0),
    [turn, setTurn] = useState(0),
    [byPrice, setPrice] = useState(false);
  const [focus, pick] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;
  const month = (n: number) =>
    new Date(today.getFullYear(), today.getMonth() + n, 1);
  const current = month(offset);
  const upcoming = renewals(tasks, current).filter(
    (r) => offset !== 0 || r.day >= today.getDate(),
  );
  if (byPrice) upcoming.sort((a, b) => b.cents - a.cents);
  const move = async (delta: number) => {
    if (turn) return;
    const reduce = await AccessibilityInfo.isReduceMotionEnabled().catch(
      () => true,
    );
    pick(0);
    setOffset(offset + delta);
    if (reduce) return;
    progress.setValue(delta === 1 ? 0 : 1);
    setTurn(delta);
    Animated.timing(progress, {
      toValue: delta === 1 ? 1 : 0,
      duration: 610,
      useNativeDriver: Platform.OS !== "web",
    }).start(() => setTurn(0));
  };
  function paper(n: number) {
    const date = month(n),
      first = (date.getDay() + 6) % 7;
    const payments = renewals(tasks, date);
    const count = new Date(
      date.getFullYear(),
      date.getMonth() + 1,
      0,
    ).getDate();
    return (
      <View
        style={{
          backgroundColor: p.card,
          borderRadius: 21,
          paddingHorizontal: 12,
          paddingVertical: 13,
          borderWidth: 1,
          borderColor: p.line,
        }}
      >
        <View style={s.row}>
          <Text
            style={{ fontSize: 19, color: p.ink, fontWeight: "600", flex: 1 }}
          >
            {date.toLocaleString("en", { month: "long" })}{" "}
            <Text style={{ color: p.sub, fontWeight: "400" }}>
              {date.getFullYear()}
            </Text>
          </Text>
          {[-1, 1].map((d) => (
            <Pressable
              accessibilityRole="button"
              key={d}
              accessibilityLabel={d === 1 ? "Next month" : "Previous month"}
              style={{
                width: 38,
                height: 44,
                alignItems: "center",
                justifyContent: "center",
              }}
              onPress={() => void move(d)}
            >
              {d === 1 ? (
                <ChevronRight size={19} color={p.sub} />
              ) : (
                <ChevronLeft size={19} color={p.sub} />
              )}
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: "row" }}>
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <Text
              key={d}
              style={{
                flex: 1,
                textAlign: "center",
                fontSize: 12,
                color: p.sub,
                paddingVertical: 6,
              }}
            >
              {d}
            </Text>
          ))}
        </View>
        {Array.from({ length: Math.ceil((first + count) / 7) }, (_, row) => (
          <View key={row} style={{ flexDirection: "row" }}>
            {Array.from({ length: 7 }, (_, col) => {
              const i = 7 * row + col + 1 - first;
              const list = payments.filter((x) => x.day === i);
              const item = list[0];
              const now = n === 0 && i === today.getDate();
              return (
                <Pressable
                  disabled={!item}
                  accessibilityLabel={
                    item
                      ? i + " " + list.map((x) => x.name).join(", ")
                      : undefined
                  }
                  key={i}
                  onPress={() => pick(focus === i ? 0 : i)}
                  style={{
                    flex: 1,
                    height: 43,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {item ? (
                    <View
                      style={{
                        transform: [{ rotate: i % 2 ? "8deg" : "-8deg" }],
                      }}
                    >
                      <Icon name={item.name} />
                      <Text
                        style={{
                          position: "absolute",
                          bottom: -3,
                          right: -4,
                          backgroundColor: p.card,
                          color: p.ink,
                          borderRadius: 6,
                          paddingHorizontal: 3,
                          fontSize: 10,
                          fontWeight: "700",
                        }}
                      >
                        {i}
                        {list.length > 1 ? "+" : ""}
                      </Text>
                    </View>
                  ) : (
                    <Text
                      style={{
                        fontSize: 15,
                        paddingVertical: 6,
                        minWidth: 31,
                        borderRadius: 18,
                        textAlign: "center",
                        overflow: "hidden",
                        fontWeight: "500",
                        backgroundColor: now ? p.ink : "transparent",
                        color: now ? p.paper : p.ink,
                        opacity: i < 1 || i > count ? 0.2 : 1,
                      }}
                    >
                      {new Date(
                        date.getFullYear(),
                        date.getMonth(),
                        i,
                      ).getDate()}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    );
  }
  return (
    <View
      style={{ gap: 15, width: "100%", maxWidth: 410, alignSelf: "center" }}
    >
      <View style={{ alignItems: "center", marginVertical: 17 }}>
        <Text
          style={{
            fontWeight: "600",
            color: p.ink,
            fontSize: 44,
            letterSpacing: -2,
          }}
        >
          {money(upcoming.reduce((n, t) => n + t.cents, 0))}
        </Text>
        <Label muted style={s.small}>
          {offset
            ? "Due in " + current.toLocaleString("en", { month: "long" })
            : "Remaining this month"}
        </Label>
      </View>
      <View
        style={{
          borderRadius: 21,
          backgroundColor: p.card,
          borderBottomWidth: 5,
          borderColor: p.line,
          shadowColor: "#111",
          shadowOpacity: 0.12,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 7 },
          elevation: 3,
          marginVertical: 10,
        }}
      >
        {paper(turn < 0 ? offset - turn : offset)}
        {!!turn && (
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              transformOrigin: "top",
              transform: [
                { perspective: 1000 },
                {
                  rotateX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: ["0deg", "178deg"],
                  }),
                },
              ],
              opacity: progress.interpolate({
                inputRange: [0, 0.5, 1],
                outputRange: [1, 1, 0],
              }),
            }}
          >
            {paper(turn > 0 ? offset - turn : offset)}
          </Animated.View>
        )}
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: -9,
            left: 28,
            right: 28,
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          {Array.from({ length: 12 }, (_, i) => (
            <View
              key={i}
              style={{
                height: 22,
                width: 6,
                borderWidth: 1,
                borderColor: "#969696",
                backgroundColor: "#dedede",
                borderRadius: 4,
                borderBottomWidth: 4,
              }}
            />
          ))}
        </View>
      </View>
      {renewals(tasks, current)
        .filter((x) => x.day === focus)
        .map((x) => (
          <Label key={x.id}>
            {x.name} · {money(x.cents)}
          </Label>
        ))}
      <View style={s.row}>
        <Label style={{ ...s.heading, flex: 1 }}>
          {offset < 0 ? "Renewals" : "Upcoming"}
        </Label>
        <Action
          name={byPrice ? "By price" : "By date"}
          onPress={() => setPrice(!byPrice)}
        >
          <View style={s.row}>
            <Label style={s.small}>{byPrice ? "By price" : "By date"}</Label>
            <ArrowUpDown size={14} color={p.ink} />
          </View>
        </Action>
      </View>
      {upcoming.map((x) => (
        <View key={x.id} style={s.row}>
          <Icon name={x.name} />
          <View style={s.fill}>
            <Label style={{ fontWeight: "600" }}>{x.name}</Label>
            <Label muted style={s.small}>
              {new Date(
                current.getFullYear(),
                current.getMonth(),
                x.day,
              ).toLocaleString("en", {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}
            </Label>
          </View>
          <Label style={{ fontWeight: "600" }}>{money(x.cents)}</Label>
        </View>
      ))}
      {!upcoming.length && (
        <Label muted>No upcoming renewals this month.</Label>
      )}
      <Action name="Add subscription" onPress={add} />
    </View>
  );
}
