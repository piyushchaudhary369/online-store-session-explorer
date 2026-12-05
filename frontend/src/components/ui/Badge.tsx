import React from "react";

export type BadgeTone = "cobalt" | "terracotta" | "teal" | "neutral";

interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}

/**
 * Semantic pill badge for model decisions, error types, and availability stages.
 * Pair color with explicit text labels so meaning never relies on color alone.
 */
export const Badge: React.FC<BadgeProps> = ({
  tone = "neutral",
  children,
  className = "",
}) => {
  return <span className={`badge badge-${tone} ${className}`}>{children}</span>;
};
