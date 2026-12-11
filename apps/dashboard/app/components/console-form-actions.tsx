import { Button } from "./ui";

interface ConsoleFormActionsProps {
  primaryLabel: string;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  primaryLoading?: boolean;
  primaryHint?: string;
  cancelLabel?: string;
  onCancel?: () => void;
}

export function ConsoleFormActions({
  primaryLabel,
  onPrimary,
  primaryDisabled,
  primaryLoading,
  primaryHint,
  cancelLabel = "Cancel",
  onCancel,
}: ConsoleFormActionsProps) {
  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          className="[@media(pointer:coarse)]:min-h-11"
          variant="neutral"
          onClick={onPrimary}
          disabled={primaryDisabled || primaryLoading}
          aria-describedby={primaryDisabled && primaryHint ? "console-form-primary-hint" : undefined}
        >
          {primaryLoading ? `${primaryLabel}…` : primaryLabel}
        </Button>
        {onCancel ? (
          <Button variant="ghost" className="[@media(pointer:coarse)]:min-h-11" onClick={onCancel}>
            {cancelLabel}
          </Button>
        ) : null}
      </div>
      {primaryDisabled && primaryHint ? (
        <p id="console-form-primary-hint" className="mt-2 text-xs text-muted-foreground">
          {primaryHint}
        </p>
      ) : null}
    </div>
  );
}
