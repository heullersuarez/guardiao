import DateTimePicker from '@react-native-community/datetimepicker';
import { Platform } from 'react-native';

type Props = {
  value: Date;
  onChange: (event: { type: string }, date?: Date) => void;
};

export function ReminderTimePicker({ value, onChange }: Props) {
  return <DateTimePicker value={value} mode="time" display={Platform.OS === 'android' ? 'clock' : 'spinner'} is24Hour onChange={onChange} />;
}
