import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { freeColors as c } from "./freePalette";

export type FreeIcon = keyof typeof Ionicons.glyphMap;

export function FreeListRow({
  title,
  subtitle,
  icon,
  onPress,
}: {
  title: string;
  subtitle?: string;
  icon: FreeIcon;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      onPress={onPress}
      style={styles.row}
    >
      <View style={styles.icon}>
        <Ionicons name={icon} size={20} color={c.accent} accessible={false} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <Ionicons
        name="chevron-forward"
        size={17}
        color={c.secondary}
        accessible={false}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    backgroundColor: c.surface,
    borderColor: c.border,
    borderWidth: 1,
    borderRadius: 12,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: c.accentSoft,
    justifyContent: "center",
    alignItems: "center",
  },
  copy: { flex: 1, gap: 2 },
  title: { color: c.text, fontWeight: "700" },
  subtitle: { color: c.secondary, fontSize: 13 },
});
