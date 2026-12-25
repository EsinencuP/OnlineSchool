/** The normalised account number, or null when its check digits are wrong. */
export function iban(value: string): string | null {
  const account = value.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(account)) return null;
  if (account.startsWith('MD') && account.length !== 24) return null;
  let rest = 0;
  for (const char of account.slice(4) + account.slice(0, 4))
    for (const digit of parseInt(char, 36).toString()) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1 ? account : null;
}
