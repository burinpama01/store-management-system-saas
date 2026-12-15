import type { NativeLine } from '../../../../src/modules/native-pos/contracts';

export interface ReceiptLineView {
  /** Product name plus size/unit, e.g. "ชามะนาว (ใหญ่)" */
  name: string;
  quantity: number;
  /** Price of the product itself for the whole quantity, options excluded when they are listed below. */
  priceSatang: number;
  /** Option rows with their price for the whole quantity (no qty column: the price is already the total). */
  choices: { name: string; priceSatang: number }[];
  /** Fallback text when options cannot be priced separately (older server, prepaid-pass lines). */
  label?: string;
}

/**
 * Splits a sold line into the product row and one row per option, café-receipt style, so each
 * printed price adds up to the line total. Falls back to a single row with the old label when
 * the server sent no option prices or the split would not add up.
 */
export function receiptLineView(line: NativeLine): ReceiptLineView {
  const total = line.unitSatang * line.quantity;
  const choices = line.choices ?? [];
  const optionUnit = choices.reduce((sum, choice) => sum + choice.priceSatang, 0);
  const baseUnit = line.unitSatang - optionUnit;
  const splittable = !!line.choices && !line.passId && choices.every(c => Number.isSafeInteger(c.priceSatang) && c.priceSatang >= 0) && baseUnit >= 0;
  if (!splittable) return { name: line.name, quantity: line.quantity, priceSatang: total, choices: [], ...(line.choiceLabel ? { label: line.choiceLabel } : {}) };
  // choiceLabel = variant · options · unit: what is left after the options is the size/unit.
  const optionNames = new Set(choices.map(c => c.name));
  const extra = (line.choiceLabel ?? '').split(' · ').filter(part => part && !optionNames.has(part));
  return {
    name: extra.length ? `${line.name} (${extra.join(' · ')})` : line.name,
    quantity: line.quantity,
    priceSatang: baseUnit * line.quantity,
    choices: choices.map(c => ({ name: c.name, priceSatang: c.priceSatang * line.quantity })),
  };
}
