// Printing checks: the amount in words and the protected amount, shared by the
// list and the printed page.

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function under1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (r >= 20) parts.push(`${TENS[Math.floor(r / 10)]}${r % 10 ? `-${ONES[r % 10]}` : ""}`);
  else if (r) parts.push(ONES[r]);
  return parts.join(" ");
}

// 1250.5 → "One Thousand Two Hundred Fifty and 50/100"
export function amountInWords(amount: number): string {
  const cents = Math.round(amount * 100);
  let dollars = Math.floor(cents / 100);
  const c = cents % 100;
  if (dollars === 0) return `Zero and ${String(c).padStart(2, "0")}/100`;
  const scales = ["", "Thousand", "Million", "Billion"];
  const words: string[] = [];
  for (let i = 0; dollars > 0 && i < scales.length; i++) {
    const chunk = dollars % 1000;
    if (chunk) words.unshift(`${under1000(chunk)}${scales[i] ? ` ${scales[i]}` : ""}`);
    dollars = Math.floor(dollars / 1000);
  }
  return `${words.join(" ")} and ${String(c).padStart(2, "0")}/100`;
}

export const checkAmount = (amount: number, asterisks: boolean) => {
  const s = amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return asterisks ? `**${s}**` : s;
};

export type CheckRow = {
  id: string;
  account: "trust" | "operating";
  date: string;
  checkNumber: string;
  payee: string;
  amount: number;
  memo: string;
  matterId: string | null;
  matterNumber: string | null;
  matterTitle: string | null;
  clientName: string | null;
  bankAccountId: string | null;
  bankName: string | null; // the account's name in Settings
  accountTitle: string | null; // the name on the account
  printedAt: string | null;
  voided: boolean;
};
