import React from "react";

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  deck?: string;
  hairline?: boolean;
}

/**
 * Editorial broadsheet section header:
 * 2px dark top rule (or 1px hairline for subsections), monospace eyebrow,
 * Instrument Serif title, and concise analytical deck.
 */
export const SectionHeader: React.FC<SectionHeaderProps> = ({
  eyebrow,
  title,
  deck,
  hairline = false,
}) => {
  return (
    <header className={`section-header ${hairline ? "hairline" : ""}`}>
      <div className="section-eyebrow">{eyebrow}</div>
      <h2 className="section-title">{title}</h2>
      {deck ? <p className="section-deck">{deck}</p> : null}
    </header>
  );
};
