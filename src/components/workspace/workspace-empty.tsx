import type { ReactNode } from "react";
import { EmptySketch } from "./paper-art";

export function WorkspaceEmpty({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <EmptySketch />
      <h3>{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  );
}
