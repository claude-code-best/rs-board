import { Text, View, token, windowSize, type JSX, type ViewStyle } from "nsh";
import { Button as Press, Input } from "nsh/base";

export const row: ViewStyle = { flexDirection: "row", alignItems: "center" };
export const content: ViewStyle = {
  width: "100%", maxWidth: 784, paddingHorizontal: 20, alignSelf: "center",
};
export const hover = "cursor-pointer hover:bg-accent-hover active:bg-accent-active focus-visible:bg-accent-focus";

export function Button(p: {
  label: string; onPress: () => void; variant?: "primary" | "danger" | "outline" | "ghost" | "soft";
  disabled?: boolean; selected?: boolean; small?: boolean; style?: ViewStyle; accessibilityLabel?: string;
}) {
  const solid = () => p.variant === "primary" || p.variant === "danger";
  return (
    <Press accessibilityLabel={p.accessibilityLabel ?? p.label} selected={p.selected} disabled={p.disabled}
      onPress={p.onPress} class={p.disabled ? "" : solid()
        ? "cursor-pointer hover:opacity-90 active:opacity-80 focus-visible:opacity-80" : hover}
      style={{ ...row, justifyContent: "center", maxWidth: "100%", borderRadius: 10,
        height: windowSize().width < 560 || solid() ? 44 : p.small ? 32 : 38,
        paddingHorizontal: p.small ? 9 : 14, opacity: p.disabled ? 0.48 : 1,
        ...(p.variant === "outline" ? { borderWidth: 1, borderColor: token("input") } : {}),
        ...(solid() ? { backgroundColor: token(p.variant === "danger" ? "destructive" : "primary") }
          : p.selected || p.variant === "soft" ? { backgroundColor: token("accent") } : {}),
        ...p.style }}>
      <Text style={{ numberOfLines: 1, flexShrink: 1, fontWeight: p.selected || solid() ? 600 : 500,
        color: token(solid() ? "primary-foreground" : "foreground"), fontSize: p.small ? 13 : 15 }}>{p.label}</Text>
    </Press>
  );
}

export function Field(p: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string;
  multiline?: boolean; height?: number; onSubmit?: () => void; autoFocus?: boolean; hideLabel?: boolean;
}) {
  return (
    <View style={{ gap: 6, minWidth: 0 }}>
      <If when={!p.hideLabel}><Label text={p.label} size={13} bold /></If>
      <Input accessibilityLabel={p.label} value={p.value} placeholder={p.placeholder}
        multiline={p.multiline} autoFocus={p.autoFocus} onChange={e => p.onChange(e.value)}
        submitBehavior={p.multiline ? "newline" : "submit"} onSubmit={p.onSubmit}
        class="focus:border-foreground"
        style={{ fontSize: 15, lineHeight: 22, paddingHorizontal: 12, paddingVertical: 9,
          backgroundColor: token("background"), color: token("foreground"), placeholderColor: token("muted-foreground"),
          height: p.height ?? (p.multiline ? 116 : 44), borderRadius: 10, borderWidth: 1,
          borderColor: token("input"), textAlignVertical: p.multiline ? "top" : "center" }} />
    </View>
  );
}

export function Label(p: { text: string; muted?: boolean; bold?: boolean; size?: number }) {
  return <Text style={{ userSelect: "text", color: token(p.muted ? "muted-foreground" : "foreground"),
    fontSize: p.size ?? 15, lineHeight: (p.size ?? 15) + 8, fontWeight: p.bold ? 600 : 400, flexShrink: 1 }}>{p.text}</Text>;
}
export function Heading(p: { title: string }) {
  return <Text style={{ flexShrink: 1, color: token("foreground"), fontSize: 26, fontWeight: 700 }}>{p.title}</Text>;
}
export function Section(p: { title: string }) {
  return <Text style={{ color: token("secondary-foreground"), fontSize: 14, fontWeight: 600 }}>{p.title}</Text>;
}
export function Card(p: { children: JSX.Element }) {
  return <View style={{ gap: 10, padding: 16, borderRadius: 14, borderColor: token("border"), borderWidth: 1 }}>{p.children}</View>;
}
export function Row(p: { children: JSX.Element }) {
  return <View style={{ ...row, flexWrap: "wrap", gap: 8 }}>{p.children}</View>;
}
