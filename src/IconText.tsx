import React from "react";
import type { LucideIcon } from "lucide-react";

interface IconTextProps {
  icon: LucideIcon;
  size?: number;
  spin?: boolean;
  children?: React.ReactNode;
}

export default function IconText({ icon: Icon, size = 16, spin = false, children }: IconTextProps) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <Icon size={size} className={spin ? "animate-spin" : undefined} />
      {children}
    </span>
  );
}