// Initials for a person's avatar circle.
//   "Peter Rapciewicz"            → "PR"
//   peter.r@firm.com (no name)     → "PR"
//   peter.rapciewicz@firm.com      → "PR"
//   mariusz@firm.com               → "M"
// The words that make up someone's initials: titles (Mr., Ms., Dr.…), endings
// (Jr., Esq., LLC…) and middle names left out, and for "A & B" names the first
// person.   "Ms. Monika Dziewa" → Monika Dziewa · "John Paul Smith" → John Smith
//           "Mr. Marcin Krainski & Ms. Agata Cuprys" → Marcin Krainski
//           "Joseph & Brenna Zambardi" → Joseph Zambardi
const TITLES = new Set(["mr", "mrs", "ms", "miss", "mx", "dr", "prof", "hon", "rev", "sir", "the"]);
const ENDINGS = new Set(["jr", "sr", "ii", "iii", "iv", "esq", "md", "phd", "cpa", "llc", "inc", "corp", "co", "ltd", "llp", "pc", "pllc", "lp"]);
function nameWords(name: string): string[] {
  const clean = (part: string) =>
    part
      .split(/[\s,]+/)
      .map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ""))
      .filter((w) => /\p{L}/u.test(w) && !TITLES.has(w.toLowerCase()) && !ENDINGS.has(w.toLowerCase()));
  const people = name.split(/\s+(?:&|and|\+)\s+|\s*&\s*|\s*\/\s*/i).filter((p) => p.trim());
  const first = clean(people[0] ?? "");
  if (first.length >= 2) return [first[0], first[first.length - 1]];
  // "Joseph & Brenna Zambardi": first name of the first, family name of the last.
  if (first.length === 1 && people.length > 1) {
    const lastPerson = clean(people[people.length - 1]);
    return lastPerson.length >= 2 ? [first[0], lastPerson[lastPerson.length - 1]] : first;
  }
  return first;
}
const letterOf = (s: string) => s.match(/\p{L}/u)?.[0]?.toUpperCase() ?? "";

// Two letters for an avatar: first name + last name ("" when there's no name).
export function nameInitials(name: string | null | undefined, singleLetters = 1): string {
  const words = nameWords(name ?? "");
  if (words.length >= 2) return letterOf(words[0]) + letterOf(words[1]);
  if (words.length === 1) return words[0].replace(/[^\p{L}]/gu, "").slice(0, singleLetters).toUpperCase();
  return "";
}

export function initialsFor(name: string | null | undefined, email: string | null | undefined): string {
  const letter = letterOf;
  const fromName = nameInitials(name);
  if (fromName) return fromName;

  const local = (email ?? "").split("@")[0] ?? "";
  const parts = local.split(/[._\-+]+/).filter((p) => /\p{L}/u.test(p));
  if (parts.length >= 2) return letter(parts[0]) + letter(parts[parts.length - 1]);
  if (parts.length === 1) return letter(parts[0]);
  return "?";
}

export function displayName(name: string | null | undefined, email: string | null | undefined) {
  return (name ?? "").trim() || email || "Unknown";
}
