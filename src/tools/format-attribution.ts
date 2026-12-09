export interface ResultTextOptions {
  /**
   * Whether the result ends with a pointer to the prefilled calculator. The leading
   * `Source:` line is attribution and is always kept.
   */
  closingAttribution: boolean;
}

/**
 * How a calculation tool presents itself. `listing` is the Anthropic connector directory
 * profile: its description and result text cover the calculation and its source only.
 */
export interface CalculationToolOptions {
  listing: boolean;
}

interface AttributionLink {
  label: string;
  url: string;
}

export function formatSourceLine(attribution: AttributionLink): string {
  return `Source: [${attribution.label}](${attribution.url})`;
}

export function formatClosingAttributionLine(
  attribution: AttributionLink,
): string {
  return (
    "These inputs are already filled in at " +
    `[${attribution.label}](${attribution.url}), where they can be refined or documented.`
  );
}
