import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Platform,
  Linking,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Lineicons } from '@lineiconshq/react-native-lineicons';
import { FileMultipleOutlined, Gear1Outlined, Home2Outlined, Wallet1Outlined } from '@lineiconshq/free-icons';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as IntentLauncher from 'expo-intent-launcher';
import { ReminderTimePicker } from '@/components/reminder-time-picker';
import type * as ExpoNotifications from 'expo-notifications';
import { generateInstallments, isOverdue, rebuildFutureInstallments, type Installment } from '@/lib/finance';
import { loadContracts, saveContracts } from '@/lib/case-storage';
import { PaymentDatePicker } from '@/components/payment-date-picker';
import { SystemDialog } from '@/components/system-dialog';
import { isValidReminderTime, loadReminderTime, saveReminderTime } from '@/lib/reminder-settings';
import { ToastViewport, useToast } from '@/components/toast';
import { useSession } from '@/lib/auth-session';

type CaseFile = {
  id: string; title: string; client: string; courtNumber?: string; notes?: string;
  total: number; receivedAmount?: number; receivedAt?: string; created: string; archived?: boolean; installments: Installment[];
};
type Screen = 'Ínicio' | 'Contratos' | 'Pagamentos' | 'Ajustes';
type PaymentDateTarget = { caseId: string; installmentNumber: number };
type SystemDialogState = { title: string; message: string; confirmLabel: string; destructive?: boolean; onConfirm: () => void };

const today = new Date();
const dateToInput = (date: Date) => `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
const dateAt = (offset: number) => {
  const d = new Date(today.getFullYear(), today.getMonth() + offset, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const localIsoDate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const formatDateInput = (value: string) => {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};
const dateInputToIso = (value: string) => {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return '';
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${iso}T12:00:00`);
  return localIsoDate(date) === iso ? iso : '';
};
const shiftMonth = (monthKey: string, amount: number) => {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(year, month - 1 + amount, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const getGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
};
let caseIdSequence = 0;
const createCaseId = () => `${Date.now()}-${caseIdSequence++}`;
const canUseNotifications = Platform.OS !== 'android' || Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const parseMoney = (raw: string) => Math.round(Number(raw.replace(/\./g, '').replace(',', '.')) * 100);
const formatMoneyInput = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const padded = digits.padStart(4, '0');
  const whole = Number(padded.slice(0, -2));
  return `${whole === 0 ? '00' : whole},${padded.slice(-2)}`;
};
const dateLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '');
const monthShort = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
const dayStart = (iso: string) => isOverdue(iso, localIsoDate());
const dueToday = (iso: string) => iso === localIsoDate();
const outstanding = (item: CaseFile) => item.installments.filter((p) => !p.paidAt).reduce((sum, p) => sum + p.amount, 0);
const paidCount = (item: CaseFile) => item.installments.filter((p) => p.paidAt).length;
const paidAmount = (item: CaseFile) => (item.receivedAmount ?? 0) + item.installments.filter((p) => p.paidAt).reduce((sum, p) => sum + p.amount, 0);
const paidProgress = (item: CaseFile) => item.total > 0 ? Math.min(100, paidAmount(item) / item.total * 100) : 0;
const statusFor = (item: CaseFile) => item.archived ? 'Arquivado' : item.installments.every((p) => p.paidAt) ? 'Concluído' : item.installments.some((p) => !p.paidAt && dayStart(p.due)) ? 'Com atraso' : item.installments.some((p) => !p.paidAt && dueToday(p.due)) ? 'Vence hoje' : 'Em dia';
const defaultReminderTime = '09:00';
const dateForTime = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(2000, 0, 1, hours, minutes);
};
const timeFromDate = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
type NotificationToastIntent = { type: 'toggle'; enabled: boolean } | { type: 'time'; time: string };
type DateTimePickerEvent = { type: string };

export default function HomeScreen() {
  const { user, signOut } = useSession();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const [cases, setCases] = useState<CaseFile[]>([]);
  const casesRef = useRef<CaseFile[]>([]);
  const savingMutationRef = useRef(false);
  const [mutationPending, setMutationPending] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [casesLoaded, setCasesLoaded] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notificationSettingsRevision, setNotificationSettingsRevision] = useState(0);
  const [reminderTime, setReminderTime] = useState(defaultReminderTime);
  const [reminderSettingsReady, setReminderSettingsReady] = useState(false);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [draftReminderDate, setDraftReminderDate] = useState(() => dateForTime(defaultReminderTime));
  const [draftReminderTime, setDraftReminderTime] = useState(defaultReminderTime);
  const [paymentDateTarget, setPaymentDateTarget] = useState<PaymentDateTarget | null>(null);
  const [systemDialog, setSystemDialog] = useState<SystemDialogState | null>(null);
  const [choosePaymentDate, setChoosePaymentDate] = useState(false);
  const [paymentDatePickerOpen, setPaymentDatePickerOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState(() => localIsoDate());
  const [receivedDate, setReceivedDate] = useState(() => localIsoDate());
  const [receivedDatePickerOpen, setReceivedDatePickerOpen] = useState(false);
  const [draftReceivedDate, setDraftReceivedDate] = useState(() => new Date(`${localIsoDate()}T12:00:00`));
  const notificationToastIntent = useRef<NotificationToastIntent | null>(null);
  const notificationErrorShown = useRef(false);
  const [screen, setScreen] = useState<Screen>('Ínicio');
  const [greeting, setGreeting] = useState(getGreeting);
  const [selected, setSelected] = useState<CaseFile | null>(null);
  const [actionMenuCase, setActionMenuCase] = useState<CaseFile | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [firstDuePickerOpen, setFirstDuePickerOpen] = useState(false);
  const [draftFirstDueDate, setDraftFirstDueDate] = useState(() => new Date(`${dateAt(1)}T12:00:00`));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('Todos');
  const [paymentMonth, setPaymentMonth] = useState(() => localIsoDate().slice(0, 7));
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [total, setTotal] = useState('');
  const [received, setReceived] = useState('');
  const [count, setCount] = useState('');
  const [firstDue, setFirstDue] = useState(formatDateInput(dateAt(1).split('-').reverse().join('/')));
  const [number, setNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [contractAttempted, setContractAttempted] = useState(false);

  function openSystemDialog(dialog: SystemDialogState) {
    setSystemDialog(dialog);
  }

  function confirmSystemDialog() {
    const current = systemDialog;
    setSystemDialog(null);
    current?.onConfirm();
  }

  function openFirstDuePicker() {
    const currentIso = dateInputToIso(firstDue) || dateAt(1);
    setDraftFirstDueDate(new Date(`${currentIso}T12:00:00`));
    setFirstDuePickerOpen(true);
  }

  function handleFirstDueDateChange(_event: DateTimePickerEvent, date?: Date) {
    if (date) setDraftFirstDueDate(date);
  }

  function chooseAndroidFirstDueDate(event: DateTimePickerEvent, date?: Date) {
    setFirstDuePickerOpen(false);
    if (event.type === 'set' && date) setFirstDue(dateToInput(date));
  }

  function applyFirstDueDate() {
    setFirstDue(dateToInput(draftFirstDueDate));
    setFirstDuePickerOpen(false);
  }

  function openReceivedDatePicker() {
    setDraftReceivedDate(new Date(`${receivedDate}T12:00:00`));
    setReceivedDatePickerOpen(true);
  }

  function handleReceivedDateChange(_event: DateTimePickerEvent, date?: Date) {
    if (date) setDraftReceivedDate(date);
  }

  function chooseAndroidReceivedDate(event: DateTimePickerEvent, date?: Date) {
    setReceivedDatePickerOpen(false);
    if (event.type === 'set' && date) setReceivedDate(localIsoDate(date));
  }

  function applyReceivedDate() {
    const chosen = localIsoDate(draftReceivedDate);
    if (chosen > localIsoDate()) {
      showToast({ type: 'warning', title: 'Data inválida', message: 'A data de recebimento não pode ser futura.' });
      return;
    }
    setReceivedDate(chosen);
    setReceivedDatePickerOpen(false);
  }

  function getContractErrors() {
    const totalCents = parseMoney(total);
    const original = editingId ? cases.find((item) => item.id === editingId) : undefined;
    const receivedCents = editingId ? (original?.receivedAmount ?? 0) : parseMoney(received);
    const balanceCents = totalCents - receivedCents;
    const parts = Number(count);
    const receivedDateIso = dateInputToIso(receivedDate.split('-').reverse().join('/'));
    return {
      name: name.trim() ? '' : 'Informe o nome do contrato.',
      client: client.trim() ? '' : 'Informe o nome do cliente.',
      total: Number.isSafeInteger(totalCents) && totalCents > 0 ? '' : 'Informe um valor total maior que zero.',
      received: !Number.isSafeInteger(receivedCents) || receivedCents < 0 || receivedCents > totalCents ? 'O valor recebido não pode superar o valor total.' : '',
      receivedDate: receivedCents <= 0 || (receivedDateIso !== '' && receivedDateIso <= localIsoDate()) ? '' : 'Escolha uma data de recebimento válida até hoje.',
      count: balanceCents <= 0 || (Number.isInteger(parts) && parts >= 1 && parts <= 600) ? '' : 'Informe as parcelas.',
      firstDue: balanceCents <= 0 || dateInputToIso(firstDue) ? '' : 'Escolha um primeiro vencimento válido.',
    };
  }

  useEffect(() => {
    const timer = setInterval(() => setGreeting(getGreeting()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (createOpen) return;
    const resetTimer = setTimeout(() => {
      setEditingId(null); setName(''); setClient(''); setTotal(''); setReceived(''); setReceivedDate(localIsoDate()); setCount(''); setNumber(''); setNotes(''); setFirstDue(dateAt(1).split('-').reverse().join('/')); setContractAttempted(false); setFirstDuePickerOpen(false); setReceivedDatePickerOpen(false);
    }, 0);
    return () => clearTimeout(resetTimer);
  }, [createOpen]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await loadContracts<CaseFile[]>();
        if (active) {
          const initialCases = saved ?? [];
          casesRef.current = initialCases;
          setCases(initialCases);
          setCasesLoaded(true);
        }
      } catch (error) {
        console.warn('Não foi possível carregar os contratos da API.', error);
        if (active) showToast({ type: 'error', title: 'API indisponível', message: error instanceof Error ? error.message : 'Não foi possível carregar os contratos.' });
      } finally {
        if (active) setStorageReady(true);
      }
    })();
    return () => { active = false; };
  }, [showToast]);

  useEffect(() => {
    let active = true;
    loadReminderTime()
      .then((savedTime) => { if (active && savedTime) setReminderTime(savedTime); })
      .catch((error) => {
        if (active) showToast({ type: 'error', title: 'Falha ao carregar horário', message: error instanceof Error ? error.message : 'Será usado o horário padrão.' });
      })
      .finally(() => { if (active) setReminderSettingsReady(true); });
    return () => { active = false; };
  }, [showToast]);

  async function mutateCases(update: (current: CaseFile[]) => CaseFile[], successTitle: string, successMessage?: string) {
    if (!casesLoaded) {
      showToast({ type: 'error', title: 'Contratos indisponíveis', message: 'Aguarde a conexão com a API antes de alterar os dados.' });
      return false;
    }
    if (savingMutationRef.current) {
      showToast({ type: 'warning', title: 'Salvamento em andamento', message: 'Aguarde a operação atual terminar.' });
      return false;
    }
    savingMutationRef.current = true;
    setMutationPending(true);
    try {
      const nextCases = update(casesRef.current);
      await saveContracts(nextCases);
      casesRef.current = nextCases;
      setCases(nextCases);
      setSelected((current) => current ? nextCases.find((item) => item.id === current.id) ?? null : null);
      showToast({ type: 'success', title: successTitle, message: successMessage });
      return true;
    } catch (error) {
      console.warn('Não foi possível salvar os contratos na API.', error);
      showToast({ type: 'error', title: 'Falha ao salvar', message: error instanceof Error ? error.message : 'As alterações não foram enviadas à API.' });
      return false;
    } finally {
      savingMutationRef.current = false;
      setMutationPending(false);
    }
  }

  function toggleNotifications() {
    if (Platform.OS === 'web' || !canUseNotifications) {
      showToast({ type: 'warning', title: 'Lembretes indisponíveis', message: 'Esta plataforma não permite agendar notificações locais.' });
      return;
    }
    const nextValue = !notificationsEnabled;
    notificationToastIntent.current = { type: 'toggle', enabled: nextValue };
    setNotificationsEnabled(nextValue);
  }

  async function openExactAlarmSettings() {
    if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return;
    try {
      await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.REQUEST_SCHEDULE_EXACT_ALARM, {
        data: 'package:com.heuller.guardiao',
      });
      setNotificationSettingsRevision((revision) => revision + 1);
    } catch (error) {
      try {
        await Linking.openSettings();
        setNotificationSettingsRevision((revision) => revision + 1);
      } catch {
        showToast({ type: 'error', title: 'Não foi possível abrir as permissões', message: error instanceof Error ? error.message : 'Ative “Alarmes e lembretes” nas configurações do Android.' });
      }
    }
  }

  function openReminderTimePicker() {
    setDraftReminderTime(reminderTime);
    setDraftReminderDate(dateForTime(reminderTime));
    setTimePickerOpen(true);
  }

  function updateDraftReminderTime(_event: DateTimePickerEvent, date?: Date) {
    if (!date) return;
    setDraftReminderDate(date);
    setDraftReminderTime(timeFromDate(date));
  }

  function chooseAndroidReminderTime(event: DateTimePickerEvent, date?: Date) {
    setTimePickerOpen(false);
    if (event.type === 'set' && date) void applyReminderTime(timeFromDate(date));
  }

  function startPaymentDateSelection(caseId: string, installmentNumber: number) {
    setPaymentDate(localIsoDate());
    setChoosePaymentDate(false);
    setPaymentDatePickerOpen(false);
    setPaymentDateTarget({ caseId, installmentNumber });
  }

  function toggleChoosePaymentDate() {
    const nextValue = !choosePaymentDate;
    setChoosePaymentDate(nextValue);
    if (nextValue) {
      if (Platform.OS === 'android') setPaymentDatePickerOpen(true);
    } else {
      setPaymentDate(localIsoDate());
      setPaymentDatePickerOpen(false);
    }
  }

  function cancelPaymentDateSelection() {
    setPaymentDateTarget(null);
    setChoosePaymentDate(false);
    setPaymentDatePickerOpen(false);
  }

  function handlePaymentDateChange(event: DateTimePickerEvent, date?: Date) {
    if (event.type === 'dismissed') {
      setPaymentDatePickerOpen(false);
      setChoosePaymentDate(false);
      return;
    }
    if (date) setPaymentDate(localIsoDate(date));
    setPaymentDatePickerOpen(false);
  }

  async function confirmSelectedPaymentDate() {
    if (!paymentDateTarget) return;
    const selectedDate = choosePaymentDate ? paymentDate : localIsoDate();
    const validDate = dateInputToIso(selectedDate.split('-').reverse().join('/'));
    if (!validDate || validDate > localIsoDate()) {
      showToast({ type: 'warning', title: 'Data inválida', message: 'Escolha hoje ou uma data anterior.' });
      return;
    }
    const saved = await togglePaid(paymentDateTarget.caseId, paymentDateTarget.installmentNumber, false, validDate);
    if (saved) setPaymentDateTarget(null);
  }

  async function applyReminderTime(value: string) {
    if (!isValidReminderTime(value)) {
      showToast({ type: 'warning', title: 'Horário inválido', message: 'Use o formato de 24 horas, entre 00:00 e 23:59.' });
      return;
    }
    if (value === reminderTime) {
      setTimePickerOpen(false);
      return;
    }
    try {
      await saveReminderTime(value);
      setReminderTime(value);
      setTimePickerOpen(false);
      if (Platform.OS === 'web' || !canUseNotifications) {
        showToast({ type: 'warning', title: 'Horário salvo', message: 'Este dispositivo não permite agendar notificações locais.' });
      } else {
        notificationToastIntent.current = { type: 'time', time: value };
      }
    } catch (error) {
      showToast({ type: 'error', title: 'Falha ao salvar horário', message: error instanceof Error ? error.message : 'Tente novamente.' });
    }
  }

  useEffect(() => {
    if (Platform.OS === 'web' || !storageReady || !casesLoaded || !reminderSettingsReady || !canUseNotifications) return;
    let active = true;
    (async () => {
      const Notifications = await import('expo-notifications');
      Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }) });
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('due-reminders', {
          name: 'Lembretes de vencimento',
          importance: Notifications.AndroidImportance.DEFAULT,
          vibrationPattern: [0, 250, 250, 250],
        });
      }
      const previous = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(previous.map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)));
      if (!notificationsEnabled) {
        if (active && notificationToastIntent.current?.type === 'toggle' && !notificationToastIntent.current.enabled) showToast({ type: 'success', title: 'Lembretes desativados' });
        if (active && notificationToastIntent.current?.type === 'time') showToast({ type: 'success', title: 'Horário atualizado', message: `Os lembretes usarão ${notificationToastIntent.current.time} quando estiverem ativados.` });
        if (active) notificationToastIntent.current = null;
        return;
      }
      const permission = await Notifications.getPermissionsAsync();
      const granted = permission.granted || (await Notifications.requestPermissionsAsync()).granted;
      if (!active) return;
      if (!granted) {
        setNotificationsEnabled(false);
        if (notificationToastIntent.current?.type === 'toggle' && notificationToastIntent.current.enabled) {
          showToast({ type: 'warning', title: 'Permissão necessária', message: 'Permita notificações nas configurações do dispositivo para receber lembretes.' });
        } else if (notificationToastIntent.current?.type === 'time') {
          showToast({ type: 'warning', title: 'Horário salvo', message: `Os lembretes usarão ${notificationToastIntent.current.time} quando a permissão for concedida.` });
        }
        notificationToastIntent.current = null;
        return;
      }
      const todayIso = localIsoDate();
      const allUpcoming = cases.filter((item) => !item.archived).flatMap((item) => item.installments.filter((part) => !part.paidAt && part.due >= todayIso).map((part) => ({ item, part })));
      const upcoming = allUpcoming.slice(0, 60);
      await Promise.all(upcoming.map(({ item, part }) => {
        const at = new Date(`${part.due}T${reminderTime}:00`);
        if (at.getTime() <= Date.now()) return Promise.resolve();
        return Notifications.scheduleNotificationAsync({
          content: { title: `Parcela ${part.number} · ${item.client}`, body: `${item.title} — ${money(part.amount)} · vence ${dateLabel(part.due)}`, data: { caseId: item.id } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === 'android' ? { channelId: 'due-reminders' } : {}) },
        });
      }));
      if (!active) return;
      notificationErrorShown.current = false;
      if (notificationToastIntent.current?.type === 'toggle' && notificationToastIntent.current.enabled) {
        showToast(allUpcoming.length > 60
          ? { type: 'warning', title: 'Lembretes atualizados', message: 'Há mais parcelas futuras do que o limite de 60 lembretes ativos.' }
          : { type: 'success', title: 'Lembretes ativados' });
        notificationToastIntent.current = null;
      } else if (notificationToastIntent.current?.type === 'time') {
        showToast(allUpcoming.length > 60
          ? { type: 'warning', title: 'Horário atualizado', message: `Os lembretes estão configurados para ${reminderTime}; somente 60 parcelas podem ser agendadas.` }
          : { type: 'success', title: 'Horário atualizado', message: `Os lembretes serão enviados às ${reminderTime}.` });
        notificationToastIntent.current = null;
      }
    })().catch((error) => {
      if (!active) return;
      console.warn('Não foi possível atualizar os lembretes.', error);
      if (notificationToastIntent.current !== null || !notificationErrorShown.current) {
        showToast({ type: 'error', title: 'Falha nos lembretes', message: error instanceof Error ? error.message : 'Não foi possível atualizar as notificações.' });
      }
      notificationToastIntent.current = null;
      notificationErrorShown.current = true;
    });
    return () => { active = false; };
  }, [cases, casesLoaded, notificationSettingsRevision, notificationsEnabled, reminderSettingsReady, reminderTime, showToast, storageReady]);

  useEffect(() => {
    if (Platform.OS === 'web' || !storageReady || !canUseNotifications) return;
    const openCaseFromNotification = (caseId: unknown) => {
      if (typeof caseId !== 'string') return;
      const match = cases.find((item) => item.id === caseId);
      if (match) setSelected(match);
    };
    let active = true;
    let subscription: ExpoNotifications.EventSubscription | undefined;
    import('expo-notifications').then((Notifications) => {
      if (!active) return;
      subscription = Notifications.addNotificationResponseReceivedListener((response) => openCaseFromNotification(response.notification.request.content.data?.caseId));
      return Notifications.getLastNotificationResponseAsync().then((response) => {
        if (response) openCaseFromNotification(response.notification.request.content.data?.caseId);
      });
    }).catch((error) => console.warn('Não foi possível abrir a notificação.', error));
    return () => { active = false; subscription?.remove(); };
  }, [cases, storageReady]);

  const allInstallments = useMemo(() => cases.filter((c) => !c.archived).flatMap((c) => c.installments.map((p) => ({ ...p, caseId: c.id, caseTitle: c.title, client: c.client }))), [cases]);
  const monthKey = localIsoDate().slice(0, 7);
  const dueThisMonth = allInstallments.filter((p) => p.due.slice(0, 7) === monthKey && !p.paidAt);
  const paidThisMonth = allInstallments.filter((p) => p.paidAt?.slice(0, 7) === monthKey);
  const upfrontReceivedThisMonth = cases.filter((item) => !item.archived && (item.receivedAmount ?? 0) > 0 && (item.receivedAt ?? item.created).slice(0, 7) === monthKey).reduce((sum, item) => sum + (item.receivedAmount ?? 0), 0);
  const receivedThisMonthAmount = paidThisMonth.reduce((sum, part) => sum + part.amount, 0) + upfrontReceivedThisMonth;
  const overdue = allInstallments.filter((p) => !p.paidAt && dayStart(p.due));
  const dueTodayInstallments = allInstallments.filter((p) => !p.paidAt && dueToday(p.due));
  const futurePending = allInstallments.filter((p) => !p.paidAt && p.due > localIsoDate());
  const paymentMonthItems = allInstallments.filter((p) => p.due.slice(0, 7) === paymentMonth);
  const paymentMonthPending = paymentMonthItems.filter((p) => !p.paidAt && p.due > localIsoDate());
  const paymentMonthOverdue = paymentMonthItems.filter((p) => !p.paidAt && dayStart(p.due));
  const paymentMonthDueToday = paymentMonthItems.filter((p) => !p.paidAt && dueToday(p.due));
  const paymentMonthPaid = paymentMonthItems.filter((p) => p.paidAt);
  const filteredCases = cases.filter((c) => filter === 'Arquivados' ? c.archived : !c.archived).filter((c) => `${c.title} ${c.client}`.toLowerCase().includes(query.toLowerCase())).filter((c) => ['Todos', 'Arquivados'].includes(filter) || (filter === 'Em atraso' ? statusFor(c) === 'Com atraso' : filter === 'Vence hoje' ? statusFor(c) === 'Vence hoje' : filter === 'Em dia' ? statusFor(c) === 'Em dia' : statusFor(c) === 'Concluído'));

  async function createCase() {
    setContractAttempted(true);
    const errors = getContractErrors();
    const firstError = Object.values(errors).find(Boolean);
    if (firstError) {
      showToast({ type: 'warning', title: 'Confira os dados', message: firstError });
      return;
    }
    const cents = parseMoney(total);
    const original = editingId ? casesRef.current.find((item) => item.id === editingId) : undefined;
    const receivedCents = editingId ? (original?.receivedAmount ?? 0) : parseMoney(received);
    const balanceCents = cents - receivedCents;
    const parts = Number(count);
    const firstDueIso = dateInputToIso(firstDue);
    const receivedDateIso = dateInputToIso(receivedDate.split('-').reverse().join('/'));
    if (editingId) {
      if (!original) {
        showToast({ type: 'error', title: 'Contrato não encontrado', message: 'Feche e abra novamente os detalhes para editar.' });
        return;
      }
      let installments: Installment[];
      try { installments = balanceCents > 0 ? rebuildFutureInstallments(original.installments, balanceCents, parts, firstDueIso) : []; }
      catch (error) { showToast({ type: 'warning', title: 'Parcelas pagas preservadas', message: error instanceof Error ? error.message : 'Revise a quantidade de parcelas.' }); return; }
      const updated: CaseFile = { ...original, title: name.trim(), client: client.trim(), total: cents, receivedAt: receivedCents > 0 ? receivedDateIso : undefined, courtNumber: number.trim() || undefined, notes: notes.trim() || undefined, installments };
      const affectsSchedule = cents !== original.total || parts !== original.installments.length || firstDueIso !== (original.installments[0]?.due ?? firstDueIso);
      const save = async () => {
        const saved = await mutateCases((current) => current.map((item) => item.id === updated.id ? updated : item), 'Contrato atualizado');
        if (saved) { setSelected(updated); setCreateOpen(false); setEditingId(null); }
      };
      if (affectsSchedule) openSystemDialog({
        title: 'Confirmar alteração financeira?',
        message: 'As parcelas pendentes serão recalculadas. Pagamentos confirmados e suas datas ficarão preservados. Parcelas pendentes excedentes serão removidas.',
        confirmLabel: 'Aplicar alterações',
        onConfirm: () => { void save(); },
      });
      else await save();
      return;
    }
    let installments: Installment[];
    try { installments = balanceCents > 0 ? generateInstallments(balanceCents, parts, firstDueIso) : []; }
    catch (error) { showToast({ type: 'warning', title: 'Confira os dados', message: error instanceof Error ? error.message : 'Revise o valor e as parcelas.' }); return; }
    const record: CaseFile = { id: createCaseId(), title: name.trim(), client: client.trim(), total: cents, receivedAmount: receivedCents || undefined, receivedAt: receivedCents > 0 ? receivedDateIso : undefined, courtNumber: number.trim() || undefined, notes: notes.trim() || undefined, created: localIsoDate(), installments };
    const saved = await mutateCases((current) => [record, ...current], 'Contrato criado');
    if (saved) { setCreateOpen(false); setSelected(record); setName(''); setClient(''); setTotal(''); setReceived(''); setReceivedDate(localIsoDate()); setCount(''); setNumber(''); setNotes(''); setContractAttempted(false); }
  }
  function startEditing(item: CaseFile) {
    setSelected(null); setEditingId(item.id); setName(item.title); setClient(item.client); setTotal((item.total / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })); setReceived(((item.receivedAmount ?? 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })); setReceivedDate(item.receivedAt ?? localIsoDate()); setCount(String(item.installments.length)); setFirstDue((item.installments[0]?.due ?? localIsoDate()).split('-').reverse().join('/')); setNumber(item.courtNumber ?? ''); setNotes(item.notes ?? ''); setContractAttempted(false); setCreateOpen(true);
  }
  async function togglePaid(caseId: string, installmentNumber: number, wasPaid: boolean, paidDate = localIsoDate()) {
    return mutateCases((current) => current.map((item) => item.id !== caseId ? item : {
      ...item,
      installments: item.installments.map((part) => part.number !== installmentNumber ? part : { ...part, paidAt: part.paidAt ? undefined : paidDate }),
    }), wasPaid ? 'Pagamento desfeito' : 'Pagamento confirmado', wasPaid ? undefined : `Recebimento registrado em ${new Date(`${paidDate}T12:00:00`).toLocaleDateString('pt-BR')}.`);
  }
  function archiveCase(item: CaseFile) {
    setActionMenuCase(item);
  }
  function confirmArchive(item: CaseFile) {
    setActionMenuCase(null);
    openSystemDialog({
      title: 'Confirmar arquivamento?',
      message: 'O contrato sairá da lista principal e continuará disponível para consulta.',
      confirmLabel: 'Arquivar',
      onConfirm: () => { void mutateCases((current) => current.map((contract) => contract.id === item.id ? { ...contract, archived: true } : contract), 'Contrato arquivado').then((saved) => { if (saved) setSelected(null); }); },
    });
  }
  function confirmDelete(item: CaseFile) {
    setActionMenuCase(null);
    openSystemDialog({
      title: 'Excluir contrato?',
      message: `“${item.title}” e todo o histórico de parcelas serão removidos. Esta ação não pode ser desfeita.`,
      confirmLabel: 'Continuar',
      destructive: true,
      onConfirm: () => openSystemDialog({
        title: 'Confirmação final',
        message: 'Tem certeza de que deseja excluir este contrato definitivamente?',
        confirmLabel: 'Excluir definitivamente',
        destructive: true,
        onConfirm: () => { void mutateCases((current) => current.filter((contract) => contract.id !== item.id), 'Contrato excluído').then((saved) => { if (saved) setSelected(null); }); },
      }),
    });
  }

  const dueSoon = allInstallments.filter((p) => !p.paidAt && p.due >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 4);
  const tabs: Screen[] = ['Ínicio', 'Contratos', 'Pagamentos', 'Ajustes'];
  const contractErrors = getContractErrors();

  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}><StatusBar barStyle="dark-content" backgroundColor="#F7F8F6" />
    <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      {screen === 'Ínicio' && <>
        <View style={s.welcome}><View><Text style={s.greeting}>{greeting}, {user.name.split(' ')[0]}</Text><Text style={s.muted}>Aqui está seu resumo financeiro.</Text></View><View style={s.datePill}><Text style={s.dateText}>{new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</Text></View></View>
        <View style={s.heroCard}><View style={s.heroTop}><View><Text style={s.heroLabel}>PREVISTO PARA RECEBER ESSE MÊS</Text><Text style={s.heroAmount}>{money(dueThisMonth.reduce((a, p) => a + p.amount, 0))}</Text><Text style={s.heroFoot}>Recebido este mês: {money(receivedThisMonthAmount)}</Text></View><View style={s.heroIcon}><Text style={s.heroIconText}>↗</Text></View></View><View style={s.heroDivider} /><View style={s.heroBottom}><Text style={s.heroFoot}>{dueThisMonth.length} parcelas neste mês</Text><Text style={s.heroFoot}>{cases.filter((c) => !c.archived).length} contratos ativos</Text></View></View>
        <View style={s.metricRow}><Metric value={String(overdue.length)} label="Em atraso" color="#C77F67"/><Metric value={String(dueTodayInstallments.length)} label="Vence hoje" color="#B78332"/><Metric value={String(paidThisMonth.length)} label="Pagas" color="#5E9B78"/><Metric value={String(futurePending.length)} label="Pendentes" color="#232820"/></View>
        {overdue.length > 0 && <Pressable style={s.alertCard} onPress={() => setScreen('Pagamentos')}><View style={s.alertDot}/><View style={{ flex: 1 }}><Text style={s.alertTitle}>Parcelas precisam de atenção</Text><Text style={s.alertCopy}>{overdue.length} vencida{overdue.length > 1 ? 's' : ''} ainda sem confirmação</Text></View><Text style={s.chevron}>›</Text></Pressable>}
        <SectionHeader title="Próximos pagamentos" action="Ver todos" onPress={() => setScreen('Pagamentos')} />
        <View style={s.cardList}>{dueSoon.map((p) => <PaymentRow key={`${p.caseId}-${p.number}`} installment={p} onPress={() => setSelected(cases.find((c) => c.id === p.caseId) ?? null)} />)}{dueSoon.length === 0 && <Empty text="Nenhum pagamento próximo."/>}</View>
        <Pressable style={s.primaryButton} onPress={() => setCreateOpen(true)}><Text style={s.primaryPlus}>＋</Text><Text style={s.primaryText}>Novo contrato</Text></Pressable>
      </>}
      {screen === 'Contratos' && <>
        <View style={s.pageHeading}><Text style={s.pageTitle}>Contratos</Text></View>
        <Text style={s.muted}>Acompanhe contratos e parcelas em um só lugar.</Text>
        <Pressable accessibilityRole="button" style={[s.primaryButton, { marginTop: 18, marginBottom: 14 }]} onPress={() => setCreateOpen(true)}>
          <Text style={s.primaryPlus}>＋</Text><Text style={s.primaryText}>Novo contrato</Text>
        </Pressable>
        <TextInput value={query} onChangeText={setQuery} placeholder="Buscar contrato ou cliente" placeholderTextColor="#999E96" style={s.search}/>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{['Todos', 'Em dia', 'Vence hoje', 'Em atraso', 'Concluído', 'Arquivados'].map((x) => <Pressable key={x} onPress={() => setFilter(x)} style={[s.chip, filter === x && s.chipOn]}><Text style={[s.chipText, filter === x && s.chipTextOn]}>{x}</Text></Pressable>)}</ScrollView>
        {filteredCases.map((item) => <CaseCard key={item.id} item={item} onPress={() => setSelected(item)} />)}
        {filteredCases.length === 0 && <Empty text="Nenhum contrato encontrado."/>}
      </>}
      {screen === 'Pagamentos' && <><Text style={s.pageTitle}>Pagamentos</Text><Text style={[s.muted, { marginBottom: 10 }]}>Confirme recebimentos e acompanhe vencimentos.</Text><MonthPicker month={paymentMonth} onChange={setPaymentMonth}/><View style={[s.metricRow, { marginTop: 6, padding: 2 }]}><Metric value={String(paymentMonthOverdue.length)} label="Em atraso" color="#C77F67"/><Metric value={String(paymentMonthDueToday.length)} label="Vence hoje" color="#B78332"/><Metric value={String(paymentMonthPaid.length)} label="Pagas" color="#5E9B78"/><Metric value={String(paymentMonthPending.length)} label="Pendentes" color="#232820"/></View>{[...paymentMonthItems].sort((a, b) => a.due.localeCompare(b.due)).map((p) => <Pressable key={`${p.caseId}-${p.number}`} style={s.paymentCard} onPress={() => setSelected(cases.find((c) => c.id === p.caseId) ?? null)}><View style={[s.paymentStatus, p.paidAt ? s.paidStatus : dayStart(p.due) ? s.lateStatus : dueToday(p.due) ? s.dueTodayStatus : s.pendingStatus]}><Text style={[s.paymentStatusText, !p.paidAt && dueToday(p.due) && s.dueTodayText]}>{p.paidAt ? '✓' : dayStart(p.due) ? '!' : dueToday(p.due) ? '•' : '·'}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>{p.caseTitle}</Text><Text style={s.rowSub}>Parcela {p.number} · {dateLabel(p.due)}{p.paidAt ? ` · paga ${dateLabel(p.paidAt)}` : dayStart(p.due) ? ' · atrasada' : dueToday(p.due) ? ' · vence hoje' : ' · pendente'}</Text></View><Text style={s.rowAmount}>{money(p.amount)}</Text></Pressable>)}</>}
      {screen === 'Ajustes' && <><Text style={s.pageTitle}>Ajustes</Text><Text style={s.muted}>Preferências e conta</Text><View style={s.settingsCard}><Text style={s.settingsTitle}>Conta</Text><Text style={s.settingsItem}>{user.name}</Text><Text style={s.settingsMuted}>{user.email}</Text></View><View style={s.settingsCard}><Text style={s.settingsTitle}>Lembretes</Text><Pressable style={s.settingToggle} onPress={toggleNotifications}><View><Text style={s.settingsItem}>Notificações de vencimento</Text><Text style={s.settingsMuted}>No dia do vencimento · às {reminderTime}</Text></View><View style={[s.toggle, notificationsEnabled && s.toggleOn]}><View style={[s.toggleKnob, notificationsEnabled && s.toggleKnobOn]}/></View></Pressable>{Platform.OS === 'android' && Number(Platform.Version) >= 31 && <><Text style={{ color: '#B42318', fontSize: 10, marginTop: 8, lineHeight: 15 }}>Ative também logo abaixo “Horário exato no Android” para receber os avisos no horário definido.</Text><Pressable accessibilityRole="button" android_ripple={{ color: "#E8ECE7" }} style={{ marginTop: 14, alignSelf: "stretch", padding: 12, borderRadius: 12, backgroundColor: "#F5F7F4", overflow: "hidden" }} onPress={() => { void openExactAlarmSettings(); }}><Text style={s.settingsItem}>Horário exato no Android</Text><Text style={s.settingsMuted}>Permita alarmes exatos para os lembretes tocarem no horário escolhido.</Text><View style={{ alignSelf: "flex-end", marginTop: 10, backgroundColor: "#EEF3EF", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 }}><Text style={[s.monthLabel, { color: "#527D5D" }]}>Configurar</Text></View></Pressable></>}<Pressable accessibilityRole="button" disabled={!reminderSettingsReady} style={[s.settingToggle, { marginTop: 14 }]} onPress={openReminderTimePicker}><View><Text style={s.settingsItem}>Horário dos lembretes</Text><Text style={s.settingsMuted}>{reminderSettingsReady ? 'Escolha quando receber os avisos.' : 'Carregando preferência…'}</Text></View><Text style={s.monthLabel}>{reminderTime}</Text></Pressable></View><View style={s.settingsCard}><Text style={s.settingsTitle}>Privacidade</Text><Text style={s.settingsMuted}>Seus contratos são vinculados à sua conta e ficam isolados dos dados de outros usuários.</Text></View><Pressable style={s.secondaryButton} onPress={() => openSystemDialog({ title: 'Sair da conta?', message: 'Você precisará entrar novamente para acessar seus contratos.', confirmLabel: 'Sair', destructive: true, onConfirm: () => { void signOut(); } })}><Text style={s.secondaryText}>Sair da conta</Text></Pressable></>}
      <View style={{ height: 80 + insets.bottom }}/>
    </ScrollView>
    <View style={[s.bottomNav, { bottom: 0, paddingBottom: insets.bottom + 8, paddingLeft: Math.max(insets.left, 8), paddingRight: Math.max(insets.right, 8) }]}>
      {tabs.map((tab) => <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: screen === tab }} style={s.navItem} onPress={() => { setScreen(tab); setQuery(''); }}>
        <View style={s.navIconSlot}><BottomNavIcon tab={tab} active={screen === tab}/></View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[s.navLabel, screen === tab && s.navActive]}>{tab}</Text>
      </Pressable>)}
    </View>
    <Modal visible={createOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setCreateOpen(false)}><SafeAreaView style={s.modalSafe}><ToastViewport active={createOpen} priority={20}/>
      <View style={s.modalHead}><Pressable disabled={mutationPending} onPress={() => setCreateOpen(false)}><Text style={s.modalCancel}>Cancelar</Text></Pressable><Text style={s.modalTitle}>{editingId ? "Editar contrato" : "Novo contrato"}</Text><Pressable disabled={mutationPending} onPress={createCase}><Text style={s.modalSave}>Salvar</Text></Pressable></View><ScrollView contentContainerStyle={s.form}><Text style={s.formIntro}>Cadastre os dados do acordo para gerar as parcelas automaticamente.</Text><Field label="Nome do contrato" value={name} onChangeText={setName} placeholder="Digite o nome que descreve o contrato" error={contractAttempted ? contractErrors.name || undefined : undefined}/>
<Field label="Cliente" value={client} onChangeText={setClient} placeholder="Digite o nome completo do cliente" error={contractAttempted ? contractErrors.client || undefined : undefined}/>
<Field label="Valor total (R$)" value={total} onChangeText={(value) => setTotal(formatMoneyInput(value))} placeholder="00,00" keyboardType="decimal-pad" error={contractAttempted ? contractErrors.total || undefined : undefined}/>
<View style={s.formPair}>
  <Field label="Já recebido (R$)" value={received} onChangeText={(value) => setReceived(formatMoneyInput(value))} placeholder="00,00" keyboardType="decimal-pad" editable={!editingId} error={contractAttempted ? contractErrors.received || undefined : undefined}/>
  <View style={s.fieldWrap}>
    <Text style={s.fieldLabel}>Dia do recebimento</Text>
    <Pressable accessibilityRole="button" onPress={openReceivedDatePicker} style={[s.input, contractAttempted && contractErrors.receivedDate ? { borderColor: '#D84949' } : null, { justifyContent: 'center' }]}>
      <Text style={{ color: '#303730', fontSize: 11 }}>{dateToInput(new Date(`${receivedDate}T12:00:00`))}</Text>
    </Pressable>
    {contractAttempted && contractErrors.receivedDate ? <Text style={{ color: '#B85E4E', fontSize: 10, marginTop: 5 }}>{contractErrors.receivedDate}</Text> : null}
  </View>
</View>
<View style={s.formPair}>
  <Field label="Quantidade de parcelas" value={count} onChangeText={setCount} placeholder="Total de parcelas" keyboardType="number-pad" error={contractAttempted ? contractErrors.count || undefined : undefined}/>
<View style={s.fieldWrap}>
  <Text style={s.fieldLabel}>1º vencimento</Text>
  <Pressable accessibilityRole="button" disabled={Boolean(editingId)} onPress={openFirstDuePicker} style={[s.input, contractAttempted && contractErrors.firstDue ? { borderColor: '#D84949' } : null, { justifyContent: 'center' }]}>
    <Text style={{ color: editingId ? '#858B83' : '#303730', fontSize: 11 }}>{firstDue || 'Escolha uma data'}</Text>
  </Pressable>
  {contractAttempted && contractErrors.firstDue ? <Text style={{ color: '#B85E4E', fontSize: 10, marginTop: 5 }}>{contractErrors.firstDue}</Text> : null}
</View>
</View>
<Field label="Nº do processo (opcional)" value={number} onChangeText={setNumber} placeholder="0000000-00.0000.0.00.0000"/>
<Field label="Observações (opcional)" value={notes} onChangeText={setNotes} placeholder="Anotações do acordo"/>
<Pressable disabled={mutationPending} style={s.primaryButton} onPress={createCase}><Text style={s.primaryText}>Salvar</Text></Pressable></ScrollView></SafeAreaView></Modal>
    <Modal visible={!!selected} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSelected(null)}>{selected && <SafeAreaView style={s.modalSafe}><ToastViewport active={!!selected} priority={10}/>
      <View style={s.modalHead}><Pressable onPress={() => setSelected(null)}><Text style={s.modalCancel}>Fechar</Text></Pressable><Text style={s.modalTitle}>Detalhes</Text><Pressable onPress={() => archiveCase(selected)}><Text style={s.modalCancel}>•••</Text></Pressable></View><ScrollView contentContainerStyle={s.form}><Text style={s.pageTitle}>{selected.title}</Text><Text style={s.muted}>{selected.client}{selected.courtNumber ? ` · ${selected.courtNumber}` : ''}</Text><View style={s.detailHero}><Text style={s.heroLabel}>SALDO PENDENTE</Text><Text style={s.heroAmount}>{money(outstanding(selected))}</Text><Text style={s.heroFoot}>{paidCount(selected)} de {selected.installments.length} parcelas pagas · Recebido {money(selected.receivedAmount ?? 0)} · {statusFor(selected)}</Text><View style={[s.progressTrack, { marginVertical: 8 }] }><View style={[s.progressFill, { width: `${paidProgress(selected)}%` }]}/></View></View><SectionHeader title="Parcelas"/><Text style={s.detailNote}>Total contratado {money(selected.total)} · cadastro {dateLabel(selected.created)}</Text>{selected.receivedAmount ? <Text style={s.detailNote}>Já recebido {money(selected.receivedAmount)}{selected.receivedAt ? ` · em ${dateLabel(selected.receivedAt)}` : ''}</Text> : null}{selected.notes ? <Text style={s.detailNote}>{selected.notes}</Text> : null}{selected.installments.map((p) => { const late = !p.paidAt && dayStart(p.due); const todayDue = !p.paidAt && dueToday(p.due); return <View key={p.number} style={s.installmentRow}><View style={[s.paymentStatus, p.paidAt ? s.paidStatus : late ? s.lateStatus : todayDue ? s.dueTodayStatus : s.pendingStatus]}><Text style={[s.paymentStatusText, todayDue && s.dueTodayText]}>{p.paidAt ? '✓' : late ? '!' : todayDue ? '•' : '·'}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>Parcela {String(p.number).padStart(2, '0')}</Text><Text style={s.rowSub}>Vencimento {dateLabel(p.due)}{p.paidAt ? ` · paga ${dateLabel(p.paidAt)}` : late ? ' · atrasada' : todayDue ? ' · vence hoje' : ' · pendente'}</Text></View><View style={{ alignItems: 'flex-end' }}><Text style={s.rowAmount}>{money(p.amount)}</Text><Pressable onPress={() => p.paidAt
        ? openSystemDialog({ title: 'Desfazer confirmação?', message: 'A parcela voltará ao estado pendente ou atrasado.', confirmLabel: 'Desfazer', onConfirm: () => { void togglePaid(selected.id, p.number, true); } })
        : startPaymentDateSelection(selected.id, p.number)}>
        <Text style={p.paidAt ? s.undoText : s.markText}>{p.paidAt ? 'Desfazer' : 'Marcar paga'}</Text></Pressable></View></View>})}</ScrollView></SafeAreaView>}</Modal>
    <Modal visible={!!actionMenuCase} transparent animationType="fade" onRequestClose={() => setActionMenuCase(null)}><View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0006' }}><ToastViewport active={!!actionMenuCase} priority={30}/>
      <Pressable style={{ flex: 1 }} onPress={() => setActionMenuCase(null)}/><View style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 22, paddingTop: 22, paddingBottom: 30, borderTopLeftRadius: 22, borderTopRightRadius: 22 }}><Text style={{ color: '#303830', fontSize: 14, fontWeight: '700', marginBottom: 5 }}>Ações do contrato</Text><Text style={{ color: '#858B83', fontSize: 11, marginBottom: 14 }} numberOfLines={1}>{actionMenuCase?.title}</Text>{actionMenuCase && <><Pressable style={{ paddingVertical: 14 }} onPress={() => { const item = actionMenuCase; setActionMenuCase(null); startEditing(item); }}><Text style={{ color: '#343B34', fontSize: 13 }}>Editar contrato</Text></Pressable><Pressable style={{ paddingVertical: 14 }} onPress={() => confirmArchive(actionMenuCase)}><Text style={{ color: '#343B34', fontSize: 13 }}>Arquivar contrato</Text></Pressable><Pressable style={{ paddingVertical: 14 }} onPress={() => confirmDelete(actionMenuCase)}><Text style={{ color: '#B85E4E', fontSize: 13 }}>Excluir contrato</Text></Pressable></>}<Pressable style={{ paddingVertical: 14, borderTopWidth: 1, borderTopColor: '#ECEFEB', marginTop: 4 }} onPress={() => setActionMenuCase(null)}><Text style={{ color: '#777F76', fontSize: 13, textAlign: 'center', fontWeight: '600' }}>Cancelar</Text></Pressable></View></View></Modal>
    <SystemDialog
      visible={Boolean(paymentDateTarget) && (Platform.OS !== 'android' || !paymentDatePickerOpen)}
      title="Confirmar pagamento"
      message="A data de hoje será usada, a menos que você escolha outra."
      confirmLabel="Confirmar pagamento"
      disabled={mutationPending}
      onCancel={cancelPaymentDateSelection}
      onConfirm={() => { void confirmSelectedPaymentDate(); }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: choosePaymentDate }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 20, paddingVertical: 8, justifyContent: 'center' }}
        onPress={toggleChoosePaymentDate}>
        <View style={{ width: 22, height: 22, borderWidth: 1, borderColor: choosePaymentDate ? '#62896A' : '#A6AAA3', borderRadius: 5, backgroundColor: choosePaymentDate ? '#62896A' : '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
          {choosePaymentDate ? <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>✓</Text> : null}
        </View>
        <Text style={[s.settingsItem, { marginTop: 0 }]}>Escolher data do pagamento</Text>
      </Pressable>
      {choosePaymentDate && Platform.OS !== 'android' ? <PaymentDatePicker key={paymentDateTarget ? `${paymentDateTarget.caseId}-${paymentDateTarget.installmentNumber}` : 'closed'} value={new Date(`${paymentDate}T12:00:00`)} onChange={handlePaymentDateChange}/> : null}
      <Text style={[s.monthLabel, { textAlign: 'center', marginTop: 10, fontSize: 16 }]}>{new Date(`${choosePaymentDate ? paymentDate : localIsoDate()}T12:00:00`).toLocaleDateString('pt-BR')}</Text>
    </SystemDialog>
    <SystemDialog
      visible={Boolean(systemDialog)}
      title={systemDialog?.title ?? ''}
      message={systemDialog?.message}
      confirmLabel={systemDialog?.confirmLabel ?? 'Confirmar'}
      destructive={systemDialog?.destructive}
      onCancel={() => setSystemDialog(null)}
      onConfirm={confirmSystemDialog}
    />
    <SystemDialog
      visible={firstDuePickerOpen && Platform.OS !== 'android'}
      title="1º vencimento"
      message="Escolha a data da primeira parcela."
      confirmLabel="Aplicar data"
      onCancel={() => setFirstDuePickerOpen(false)}
      onConfirm={applyFirstDueDate}>
      <PaymentDatePicker value={draftFirstDueDate} onChange={handleFirstDueDateChange}/>
    </SystemDialog>
    <SystemDialog
      visible={receivedDatePickerOpen && Platform.OS !== 'android'}
      title="Dia do recebimento"
      message="Escolha a data em que o valor foi recebido."
      confirmLabel="Aplicar data"
      onCancel={() => setReceivedDatePickerOpen(false)}
      onConfirm={applyReceivedDate}>
      <PaymentDatePicker value={draftReceivedDate} maximumDate={new Date()} onChange={handleReceivedDateChange}/>
    </SystemDialog>
    {Platform.OS === 'android' && receivedDatePickerOpen ? <PaymentDatePicker value={draftReceivedDate} maximumDate={new Date()} onChange={chooseAndroidReceivedDate}/> : null}
    {Platform.OS === 'android' && firstDuePickerOpen ? <PaymentDatePicker value={draftFirstDueDate} onChange={chooseAndroidFirstDueDate}/> : null}
    {Platform.OS === 'android' && choosePaymentDate && paymentDatePickerOpen ? <PaymentDatePicker value={new Date(`${paymentDate}T12:00:00`)} onChange={handlePaymentDateChange}/> : null}
    <Modal visible={timePickerOpen && Platform.OS !== 'android'} transparent animationType="fade" onRequestClose={() => setTimePickerOpen(false)}><View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#0007', padding: 22 }}><Pressable accessibilityLabel="Fechar seletor de horário" style={StyleSheet.absoluteFill} onPress={() => setTimePickerOpen(false)}/><View style={{ backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20, zIndex: 1 }}><ToastViewport active={timePickerOpen} priority={40}/><Text style={s.modalTitle}>Horário dos lembretes</Text><Text style={s.muted}>Escolha quando deseja receber os avisos de vencimento.</Text>{timePickerOpen ? <ReminderTimePicker key={reminderTime} value={draftReminderDate} onChange={updateDraftReminderTime}/> : null}<View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}><Pressable onPress={() => setTimePickerOpen(false)}><Text style={s.modalCancel}>Cancelar</Text></Pressable><Pressable onPress={() => { void applyReminderTime(Platform.OS === 'ios' ? timeFromDate(draftReminderDate) : draftReminderTime); }}><Text style={s.modalSave}>Aplicar</Text></Pressable></View></View></View></Modal>
    {Platform.OS === 'android' && timePickerOpen ? <ReminderTimePicker value={draftReminderDate} onChange={chooseAndroidReminderTime}/> : null}
  </SafeAreaView>;
}

function BottomNavIcon({ tab, active }: { tab: Screen; active: boolean }) {
  const icon = tab === 'Ajustes' ? Gear1Outlined : tab === 'Pagamentos' ? Wallet1Outlined : tab === 'Contratos' ? FileMultipleOutlined : Home2Outlined;
  return <Lineicons icon={icon} size={23} color={active ? '#527D5D' : '#9CA39A'} strokeWidth={1.6}/>;
}

function Metric({ value, label, color }: { value: string; label: string; color: string }) { return <View style={s.metric}><Text style={[s.metricValue, { color }]}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>; }
function MonthPicker({ month, onChange }: { month: string; onChange: (month: string) => void }) { return <View style={s.monthPicker}><Pressable accessibilityLabel="Mês anterior" onPress={() => onChange(shiftMonth(month, -1))} style={s.monthArrow}><Text style={s.monthArrowText}>‹</Text></Pressable><Text style={s.monthLabel}>{new Date(`${month}-01T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</Text><Pressable accessibilityLabel="Próximo mês" onPress={() => onChange(shiftMonth(month, 1))} style={s.monthArrow}><Text style={s.monthArrowText}>›</Text></Pressable></View>; }
function SectionHeader({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) { return <View style={s.sectionHeader}><Text style={s.sectionTitle}>{title}</Text>{action && <Pressable onPress={onPress}><Text style={s.sectionAction}>{action} <Text style={s.chevron}>›</Text></Text></Pressable>}</View>; }
function Empty({ text }: { text: string }) { return <View style={s.empty}><Text style={s.emptyText}>{text}</Text></View>; }
function PaymentRow({ installment: p, onPress }: { installment: { number: number; amount: number; due: string; caseTitle: string; client: string }; onPress: () => void }) { return <Pressable style={s.paymentCard} onPress={onPress}><View style={[s.calendar, dueToday(p.due) && { backgroundColor: '#FFF4DE' }]}><Text style={[s.calendarMonth, dueToday(p.due) && s.dueTodayText]}>{monthShort(p.due)}</Text><Text style={[s.calendarDay, dueToday(p.due) && s.dueTodayText]}>{p.due.slice(8, 10)}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle} numberOfLines={1}>{p.caseTitle}</Text><Text style={s.rowSub}>{dueToday(p.due) ? `Vence hoje · Parcela ${p.number}` : `${p.client} · Parcela ${p.number}`}</Text></View><Text style={s.rowAmount}>{money(p.amount)}</Text></Pressable>; }
function CaseCard({ item, onPress }: { item: CaseFile; onPress: () => void }) { const progress = paidProgress(item); const status = statusFor(item); const next = item.installments.find((p) => !p.paidAt); return <Pressable style={s.caseCard} onPress={onPress}><View style={s.caseTop}><View style={{ flex: 1 }}><Text style={s.caseTitle} numberOfLines={1}>{item.title}</Text><Text style={s.rowSub}>{item.client}</Text></View><View style={[s.statusBadge, status === 'Com atraso' ? s.badgeLate : status === 'Vence hoje' ? s.badgeToday : status === 'Concluído' ? s.badgeDone : s.badgeOk]}><Text style={[s.statusText, status === 'Com atraso' ? s.statusLateText : status === 'Vence hoje' ? s.statusTodayText : status === 'Concluído' ? s.statusDoneText : s.statusOkText]}>{status}</Text></View></View><View style={s.caseStats}><Text style={s.caseProgressText}>{paidCount(item)} de {item.installments.length} parcelas</Text><Text style={s.caseValue}>{money(item.total)}</Text></View><View style={s.progressTrack}><View style={[s.progressFill, { width: `${progress}%` }]}/></View><Text style={s.caseNext}>{next ? dueToday(next.due) ? 'Vence hoje' : `Próximo vencimento · ${dateLabel(next.due)}` : 'Todas as parcelas foram pagas'}</Text></Pressable>; }
function Field(props: { label: string; value: string; onChangeText: (v: string) => void; placeholder: string; keyboardType?: 'default' | 'decimal-pad' | 'number-pad'; editable?: boolean; error?: string }) { return <View style={s.fieldWrap}><Text style={s.fieldLabel}>{props.label}</Text><TextInput value={props.value} onChangeText={props.onChangeText} placeholder={props.placeholder} placeholderTextColor="#A6AAA3" keyboardType={props.keyboardType ?? 'default'} editable={props.editable} accessibilityHint={props.error} style={[s.input, props.error && { borderColor: '#D84949' }, props.editable === false && { backgroundColor: '#F0F1EF', color: '#858B83' }]}/>{props.error ? <Text style={{ color: '#B85E4E', fontSize: 10, marginTop: 5 }}>{props.error}</Text> : null}</View>; }

const s = StyleSheet.create({
  dueTodayStatus: { backgroundColor: '#FFF4DE' }, dueTodayText: { color: '#A36B12' }, badgeToday: { backgroundColor: '#FFF4DE' }, statusTodayText: { color: '#A36B12' },
  safe: { flex: 1, backgroundColor: '#F7F8F6' }, content: { paddingHorizontal: 22, paddingTop: 10 }, topbar: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, eyebrow: { color: '#849087', fontSize: 9, letterSpacing: 2, fontWeight: '700' }, brand: { color: '#1C241E', fontSize: 24, fontWeight: '800', letterSpacing: -1 }, avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E5EEE7' }, avatarText: { color: '#54765E', fontSize: 12, fontWeight: '700' }, welcome: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, marginBottom: 18 }, greeting: { fontSize: 21, color: '#222720', fontWeight: '700', letterSpacing: -0.5 }, muted: { color: '#838981', fontSize: 12, marginTop: 5 }, datePill: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 20, backgroundColor: '#EFF1EE' }, dateText: { fontSize: 10, color: '#666E65',  }, heroCard: { borderRadius: 19, padding: 20, backgroundColor: '#202821', marginBottom: 13 }, heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }, heroLabel: { color: '#AFB9AF', fontSize: 9, letterSpacing: 1.1, fontWeight: '700' }, heroAmount: { color: '#FFFFFF', fontSize: 29, fontWeight: '700', letterSpacing: -1, marginTop: 8 }, heroIcon: { borderColor: '#4D5B4E', borderWidth: 1, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, heroIconText: { color: '#B7D8C1', fontSize: 19 }, heroDivider: { height: 1, backgroundColor: '#39433A', marginVertical: 15 }, heroBottom: { flexDirection: 'row', justifyContent: 'space-between' }, heroFoot: { color: '#B1B9B1', fontSize: 10 }, metricRow: { flexDirection: 'row', gap: 9, marginBottom: 18 }, metric: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 14, paddingVertical: 13, paddingHorizontal: 12, borderWidth: 1, borderColor: '#ECEFEB' }, metricValue: { fontSize: 19, fontWeight: '700' }, metricLabel: { fontSize: 9, color: '#858B82', marginTop: 5 }, alertCard: { backgroundColor: '#FAF1ED', borderColor: '#F1E1DA', borderWidth: 1, borderRadius: 13, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 }, alertDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#C77F67' }, alertTitle: { color: '#65473D', fontSize: 11, fontWeight: '700' }, alertCopy: { color: '#99766A', fontSize: 10, marginTop: 3 }, chevron: { color: '#A3A99F', fontSize: 20 }, sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 11 }, sectionTitle: { fontSize: 15, fontWeight: '700', color: '#272D27', letterSpacing: -0.2 }, sectionAction: { color: '#6D9E7B', fontSize: 10, fontWeight: '600' }, cardList: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#ECEFEB', overflow: 'hidden', marginBottom: 21 }, paymentCard: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, paddingVertical: 13, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#F0F2EF' }, calendar: { width: 38, height: 42, borderRadius: 10, backgroundColor: '#F1F5F1', alignItems: 'center', justifyContent: 'center' }, calendarMonth: { color: '#73907A', textTransform: 'uppercase', fontSize: 8, fontWeight: '700' }, calendarDay: { color: '#2D372F', fontSize: 15, fontWeight: '700', marginTop: 1 }, rowTitle: { fontSize: 11, color: '#303630', fontWeight: '600' }, rowSub: { fontSize: 9, color: '#92978F', marginTop: 4 }, rowAmount: { color: '#303630', fontWeight: '700', fontSize: 10 }, caseCard: { padding: 14, borderRadius: 15, borderWidth: 1, borderColor: '#ECEFEB', backgroundColor: '#FFFFFF', marginBottom: 10 }, caseTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, caseTitle: { color: '#2E342E', fontSize: 12, fontWeight: '700', marginBottom: 1 }, statusBadge: { borderRadius: 20, paddingHorizontal: 8, paddingVertical: 5 }, badgeOk: { backgroundColor: '#EDF5EF' }, badgeLate: { backgroundColor: '#FAEFEB' }, badgeDone: { backgroundColor: '#F0F1EF' }, statusText: { fontSize: 8, fontWeight: '700' }, statusOkText: { color: '#6B9975' }, statusLateText: { color: '#B97560' }, statusDoneText: { color: '#70776E' }, caseStats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, marginBottom: 7 }, caseProgressText: { color: '#737B72', fontSize: 9 }, caseValue: { color: '#313731', fontSize: 9, fontWeight: '700' }, progressTrack: { height: 4, borderRadius: 5, backgroundColor: '#EDF0EC', overflow: 'hidden' }, progressFill: { height: '100%', borderRadius: 5, backgroundColor: '#91C59D' }, caseNext: { color: '#92978F', fontSize: 9, marginTop: 8 }, primaryButton: { height: 50, borderRadius: 15, backgroundColor: '#202821', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 8 }, primaryText: { color: '#FFFFFF', fontWeight: '600', fontSize: 12 }, primaryPlus: { color: '#C2DDC9', fontSize: 19, lineHeight: 21 }, bottomNav: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingBottom: 21, paddingTop: 11, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#EBEEEA', flexDirection: 'row', justifyContent: 'space-around' }, navItem: { alignItems: 'center', minWidth: 55, gap: 4 }, navIconSlot: { width: 30, height: 30, alignItems: 'center', justifyContent: 'flex-end' }, navIcon: { color: '#9CA39A', fontSize: 22, width: 30, height: 30, lineHeight: 30, textAlign: 'center', textAlignVertical: 'center', includeFontPadding: false }, navLabel: { color: '#929990', fontSize: 8 }, navActive: { color: '#527D5D', fontWeight: '700' }, monthPicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#ECEFEB', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5, marginTop: 16, marginBottom: 15 }, monthArrow: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#F3F5F2' }, monthArrowText: { fontSize: 24, lineHeight: 26, color: '#607A65' }, monthLabel: { color: '#343B34', fontSize: 12, fontWeight: '600',  }, pageHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 7 }, pageTitle: { color: '#252C26', fontSize: 25, fontWeight: '700', letterSpacing: -0.7 }, smallAdd: { backgroundColor: '#202821', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 }, smallAddText: { color: '#FFF', fontSize: 10, fontWeight: '600' }, search: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9ECE8', borderRadius: 13, paddingHorizontal: 14, height: 44, marginTop: 18, marginBottom: 10, fontSize: 12, color: '#2B312B' }, chips: { gap: 7, paddingBottom: 14 }, chip: { backgroundColor: '#ECEFEB', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8 }, chipOn: { backgroundColor: '#263128' }, chipText: { color: '#767E75', fontSize: 9 }, chipTextOn: { color: '#FFF', fontWeight: '600' }, empty: { paddingVertical: 25, alignItems: 'center' }, emptyText: { fontSize: 11, color: '#969D94' }, paymentStatus: { width: 29, height: 29, borderRadius: 15, justifyContent: 'center', alignItems: 'center' }, paidStatus: { backgroundColor: '#E8F2EA' }, lateStatus: { backgroundColor: '#FAEDE8' }, pendingStatus: { backgroundColor: '#F0F1EF' }, paymentStatusText: { fontSize: 14, color: '#63896D', fontWeight: '700' }, settingsCard: { backgroundColor: '#FFF', padding: 16, borderRadius: 15, borderWidth: 1, borderColor: '#EBEEEA', marginTop: 14 }, settingsTitle: { fontSize: 11, fontWeight: '700', color: '#303830', marginBottom: 12 }, settingsItem: { color: '#555D54', fontSize: 11, marginTop: 7 }, settingsMuted: { color: '#969D94', fontSize: 10, marginTop: 5, lineHeight: 16 }, settingToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, toggle: { width: 38, height: 22, borderRadius: 11, backgroundColor: '#D9DDD8', padding: 2, justifyContent: 'center' }, toggleOn: { backgroundColor: '#8DBF99' }, toggleKnob: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFF' }, toggleKnobOn: { alignSelf: 'flex-end' }, secondaryButton: { borderWidth: 1, borderColor: '#E6E9E5', borderRadius: 13, height: 46, justifyContent: 'center', alignItems: 'center', marginTop: 17 }, secondaryText: { color: '#777F76', fontSize: 11, fontWeight: '600' }, modalSafe: { flex: 1, backgroundColor: '#F7F8F6' }, modalHead: { height: 55, paddingHorizontal: 19, borderBottomWidth: 1, borderColor: '#E9ECE8', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, modalCancel: { color: '#7F897F', fontSize: 11 }, modalTitle: { color: '#2B322C', fontWeight: '700', fontSize: 13 }, modalSave: { color: '#62896A', fontSize: 11, fontWeight: '700' }, form: { padding: 21, paddingBottom: 42 }, formIntro: { color: '#7D857C', fontSize: 11, lineHeight: 17, marginBottom: 16 }, fieldWrap: { flex: 1, marginBottom: 15 }, fieldLabel: { color: '#586057', fontSize: 10, fontWeight: '600', marginBottom: 7 }, input: { height: 46, backgroundColor: '#FFFFFF', borderColor: '#E8EBE7', borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, fontSize: 11, color: '#303730' }, formPair: { flexDirection: 'row', gap: 10 }, formNote: { backgroundColor: '#EDF4EE', borderRadius: 12, padding: 12, marginBottom: 16 }, formNoteText: { color: '#66836C', fontSize: 10, lineHeight: 15 }, detailHero: { backgroundColor: '#202821', borderRadius: 18, padding: 18, marginTop: 20, marginBottom: 21 }, detailNote: { color: '#858C83', fontSize: 10, marginBottom: 11 }, installmentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: '#EAEEEA' }, markText: { color: '#668F6D', fontSize: 9, fontWeight: '700', marginTop: 5 }, undoText: { color: '#9A8178', fontSize: 9, marginTop: 5 },
});
