import React from "react";
import {
  Pressable,
  Text,
  useColorScheme,
  View,
  StyleSheet,
  TextInput,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import Svg, { Path } from "react-native-svg";
// Keep newly mounted rows, the status bar and the root surface on one
// appearance snapshot during navigation and system theme changes.
function palette(dark: boolean) {
  return dark
    ? {
        dark,
        ink: "#f6f4ef",
        sub: "#bcb7b2",
        forest: "#f5f2e9",
        wash: "#25332f",
        paper: "#191919",
        card: "#252525",
        soft: "#343332",
        line: "#45413e",
        accent: "#fe9359",
        err: "#ff947e",
      }
    : {
        dark,
        ink: "#201c18",
        sub: "#69635c",
        forest: "#153535",
        wash: "#eff4ed",
        paper: "#fffdfa",
        card: "#ffffff",
        soft: "#f4f1eb",
        line: "#e6e2da",
        accent: "#bd460d",
        err: "#ae301b",
      };
}
const lightPalette = palette(false);
const darkPalette = palette(true);
const PaletteContext = React.createContext(lightPalette);

export function PaletteProvider({ children }: React.PropsWithChildren) {
  const dark = useColorScheme() === "dark";
  return (
    <PaletteContext.Provider value={dark ? darkPalette : lightPalette}>
      {children}
    </PaletteContext.Provider>
  );
}
export function usePalette() {
  return React.useContext(PaletteContext);
}

export function Label({
  children,
  muted,
  style,
}: {
  children: React.ReactNode;
  muted?: boolean;
  style?: TextStyle;
}) {
  const p = usePalette();
  return (
    <Text
      selectable
      style={[
        { fontSize: 16, lineHeight: 23, color: muted ? p.sub : p.ink },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
}) {
  const p = usePalette();
  return (
    <View
      style={[
        {
          backgroundColor: p.card,
          borderColor: p.line,
          borderRadius: 20,
          borderWidth: 1,
          padding: 16,
          gap: 10,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function Action({
  name,
  onPress,
  primary,
  disabled,
  children,
}: {
  name: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 23,
        paddingHorizontal: children ? 11 : 16,
        minHeight: 44,
        minWidth: 44,
        backgroundColor: primary ? p.ink : p.soft,
        opacity: disabled ? 0.36 : pressed ? 0.55 : 1,
      })}
    >
      {children ?? (
        <Text style={{ color: primary ? p.paper : p.ink, fontWeight: "600" }}>
          {name}
        </Text>
      )}
    </Pressable>
  );
}
export function Field(
  props: TextInputProps & {
    ref?: React.Ref<React.ComponentRef<typeof TextInput>>;
  },
) {
  const p = usePalette();
  return (
    <TextInput
      placeholderTextColor={p.sub}
      accessibilityLabel={props.placeholder}
      {...props}
      style={[
        {
          fontSize: 16,
          minHeight: 48,
          maxHeight: 132,
          backgroundColor: p.soft,
          color: p.ink,
          paddingHorizontal: 15,
          paddingVertical: 11,
          borderRadius: 14,
        },
        props.style,
      ]}
    />
  );
}
export const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  stack: { gap: 14 },
  title: {
    fontWeight: "600",
    fontSize: 27,
    lineHeight: 35,
    letterSpacing: -0.9,
  },
  small: { fontSize: 13, lineHeight: 19 },
  fill: { flex: 1 },
  heading: { fontSize: 18, fontWeight: "600" },
});
export function Bird() {
  return (
    <Svg width={84} height={67} viewBox="0 0 120 96">
      <BirdFolds />
    </Svg>
  );
}

export function BirdFolds() {
  return (
    <>
      <Path fill="#ffa537" d="M4 31 62 46 81 78 43 61Z" />
      <Path fill="#e75115" d="m4 31 39 30 38 17-53-14Z" />
      <Path fill="#ff7026" d="m28 9 48 35 5 34-28-23Z" />
      <Path fill="#bd3508" d="m53 55 28 23-5-34Z" />
      <Path fill="#ff8735" d="m81 78-9-21 18-28 8 23Z" />
      <Path fill="#f45e13" d="m90 29 14 9 12 14-18 0Z" />
      <Path fill="#b83d0c" d="m104 38 12 14-13-4Z" />
    </>
  );
}
