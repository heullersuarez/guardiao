export type Installment = { number: number; amount: number; due: string; paidAt?: string };

export function addMonthFromFirst(first: string, index: number): string {
  const [yearValue, monthValue, day] = first.split('-').map(Number);
  const month = monthValue - 1 + index;
  const year = yearValue + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(year, targetMonth + 1, 0).getDate();
  return `${year}-${String(targetMonth + 1).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

export function generateInstallments(totalCents: number, count: number, firstDue: string): Installment[] {
  if (!Number.isSafeInteger(totalCents) || totalCents < 1) throw new Error('O valor total deve ser um número positivo de centavos.');
  if (!Number.isInteger(count) || count < 1) throw new Error('A quantidade de parcelas deve ser um inteiro positivo.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue)) throw new Error('A data inicial deve estar no formato AAAA-MM-DD.');
  const [year, month, day] = firstDue.split('-').map(Number);
  const parsedDate = new Date(year, month - 1, day);
  if (parsedDate.getFullYear() !== year || parsedDate.getMonth() !== month - 1 || parsedDate.getDate() !== day) {
    throw new Error('Informe uma data de vencimento válida.');
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents % count;
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    amount: base + (index < remainder ? 1 : 0),
    due: addMonthFromFirst(firstDue, index),
  }));
}

export function rebuildFutureInstallments(existing: Installment[], totalCents: number, count: number, firstDue: string): Installment[] {
  const paid = existing.filter((part) => part.paidAt);
  const lastPaidNumber = paid.reduce((last, part) => Math.max(last, part.number), 0);
  if (count < lastPaidNumber) throw new Error(`A quantidade deve ser de pelo menos ${lastPaidNumber}, para preservar as parcelas pagas.`);
  return generateInstallments(totalCents, count, firstDue).map((part) =>
    existing.find((old) => old.number === part.number && old.paidAt) ?? part,
  );
}

export function isOverdue(due: string, today: string): boolean {
  return due < today;
}
