import { Component, type ReactNode } from "react";

import { Button } from "@/components/button/button";
import { bridge } from "@/utils/bridge/bridge";
import { useT } from "@/utils/i18n/i18n";

function Crashed() {
  const t = useT();
  return (
    <main
      role="alert"
      data-tauri-drag-region
      className="flex h-screen flex-col items-center justify-center gap-4 p-8 text-center"
    >
      <div className="flex max-w-[42ch] flex-col gap-1">
        <h1 className="text-headline font-bold">{t("shared.crashTitle")}</h1>
        <p className="text-body text-muted-foreground">{t("shared.crashMessage")}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => void bridge.showLogs()}>
          {t("shared.crashLogs")}
        </Button>
        <Button
          onClick={() => {
            location.reload();
          }}
        >
          {t("shared.crashReload")}
        </Button>
      </div>
    </main>
  );
}

export class CrashBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override render() {
    return this.state.crashed ? <Crashed /> : this.props.children;
  }
}
