import { normalize, type Rules } from "./commerce.js";

export function requestRules(input: string): Rules {
  const t = input
    .toLowerCase()
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/non[- ]?veg(etarian)?/g, "meat");
  const prices = [
    ...t.matchAll(
      /\b(under|below|less than|maximum|max|budget|within|at most|up to|no more than|not over|cap)\s*(?:of|is|:)?\s*(?:rs\.?|inr|₹)?\s*(\d+)\b(?!\s*(?:min|people|serving|hour|km))/g,
    ),
  ].map(
    (m) =>
      Number(m[2]) - Number(["under", "below", "less than"].includes(m[1])),
  );
  const allergens = [
    "peanut",
    "groundnut",
    "tree nut",
    "dairy",
    "milk",
    "soy",
    "egg",
    "gluten",
    "shellfish",
  ].filter((x) =>
    new RegExp(
      "(?:no |without |avoid |allergic to |allergy to |exclude )" +
        x +
        "s?\\b|\\b" +
        x +
        "s?(?:[- ]free| allergy)",
    ).test(t),
  );
  return {
    max_total: prices.length ? Math.min(...prices) : undefined,
    diet: /\bjain\b/.test(t)
      ? "jain"
      : /\bveg(etarian)?\b/.test(t)
        ? "veg"
        : /eggetarian/.test(t)
          ? "eggetarian"
          : undefined,
    allergens,
  };
}
// Restrict tool selection only for unambiguous, target-free edits.
// The model still resolves the dish ID and computes the new absolute quantity.
export function firstTool(message: string, lines: number) {
  if (lines !== 1) return;
  if (
    /^(?:please\s+)?(?:(?:make|set|change|adjust|increase|decrease|remove|reduce|subtract|add|drop)\s+(?:(?:it|that|this|the quantity|to|by)\s+)*(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s+(?:more|less|portions?|servings?))?|(?:double|triple)(?:\s+(?:it|that|this))?)(?:\s+please)?[.!]?$/i.test(
      message.trim(),
    )
  )
    return "set_quantity";
}
export function hasCount(text: string) {
  const t = text
    .toLowerCase()
    .replace(
      /(?:₹|rs\.?|inr|under|within|max|below|budget)\s*[\d,]+|\d+\s*(?:mins?|minutes?|hours?|rupees?|rs|inr)\b/g,
      " ",
    );
  return /\b(?:[1-9]\d?|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|pair|double|couple|teen|chaar|paanch)\b/i.test(
    t,
  );
}
export function conflictIn(text: string, excluded: string[]) {
  const t = text
    .toLowerCase()
    .replace(/tree[- _]?nuts?/g, "treenut")
    .replace(
      /\b(?:avoid|no|without|exclude|allergic to|allergy to)\s+\w+|\w+[- ]free\b/g,
      "",
    );
  return t
    .split(/\W+/)
    .filter(Boolean)
    .map(normalize)
    .find((x) => excluded.includes(x));
}
