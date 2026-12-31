/**
 * Pure SVG QR Code view powered by `react-native-svg` + `@/lib/qr-code`.
 * Always renders dark modules on a crisp white quiet-zone plate regardless of
 * light/dark theme so external scanners (WeChat, WeCom) read it reliably.
 */
import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { generateQrMatrix, qrMatrixToSvgPath } from "@/lib/qr-code";

const QUIET_ZONE = 4;

export function QrCodeView({
  value,
  size = 196,
}: {
  value: string;
  size?: number;
}) {
  const rendered = useMemo(() => {
    const matrix = generateQrMatrix(value);
    if (!matrix) return null;
    const viewSize = matrix.size + QUIET_ZONE * 2;
    const d = qrMatrixToSvgPath(matrix, QUIET_ZONE);
    return { viewSize, d };
  }, [value]);

  if (!rendered) return null;

  return (
    <View
      className="items-center justify-center rounded-xl border border-border bg-white p-3"
      accessibilityRole="image"
    >
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${rendered.viewSize} ${rendered.viewSize}`}
      >
        <Rect
          x={0}
          y={0}
          width={rendered.viewSize}
          height={rendered.viewSize}
          fill="#ffffff"
        />
        <Path d={rendered.d} fill="#000000" />
      </Svg>
    </View>
  );
}
