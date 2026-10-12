import DateTimePicker from '@react-native-community/datetimepicker';
import { Platform } from 'react-native';

type Props = {
  value: Date;
  maximumDate?: Date;
  onChange: (event: { type: string }, date?: Date) => void;
};

export function PaymentDatePicker({ value, maximumDate, onChange }: Props) {
  return <DateTimePicker
    value={value}
    mode="date"
    display={Platform.OS === 'android' ? 'calendar' : 'spinner'}
    maximumDate={maximumDate}
    onChange={onChange}
  />;
}
