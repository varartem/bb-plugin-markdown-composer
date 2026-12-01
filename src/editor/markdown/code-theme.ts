import type { PluginCodeThemeData } from "@get-bb/plugin-sdk/app";

/** highlight.js token groups and the TextMate scopes that color them. */
const TOKEN_SCOPES: Record<string, readonly string[]> = {
  comment: ["comment"],
  keyword: ["keyword", "storage.type", "storage.modifier", "keyword.control"],
  string: ["string"],
  number: ["constant.numeric", "constant.language", "constant"],
  function: ["entity.name.function", "support.function"],
  type: ["entity.name.type", "entity.name.class", "support.type", "support.class"],
  variable: ["variable", "variable.parameter", "variable.other"],
  attribute: ["entity.other.attribute-name"],
  tag: ["entity.name.tag"],
  meta: ["keyword.operator", "punctuation", "meta"],
  deletion: ["markup.deleted", "invalid"],
};

/** How well a rule's scope selector covers `scope` (longest prefix wins). */
function matchScore(selector: string, scope: string): number {
  // Only the last segment of a descendant selector names the token.
  const target = selector.trim().split(/\s+/u).pop() ?? "";
  if (target.length === 0) return 0;
  if (scope === target) return target.length + 1;
  return scope.startsWith(`${target}.`) ? target.length : 0;
}

function foregroundFor(
  theme: PluginCodeThemeData,
  scopes: readonly string[],
): string | null {
  for (const scope of scopes) {
    let best: { score: number; color: string } | null = null;
    for (const rule of theme.tokenColors) {
      const color = rule.settings.foreground;
      if (!color || rule.scope === undefined) continue;
      const selectors =
        typeof rule.scope === "string" ? rule.scope.split(",") : rule.scope;
      for (const selector of selectors) {
        const score = matchScore(selector, scope);
        if (score > 0 && (best === null || score > best.score)) {
          best = { score, color };
        }
      }
    }
    if (best) return best.color;
  }
  return null;
}

/** CSS custom properties that paint highlight.js tokens in bb's code theme. */
export function codeThemeVariables(
  theme: PluginCodeThemeData | null,
): Record<string, string> {
  if (!theme) return {};
  const variables: Record<string, string> = {
    "--md-hl-foreground": theme.fg,
    "--md-hl-background": theme.colors["editor.background"] ?? theme.bg,
  };
  for (const [token, scopes] of Object.entries(TOKEN_SCOPES)) {
    const color = foregroundFor(theme, scopes);
    if (color) variables[`--md-hl-${token}`] = color;
  }
  return variables;
}
