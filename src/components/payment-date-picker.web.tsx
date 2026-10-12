import { useState } from 'react';
import { TextInput } from 'react-native';

type Props = {
  value: Date;
  maximumDate?: Date;
  onChange: (event: { type: string }, date?: Date) => void;
};

const formatDate = (date: Date) => `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;

export function PaymentDatePicker({ value, maximumDate, onChange }: Props) {
  const [text, setText] = useState(() => formatDate(value));

  function update(nextText: string) {
    const digits = nextText.replace(/\D/g, '').slice(0, 8);
    const formatted = digits.length <= 2 ? digits : digits.length <= 4 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    setText(formatted);
    if (digits.length !== 8) return;
    const [day, month, year] = [Number(digits.slice(0, 2)), Number(digits.slice(2, 4)), Number(digits.slice(4))];
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && (!maximumDate || date <= maximumDate)) {
      onChange({ type: 'set' }, date);
    }
  }

  return <TextInput
    accessibilityLabel="Data do pagamento no formato dia, mês e ano"
    value={text}
    onChangeText={update}
    placeholder="DD/MM/AAAA"
    keyboardType="numbers-and-punctuation"
    maxLength={10}
    style={{ borderWidth: 1, borderColor: '#E8EBE7', borderRadius: 13, paddingHorizontal: 13, height: 48, textAlign: 'center', fontSize: 20, marginTop: 20, marginBottom: 12 }}
  />;
}
