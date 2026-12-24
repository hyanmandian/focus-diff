import { cn } from "@/utils/cn/cn";
import { labelColor } from "@/utils/label-color/label-color";

export function LabelChip({
  label,
  className,
}: {
  label: { name: string; color: string };
  className?: string | undefined;
}) {
  const style = labelColor(label.color);
  return (
    <span
      style={style}
      className={cn(
        "inline-flex h-5 max-w-full min-w-0 items-center rounded-full px-2 text-subheadline font-medium",
        style
          ? "bg-(--chip) text-(--chip-ink) inset-ring inset-ring-(--chip-edge) dark:bg-(--chip-dark) dark:text-(--chip-dark-ink) dark:inset-ring-(--chip-dark-edge)"
          : "bg-fill",
        className,
      )}
    >
      <span className="truncate">{label.name}</span>
    </span>
  );
}
