import { useState } from 'react';
import { TextInput } from 'react-native';

type Props = {
  value: Date;
  onChange: (event: { type: string }, date?: Date) => void;
};

const formatTime = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export function ReminderTimePicker({ value, onChange }: Props) {
  const [text, setText] = useState(() => formatTime(value));
  const update = (nextText: string) => {
    setText(nextText);
    const match = nextText.match(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
    if (!match) return;
    const date = new Date(value);
    const [hours, minutes] = nextText.split(':').map(Number);
    date.setHours(hours, minutes, 0, 0);
    onChange({ type: 'set' }, date);
  };

  return <TextInput
    accessibilityLabel="Horário no formato horas e minutos"
    value={text}
    onChangeText={update}
    placeholder="09:00"
    maxLength={5}
    keyboardType="numbers-and-punctuation"
    style={{ borderWidth: 1, borderColor: '#E8EBE7', borderRadius: 13, paddingHorizontal: 13, height: 46, textAlign: 'center', fontSize: 20, marginTop: 20, marginBottom: 12 }}
  />;
}
