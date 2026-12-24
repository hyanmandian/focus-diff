import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { CrashBoundary } from "@/components/crash/crash";
import { TooltipProvider } from "@/components/tooltip/tooltip";
import { reportRender } from "@/utils/error-log/error-log";

const report = (error: unknown, { componentStack }: { componentStack?: string | null | undefined }) => {
  reportRender(error, componentStack ?? "");
};

export function mount() {
  const root = createRoot(document.querySelector("#root")!, {
    onCaughtError: report,
    onUncaughtError: report,
    onRecoverableError: report,
  });
  return (page: ReactNode, key?: string) => {
    root.render(
      <StrictMode>
        <CrashBoundary key={key}>
          <TooltipProvider>{page}</TooltipProvider>
        </CrashBoundary>
      </StrictMode>,
    );
  };
}
