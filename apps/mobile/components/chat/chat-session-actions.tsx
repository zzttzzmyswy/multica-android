/**
 * Right-side actions for the Chat tab header. Two buttons:
 *   - ⋯ (session menu): only when an active session exists.
 *   - + (new chat): always shown.
 *
 * Both are RNR `<Button variant="ghost" size="icon">` via IconButton, so
 * touch feedback / sizing / dark-mode tinting are all consistent with the
 * rest of the header toolbar.
 */
import { IconButton } from "@/components/ui/icon-button";
import { useTranslation } from "@/lib/i18n/react";

interface Props {
  showMore: boolean;
  onMorePress: () => void;
  onNewPress: () => void;
  showFind?: boolean;
  onFindPress?: () => void;
}

export function ChatSessionActions({
  showMore,
  onMorePress,
  onNewPress,
  showFind = false,
  onFindPress,
}: Props) {
  const { t } = useTranslation();
  return (
    <>
      {showFind && onFindPress ? (
        <IconButton
          name="search-outline"
          onPress={onFindPress}
          accessibilityLabel={t("chat.find.open")}
        />
      ) : null}
      {showMore ? (
        <IconButton
          name="ellipsis-horizontal"
          onPress={onMorePress}
          accessibilityLabel={t("a11y.sessionActions")}
        />
      ) : null}
      <IconButton
        name="add"
        iconSize={24}
        onPress={onNewPress}
        accessibilityLabel={t("a11y.newChat")}
      />
    </>
  );
}
