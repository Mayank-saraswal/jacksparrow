import React, { useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";
import ArrowUpLeft from "lucide-react-native/icons/arrow-up-left";
import ArrowUpRight from "lucide-react-native/icons/arrow-up-right";
import Bell from "lucide-react-native/icons/bell";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import ListChecks from "lucide-react-native/icons/list-checks";
import Mail from "lucide-react-native/icons/mail";
import Sunrise from "lucide-react-native/icons/sunrise";
import { BirdFolds, s, usePalette } from "./theme";

const personal = [
  [
    Sunrise,
    "Plan my day",
    "Calendar & Gmail",
    "Show me today's brief with Calendar and Gmail",
  ],
  [
    CalendarClock,
    "Prep a meeting",
    "Next meeting today",
    "Prepare me for my next meeting today",
  ],
  [Mail, "Catch me up", "Inbox priorities", "Show me today's brief with Gmail"],
] as const;
const team = [
  [Sunrise, "Plan my day", "Reviews & reminders", "Show me today's brief"],
  [ListChecks, "Catch me up", "Open tasks", "What needs my attention?"],
] as const;
const reminder = [
  Bell,
  "Remind me",
  "Tomorrow morning",
  "Remind me tomorrow morning to ",
] as const;

// Draw the valley in a few layers. The mark shares its folds with sign-in.
function Stamp() {
  return (
    <View
      accessible={false}
      pointerEvents="none"
      style={{ transform: [{ rotate: "8deg" }], marginRight: 5 }}
    >
      <Svg width={86} height={75} viewBox="0 0 100 88">
        <Rect
          x={3}
          y={3}
          width={94}
          height={82}
          rx={2}
          fill="#fffdf3"
          stroke="#ddd9cb"
          strokeWidth={1.6}
          strokeDasharray="4 2"
        />
        <Rect x={10} y={10} width={80} height={68} fill="#bfe3f0" />
        <Path
          fill="#fffbef"
          d="M10 28Q14 21 18 27Q23 24 27 29L40 31H10ZM90 37Q85 29 80 36Q77 34 73 38L66 39H90Z"
        />
        <Path
          fill="#7ea6b2"
          d="M10 45L24 33L32 42L37 39L55 53L71 45L74 47L90 36V70H10Z"
        />
        <Path
          fill="#fff6e4"
          d="M10 45L24 33L32 42L25 38L28 44L22 39L15 45L17 41ZM37 39L46 46L38 43L37 45L33 42ZM90 36V41L86 40L82 45L82 42Z"
        />
        <Path fill="#417077" d="M10 41L31 45L57 61L74 51L90 45V66H10Z" />
        <Path
          fill="#205851"
          d="M10 45L15 48L17 40L19 50L22 46L23 53L31 54L33 51L35 55L58 63L76 56L78 49L81 54L84 47L85 54L90 51V78H10Z"
        />
        <Path fill="#a2b866" d="M10 58Q43 67 60 63L90 57V78H10Z" />
        <Path
          fill="#f9f2cc"
          d="M63 62Q43 64 60 67Q83 71 36 78H54Q84 69 61 66Q49 64 63 62Z"
        />
        <Path fill="#508154" d="M10 61L46 72L29 78H10ZM90 63V78H55Z" />
        <Path
          fill="#ff732e"
          d="M14 68q-1-6 4-3q5-3 2 3l-3 2ZM26 72q0-5 3-3q5-1 2 3l-2 1ZM77 72q0-5 3-3q5-2 3 2l-3 2Z"
        />
        <G transform="translate(27 17) rotate(-16 23 16) scale(.4)">
          <BirdFolds />
        </G>
      </Svg>
    </View>
  );
}

export function ChatWelcome({
  name,
  workspace,
  update,
  reviewCount,
  onActivity,
  onPick,
  text,
  hasFile,
  active,
}: {
  name: string;
  workspace: boolean;
  update?: string;
  reviewCount: number;
  onActivity: () => void;
  onPick: (prompt: string) => void;
  text: string;
  hasFile: boolean;
  active: boolean;
}) {
  const p = usePalette();
  const { width, height, fontScale } = useWindowDimensions();
  const short = height < 740;
  const compact = width / fontScale < 355;
  const [picked, setPicked] = useState("");
  const [date, setDate] = useState(new Date());
  const locked = hasFile || (!!text.trim() && text !== picked);
  const choices = [...(workspace ? team : personal), reminder];
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      const now = new Date();
      setDate(now);
      const next = new Date(now);
      next.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, +next - +now + 50);
    }
    refresh();
    return () => clearTimeout(timer);
  }, [active]);
  return (
    <View
      style={{
        flexGrow: 1,
        justifyContent: "center",
        paddingVertical: short ? 0 : 12,
        gap: short ? 12 : 22,
      }}
    >
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <View style={{ flex: 1, gap: 7 }}>
          <View style={s.row}>
            <Sunrise size={19} color={p.accent} />
            <Text style={{ color: p.sub, fontSize: 13, flexShrink: 1 }}>
              {date.toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </Text>
          </View>
          <Text
            accessibilityRole="header"
            style={{
              fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
              color: p.forest,
              fontSize: compact ? 30 : 36,
              lineHeight: compact ? 37 : 43,
              letterSpacing: -1.3,
            }}
          >
            Hello, {name}.
          </Text>
        </View>
        <Stamp />
      </View>
      {(!!update || reviewCount > 0) && (
        <Pressable
          accessibilityRole="button"
          onPress={onActivity}
          style={({ pressed }) => [
            s.row,
            {
              backgroundColor: p.wash,
              padding: short ? 11 : 14,
              borderRadius: 13,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <View
            style={{
              width: 7,
              height: 7,
              backgroundColor: p.accent,
              borderRadius: 4,
            }}
          />
          <View style={{ flex: 1, gap: 4 }}>
            {!!update && (
              <Text
                numberOfLines={3}
                style={{ color: p.forest, fontSize: 14, lineHeight: 20 }}
              >
                {update}
              </Text>
            )}
            {!!reviewCount && (
              <Text
                style={{ color: p.forest, fontSize: 13, fontWeight: "600" }}
              >
                Review drafts · {reviewCount}
              </Text>
            )}
          </View>
          <ArrowUpRight size={18} color={p.forest} />
        </Pressable>
      )}
      <View>
        <Text
          style={{
            color: p.sub,
            fontSize: 13,
            fontWeight: "500",
            marginBottom: 6,
          }}
        >
          {locked ? "Clear your draft to use a shortcut" : "Quick starts"}
        </Text>
        {choices.map(([Icon, title, detail, prompt], i) => (
          <Pressable
            key={title}
            accessibilityRole="button"
            accessibilityLabel={title}
            accessibilityHint={detail + ". Fill the composer for review."}
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            onPress={() => {
              setPicked(prompt);
              onPick(prompt);
            }}
            style={({ pressed }) => [
              s.row,
              {
                minHeight: short ? 46 : 53,
                paddingVertical: 10,
                borderBottomWidth: i === choices.length - 1 ? 0 : 1,
                borderColor: p.line,
                opacity: pressed ? 0.58 : 1,
              },
            ]}
          >
            <Icon
              color={locked ? p.sub : p.accent}
              size={19}
              strokeWidth={1.65}
            />
            <Text
              style={{
                flex: 1,
                fontSize: 15,
                fontWeight: "500",
                color: locked ? p.sub : p.forest,
              }}
            >
              {title}
            </Text>
            {!compact && (
              <Text style={{ color: p.sub, fontSize: 12 }}>{detail}</Text>
            )}
            {!locked && <ArrowUpLeft size={17} color={p.sub} />}
          </Pressable>
        ))}
      </View>
    </View>
  );
}
