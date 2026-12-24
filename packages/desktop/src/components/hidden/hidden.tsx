import { ChevronRight, EyeOff } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/utils/cn/cn";
import type { Hidden as Reason } from "@/utils/comments/comments";
import { firstName } from "@/utils/copy/copy";
import type { Actor } from "@/utils/engine/engine";
import { useT } from "@/utils/i18n/i18n";

export function Hidden({
  reason,
  author,
  children,
}: {
  reason: Reason | null | undefined;
  author: Actor;
  children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!reason) return children;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
        className="flex w-full cursor-default items-center gap-2 rounded-sm text-left text-callout text-muted-foreground focus-ring transition-colors duration-(--duration-fast) outline-none hover:text-foreground"
      >
        <EyeOff className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">
          {t("review.hiddenComment", { name: firstName(author, t), reason: t(`review.hidden.${reason}`) })}
        </span>
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 transition-transform duration-(--duration-fast) motion-reduce:transition-none",
            open && "rotate-90",
          )}
          aria-hidden
        />
      </button>
      {open ? children : null}
    </div>
  );
}
