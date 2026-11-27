import type { ReactNode } from "react";

export function Tag({ tone = "gray", children }: { tone?: string; children: ReactNode }) {
  return <span className={`tag ${tone}`}>{children}</span>;
}
