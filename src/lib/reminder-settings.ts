import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const reminderTimeKey = 'guardiao-reminder-time';
const reminderTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isValidReminderTime(value: string): boolean {
  return reminderTimePattern.test(value);
}

export async function loadReminderTime(): Promise<string | null> {
  const value = Platform.OS === 'web'
    ? typeof localStorage === 'undefined' ? null : localStorage.getItem(reminderTimeKey)
    : await SecureStore.getItemAsync(reminderTimeKey);
  return value && isValidReminderTime(value) ? value : null;
}

export async function saveReminderTime(value: string): Promise<void> {
  if (!isValidReminderTime(value)) throw new Error('Escolha um horário válido entre 00:00 e 23:59.');
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') localStorage.setItem(reminderTimeKey, value);
    return;
  }
  await SecureStore.setItemAsync(reminderTimeKey, value);
}
