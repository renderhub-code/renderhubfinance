// lovable-skill: expo-backend-api@11. A newer skill release replaces this file; extend behavior in app code.
import { useEffect, useState, type ReactNode } from "react";
import { AppState, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  checkApiVersion,
  isUpdateAvailable,
  isUpdateRequired,
  onUpdateAvailableChange,
  onUpdateRequiredChange,
} from "../lib/lovable-api";
import { useThemeColors } from "../lib/theme";

export function LovableApiGate({ children }: { children: ReactNode }) {
  const [updateRequired, setUpdateRequired] = useState(isUpdateRequired);
  const [updateAvailable, setUpdateAvailable] = useState(isUpdateAvailable);
  // Dismissed for this app session only; the notice returns at the next launch.
  const [dismissed, setDismissed] = useState(false);
  const c = useThemeColors();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const unsubscribeRequired = onUpdateRequiredChange(setUpdateRequired);
    const unsubscribeAvailable = onUpdateAvailableChange(setUpdateAvailable);
    setUpdateRequired(isUpdateRequired());
    setUpdateAvailable(isUpdateAvailable());
    void checkApiVersion();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkApiVersion();
    });
    return () => {
      unsubscribeRequired();
      unsubscribeAvailable();
      subscription.remove();
    };
  }, []);

  if (!updateRequired) {
    return (
      <View style={styles.app}>
        {updateAvailable && !dismissed ? (
          <View
            accessibilityLiveRegion="polite"
            style={[styles.notice, { backgroundColor: c.secondary, paddingTop: insets.top + 12 }]}
          >
            <Text style={[styles.noticeText, { color: c.foreground }]}>
              Há uma versão mais nova do aplicativo na loja.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fechar aviso de atualização"
              hitSlop={8}
              onPress={() => setDismissed(true)}
              style={styles.noticeButton}
            >
              <Text style={[styles.noticeButtonText, { color: c.primary }]}>Fechar</Text>
            </Pressable>
          </View>
        ) : null}
        {children}
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: c.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: c.foreground }]}>
        Atualize o aplicativo
      </Text>
      <Text style={[styles.body, { color: c.mutedForeground }]}>
        Esta versão não é mais aceita. Instale a versão mais recente pela loja para continuar.
      </Text>
    </View>
  );
}

// Plain StyleSheet: the installed file must render the same in an app without NativeWind.
const styles = StyleSheet.create({
  app: { flex: 1 },
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  title: { textAlign: "center", fontSize: 24, fontWeight: "600" },
  body: { marginTop: 12, textAlign: "center", fontSize: 16 },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  noticeText: { flex: 1, fontSize: 14 },
  noticeButton: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  noticeButtonText: { fontSize: 14, fontWeight: "600" },
});
