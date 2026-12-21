import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Wordmark } from "@/components/brand/Wordmark";
import { Text } from "@/components/ui/Text";

// Tela de abertura. A entrada com a conta do render.os e as telas de cada marca vêm a seguir.
export default function Abertura() {
  const insets = useSafeAreaInsets();
  return (
    <View
      className="flex-1 bg-background px-margin"
      style={{ paddingTop: insets.top, paddingBottom: insets.bottom + 32 }}
    >
      <View className="flex-1 justify-center">
        <Wordmark size={48} />
        <Text className="mt-item text-[17px] leading-[22px] text-muted-foreground">Grupo Render Hub</Text>
      </View>
      <Text className="text-[15px] leading-[20px] text-muted-foreground">
        A entrada com a sua conta do render.os está sendo ligada. Cada pessoa verá só as marcas liberadas para ela.
      </Text>
    </View>
  );
}
