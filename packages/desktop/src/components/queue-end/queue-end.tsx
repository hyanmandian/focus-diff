import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/button/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/dialog/dialog";
import { confetti } from "@/utils/confetti/confetti";
import { useT } from "@/utils/i18n/i18n";
import { platform } from "@/utils/platform/platform";

export type Ending = "cleared" | "end";

export function QueueEnd({ ending, queue, onStay }: { ending: Ending | null; queue: string; onStay: () => void }) {
  const t = useT();
  const [shown, setShown] = useState(ending);
  if (ending && ending !== shown) setShown(ending);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ending === "cleared") confetti({ x: innerWidth / 2, y: 180 });
  }, [ending]);
  return (
    <Dialog open={ending !== null} onOpenChange={onStay}>
      <DialogContent initialFocus={close} className="gap-3">
        <DialogTitle>{t(shown === "end" ? "review.endTitle" : "review.clearedTitle")}</DialogTitle>
        <DialogDescription>
          {t(shown === "end" ? "review.endMessage" : "review.clearedMessage", { queue })}
        </DialogDescription>
        <DialogFooter>
          <Button variant="secondary" onClick={onStay}>
            {t("review.endStay")}
          </Button>
          <Button ref={close} onClick={() => void platform().closeWindow()}>
            {t(shown === "end" ? "review.endClose" : "review.clearedClose")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
