import { useState } from "react";
import { Image, View } from "react-native";
import { Text } from "@/components/ui/text";

/**
 * Connected app toolkit logo with deterministic initial fallback.
 * Uses explicit numeric sizing so Android release builds never collapse
 * arbitrary NativeWind dimension utilities.
 */
export function AppLogo({
  slug,
  name,
  logo,
  size = 32,
  dimmed = false,
}: {
  slug: string;
  name?: string;
  logo?: string;
  size?: number;
  dimmed?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const label = (name || slug || "?").trim();
  const initial = label.charAt(0).toUpperCase() || "?";
  const radius = Math.max(6, Math.round(size * 0.24));
  const showImage = Boolean(logo && !failed);

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        opacity: dimmed ? 0.55 : 1,
      }}
      className="shrink-0 items-center justify-center overflow-hidden border border-border/60 bg-muted"
    >
      {showImage ? (
        <Image
          source={{ uri: logo }}
          style={{ width: size - 4, height: size - 4, borderRadius: Math.max(4, radius - 2) }}
          resizeMode="contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <Text
          style={{ fontSize: Math.max(10, Math.round(size * 0.44)) }}
          className="font-semibold text-muted-foreground"
        >
          {initial}
        </Text>
      )}
    </View>
  );
}
