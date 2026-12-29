/**
 * Shared two-step verification code input and method toggle.
 *
 * Used by both the sign-in 2FA screen (`app/(auth)/two-factor.tsx`) and the
 * account security settings flows (`app/(app)/[workspace]/more/settings/security.tsx`).
 */
import type { RefObject } from "react";
import { Pressable, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { TwoFactorCodeMethod } from "@multica/core/types";
import { Text } from "@/components/ui/text";
import { OtpInput, type OtpInputRef } from "@/components/ui/otp-input";
import { TextField } from "@/components/ui/text-field";
import { useThemePalette } from "@/lib/appearance-a11y-runtime";
import { useTranslation } from "@/lib/i18n/react";
import {
  normalizeRecoveryCode,
  normalizeTotpCode,
  TOTP_CODE_LENGTH,
} from "@/lib/totp-format";

/** Code-based methods supported natively on mobile, in display preference order. */
const SUPPORTED_CODE_METHODS: readonly TwoFactorCodeMethod[] = [
  "totp",
  "recovery_code",
];

/** Filter a server-provided method list to code methods mobile can collect. */
export function availableCodeMethods(
  methods: readonly string[],
): TwoFactorCodeMethod[] {
  return SUPPORTED_CODE_METHODS.filter((m) => methods.includes(m));
}

/** Whether `code` is complete enough to submit for `method`. */
export function isTwoFactorCodeReady(
  method: TwoFactorCodeMethod,
  code: string,
): boolean {
  if (method === "totp") {
    return normalizeTotpCode(code).length === TOTP_CODE_LENGTH;
  }
  return normalizeRecoveryCode(code).length > 0;
}

/** Normalize the code payload right before sending to the API. */
export function prepareTwoFactorCode(
  method: TwoFactorCodeMethod,
  code: string,
): string {
  return method === "totp"
    ? normalizeTotpCode(code)
    : normalizeRecoveryCode(code);
}

export interface TwoFactorCodeInputProps {
  method: TwoFactorCodeMethod;
  code: string;
  onChangeCode: (next: string) => void;
  onCompleteTotp?: (digits: string) => void;
  onSubmitRecovery?: () => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  otpRef?: RefObject<OtpInputRef | null>;
}

export function TwoFactorCodeInput({
  method,
  code,
  onChangeCode,
  onCompleteTotp,
  onSubmitRecovery,
  disabled = false,
  invalid = false,
  autoFocus = false,
  otpRef,
}: TwoFactorCodeInputProps) {
  const { t } = useTranslation();

  if (method === "totp") {
    return (
      <View className="items-center">
        <OtpInput
          ref={otpRef}
          numberOfDigits={TOTP_CODE_LENGTH}
          value={code}
          autoFocus={autoFocus}
          editable={!disabled}
          onChange={(raw) => {
            const cleaned = normalizeTotpCode(raw);
            onChangeCode(cleaned);
          }}
          onComplete={(raw) => {
            const cleaned = normalizeTotpCode(raw);
            if (cleaned.length === TOTP_CODE_LENGTH) {
              onCompleteTotp?.(cleaned);
            }
          }}
        />
      </View>
    );
  }

  return (
    <TextField
      value={code}
      onChangeText={onChangeCode}
      placeholder="XXXX-XXXX-XXXX-XXXX"
      autoFocus={autoFocus}
      autoCapitalize="characters"
      autoCorrect={false}
      autoComplete="off"
      spellCheck={false}
      editable={!disabled}
      invalid={invalid}
      returnKeyType="done"
      onSubmitEditing={onSubmitRecovery}
      accessibilityLabel={t("twoFactor.code.recoveryLabel")}
      className="w-full text-center font-mono"
    />
  );
}

export function TwoFactorMethodToggle({
  methods,
  method,
  onChangeMethod,
  disabled = false,
}: {
  methods: readonly TwoFactorCodeMethod[];
  method: TwoFactorCodeMethod;
  onChangeMethod: (next: TwoFactorCodeMethod) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const palette = useThemePalette();
  const others = methods.filter((m) => m !== method);
  if (others.length === 0) return null;

  return (
    <View className="w-full gap-1">
      {others.map((other) => (
        <Pressable
          key={other}
          onPress={() => onChangeMethod(other)}
          disabled={disabled}
          accessibilityRole="button"
          className="min-h-11 flex-row items-center gap-3 rounded-lg px-3 py-2.5 active:bg-secondary"
        >
          <Ionicons
            name={
              other === "recovery_code"
                ? "document-text-outline"
                : "phone-portrait-outline"
            }
            size={18}
            color={palette.mutedForeground}
          />
          <Text className="flex-1 text-body text-foreground">
            {other === "recovery_code"
              ? t("twoFactor.method.useRecoveryCode")
              : t("twoFactor.method.useAuthenticator")}
          </Text>
          <Ionicons
            name="chevron-forward"
            size={16}
            color={palette.mutedForeground}
          />
        </Pressable>
      ))}
    </View>
  );
}
