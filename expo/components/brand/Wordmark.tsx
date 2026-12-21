import { Text, View } from "react-native";

import { RenderMark } from "./RenderMark";

/** Marca do produto: o R em gradiente + "ender.os", lido como "render.os". */
export function Wordmark({ size = 40 }: { size?: number }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="render.os" className="flex-row items-baseline">
      <RenderMark height={size * 0.72} />
      <Text
        className="font-semibold text-foreground"
        style={{ fontSize: size, lineHeight: size * 1.2, letterSpacing: -size * 0.03, marginLeft: size * 0.03 }}
      >
        ender<Text className="text-primary">.os</Text>
      </Text>
    </View>
  );
}
