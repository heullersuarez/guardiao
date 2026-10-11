import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type * as ExpoNotifications from 'expo-notifications';
import { generateInstallments, isOverdue, rebuildFutureInstallments, type Installment } from '@/lib/finance';
import { loadContracts, saveContracts } from '@/lib/case-storage';
import { useSession } from '@/lib/auth-session';

type CaseFile = {
  id: string; title: string; client: string; courtNumber?: string; notes?: string;
  total: number; created: string; archived?: boolean; installments: Installment[];
};
type Screen = 'Ínicio' | 'Contratos' | 'Pagamentos' | 'Ajustes';

const today = new Date();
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
const outstanding = (item: CaseFile) => item.installments.filter((p) => !p.paidAt).reduce((sum, p) => sum + p.amount, 0);
const paidCount = (item: CaseFile) => item.installments.filter((p) => p.paidAt).length;
const statusFor = (item: CaseFile) => item.archived ? 'Arquivado' : item.installments.every((p) => p.paidAt) ? 'Concluído' : item.installments.some((p) => !p.paidAt && dayStart(p.due)) ? 'Com atraso' : 'Em dia';

export default function HomeScreen() {
  const { user, signOut } = useSession();
  const insets = useSafeAreaInsets();
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashOpacity] = useState(() => new Animated.Value(0));
  const [splashScale] = useState(() => new Animated.Value(0.9));
  const [cases, setCases] = useState<CaseFile[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [casesLoaded, setCasesLoaded] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [screen, setScreen] = useState<Screen>('Ínicio');
  const [greeting, setGreeting] = useState(getGreeting);
  const [selected, setSelected] = useState<CaseFile | null>(null);
  const [actionMenuCase, setActionMenuCase] = useState<CaseFile | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('Todos');
  const [paymentMonth, setPaymentMonth] = useState(() => localIsoDate().slice(0, 7));
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [total, setTotal] = useState('');
  const [count, setCount] = useState('');
  const [firstDue, setFirstDue] = useState(formatDateInput(dateAt(1).split('-').reverse().join('/')));
  const [number, setNumber] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    Animated.parallel([
      Animated.timing(splashOpacity, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.spring(splashScale, { toValue: 1, damping: 12, stiffness: 120, useNativeDriver: true }),
    ]).start();
    const timer = setTimeout(() => {
      Animated.timing(splashOpacity, { toValue: 0, duration: 400, useNativeDriver: true }).start(({ finished }) => {
        if (finished) setSplashVisible(false);
      });
    }, 2200);
    return () => clearTimeout(timer);
  }, [splashOpacity, splashScale]);

  useEffect(() => {
    const timer = setInterval(() => setGreeting(getGreeting()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (createOpen) return;
    const resetTimer = setTimeout(() => {
      setEditingId(null); setName(''); setClient(''); setTotal(''); setCount(''); setNumber(''); setNotes(''); setFirstDue(dateAt(1).split('-').reverse().join('/'));
    }, 0);
    return () => clearTimeout(resetTimer);
  }, [createOpen]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await loadContracts<CaseFile[]>();
        if (active) {
          setCases(saved ?? []);
          setCasesLoaded(true);
        }
      } catch (error) {
        console.warn('Não foi possível carregar os contratos da API.', error);
        if (active) Alert.alert('API indisponível', error instanceof Error ? error.message : 'Não foi possível carregar os contratos.');
      } finally {
        if (active) setStorageReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!storageReady || !casesLoaded) return;
    saveContracts(cases).catch((error) => {
      console.warn('Não foi possível salvar os contratos na API.', error);
      Alert.alert('Falha ao salvar', error instanceof Error ? error.message : 'As alterações não foram enviadas à API.');
    });
  }, [cases, storageReady, casesLoaded]);

  useEffect(() => {
    if (Platform.OS === 'web' || !storageReady || !canUseNotifications) return;
    let active = true;
    (async () => {
      const Notifications = await import('expo-notifications');
      Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }) });
      const previous = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(previous.map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)));
      if (!notificationsEnabled) return;
      const permission = await Notifications.getPermissionsAsync();
      const granted = permission.granted || (await Notifications.requestPermissionsAsync()).granted;
      if (!active || !granted) return;
      const todayIso = localIsoDate();
      const upcoming = cases.filter((item) => !item.archived).flatMap((item) => item.installments.filter((part) => !part.paidAt && part.due >= todayIso).map((part) => ({ item, part }))).slice(0, 60);
      await Promise.all(upcoming.map(({ item, part }) => {
        const at = new Date(`${part.due}T09:00:00`);
        if (at.getTime() <= Date.now()) return Promise.resolve();
        return Notifications.scheduleNotificationAsync({
          content: { title: `Parcela ${part.number} · ${item.client}`, body: `${item.title} — ${money(part.amount)} · vence ${dateLabel(part.due)}`, data: { caseId: item.id } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
        });
      }));
    })().catch((error) => console.warn('Não foi possível atualizar os lembretes.', error));
    return () => { active = false; };
  }, [cases, notificationsEnabled, storageReady]);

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
  const overdue = allInstallments.filter((p) => !p.paidAt && dayStart(p.due));
  const paymentMonthItems = allInstallments.filter((p) => p.due.slice(0, 7) === paymentMonth);
  const paymentMonthPending = paymentMonthItems.filter((p) => !p.paidAt);
  const paymentMonthOverdue = paymentMonthPending.filter((p) => dayStart(p.due));
  const paymentMonthPaid = paymentMonthItems.filter((p) => p.paidAt);
  const filteredCases = cases.filter((c) => filter === 'Arquivados' ? c.archived : !c.archived).filter((c) => `${c.title} ${c.client}`.toLowerCase().includes(query.toLowerCase())).filter((c) => ['Todos', 'Arquivados'].includes(filter) || (filter === 'Em atraso' ? statusFor(c) === 'Com atraso' : filter === 'Em dia' ? statusFor(c) === 'Em dia' : statusFor(c) === 'Concluído'));

  function createCase() {
    const cents = parseMoney(total);
    const parts = Number(count);
    const firstDueIso = dateInputToIso(firstDue);
    if (!name.trim() || !client.trim() || !Number.isFinite(cents) || cents < 1 || !Number.isInteger(parts) || parts < 1 || !firstDueIso) {
      Alert.alert('Confira os dados', 'Preencha contrato, cliente, valor, parcelas e vencimento inicial com dados válidos.'); return;
    }
    if (editingId) {
      const original = cases.find((item) => item.id === editingId);
      if (!original) return;
      let installments: Installment[];
      try { installments = rebuildFutureInstallments(original.installments, cents, parts, firstDueIso); }
      catch (error) { Alert.alert('Parcelas pagas preservadas', error instanceof Error ? error.message : 'Revise a quantidade de parcelas.'); return; }
      const updated: CaseFile = { ...original, title: name.trim(), client: client.trim(), total: cents, courtNumber: number.trim() || undefined, notes: notes.trim() || undefined, installments };
      const affectsSchedule = cents !== original.total || parts !== original.installments.length || firstDueIso !== (original.installments[0]?.due ?? firstDueIso);
      const save = () => { setCases((prev) => prev.map((item) => item.id === updated.id ? updated : item)); setSelected(updated); setCreateOpen(false); setEditingId(null); };
      if (affectsSchedule) Alert.alert('Confirmar alteração financeira?', 'As parcelas pendentes serão recalculadas. Pagamentos confirmados e suas datas ficarão preservados. Parcelas pendentes excedentes serão removidas.', [{ text: 'Cancelar', style: 'cancel' }, { text: 'Aplicar alterações', onPress: save }]);
      else save();
      return;
    }
    const record: CaseFile = { id: String(Date.now()), title: name.trim(), client: client.trim(), total: cents, courtNumber: number.trim() || undefined, notes: notes.trim() || undefined, created: localIsoDate(), installments: generateInstallments(cents, parts, firstDueIso) };
    setCases((prev) => [record, ...prev]); setCreateOpen(false); setSelected(record); setName(''); setClient(''); setTotal(''); setCount(''); setNumber(''); setNotes('');
  }
  function startEditing(item: CaseFile) {
    setSelected(null); setEditingId(item.id); setName(item.title); setClient(item.client); setTotal((item.total / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })); setCount(String(item.installments.length)); setFirstDue((item.installments[0]?.due ?? localIsoDate()).split('-').reverse().join('/')); setNumber(item.courtNumber ?? ''); setNotes(item.notes ?? ''); setCreateOpen(true);
  }
  function togglePaid(caseId: string, installmentNumber: number) {
    setCases((prev) => prev.map((c) => c.id !== caseId ? c : { ...c, installments: c.installments.map((p) => p.number !== installmentNumber ? p : { ...p, paidAt: p.paidAt ? undefined : localIsoDate() }) }));
    setSelected((prev) => prev?.id === caseId ? { ...prev, installments: prev.installments.map((p) => p.number !== installmentNumber ? p : { ...p, paidAt: p.paidAt ? undefined : localIsoDate() }) } : prev);
  }
  function archiveCase(item: CaseFile) {
    setActionMenuCase(item);
  }
  function confirmArchive(item: CaseFile) {
    setActionMenuCase(null);
    Alert.alert('Confirmar arquivamento?', 'O contrato sairá da lista principal e continuará disponível para consulta.', [{ text: 'Cancelar', style: 'cancel' }, { text: 'Arquivar', onPress: () => { setCases((prev) => prev.map((c) => c.id === item.id ? { ...c, archived: true } : c)); setSelected(null); } }]);
  }
  function confirmDelete(item: CaseFile) {
    setActionMenuCase(null);
    Alert.alert('Excluir contrato?', `“${item.title}” e todo o histórico de parcelas serão removidos. Esta ação não pode ser desfeita.`, [{ text: 'Cancelar', style: 'cancel' }, { text: 'Continuar', style: 'destructive', onPress: () => Alert.alert('Confirmação final', 'Tem certeza de que deseja excluir este contrato definitivamente?', [{ text: 'Manter contrato', style: 'cancel' }, { text: 'Excluir definitivamente', style: 'destructive', onPress: () => { setCases((prev) => prev.filter((c) => c.id !== item.id)); setSelected(null); } }]) }]);
  }

  const dueSoon = allInstallments.filter((p) => !p.paidAt && p.due >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 4);
  const tabs: Screen[] = ['Ínicio', 'Contratos', 'Pagamentos', 'Ajustes'];

  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}><StatusBar barStyle="dark-content" backgroundColor="#F7F8F6" />
    <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      {screen === 'Ínicio' && <>
        <View style={s.welcome}><View><Text style={s.greeting}>{greeting}, {user.name.split(' ')[0]}</Text><Text style={s.muted}>Aqui está seu resumo financeiro.</Text></View><View style={s.datePill}><Text style={s.dateText}>{new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</Text></View></View>
        <View style={s.heroCard}><View style={s.heroTop}><View><Text style={s.heroLabel}>PREVISTO PARA RECEBER ESSE MÊS</Text><Text style={s.heroAmount}>{money(dueThisMonth.reduce((a, p) => a + p.amount, 0))}</Text><Text style={s.heroFoot}>Recebido este mês: {money(paidThisMonth.reduce((sum, p) => sum + p.amount, 0))}</Text></View><View style={s.heroIcon}><Text style={s.heroIconText}>↗</Text></View></View><View style={s.heroDivider} /><View style={s.heroBottom}><Text style={s.heroFoot}>{dueThisMonth.length} parcelas neste mês</Text><Text style={s.heroFoot}>{cases.filter((c) => !c.archived).length} contratos ativos</Text></View></View>
        <View style={s.metricRow}><Metric value={String(overdue.length)} label="Em atraso" color="#C77F67"/><Metric value={String(paidThisMonth.length)} label="Pagas no mês" color="#5E9B78"/><Metric value={String(allInstallments.filter((p) => !p.paidAt).length)} label="Pendentes" color="#232820"/></View>
        {overdue.length > 0 && <Pressable style={s.alertCard} onPress={() => setScreen('Pagamentos')}><View style={s.alertDot}/><View style={{ flex: 1 }}><Text style={s.alertTitle}>Parcelas precisam de atenção</Text><Text style={s.alertCopy}>{overdue.length} vencida{overdue.length > 1 ? 's' : ''} ainda sem confirmação</Text></View><Text style={s.chevron}>›</Text></Pressable>}
        <SectionHeader title="Próximos pagamentos" action="Ver todos" onPress={() => setScreen('Pagamentos')} />
        <View style={s.cardList}>{dueSoon.map((p) => <PaymentRow key={`${p.caseId}-${p.number}`} installment={p} onPress={() => setSelected(cases.find((c) => c.id === p.caseId) ?? null)} />)}{dueSoon.length === 0 && <Empty text="Nenhum pagamento próximo."/>}</View>
        <Pressable style={s.primaryButton} onPress={() => setCreateOpen(true)}><Text style={s.primaryPlus}>＋</Text><Text style={s.primaryText}>Novo contrato</Text></Pressable>
      </>}
      {screen === 'Contratos' && <><View style={s.pageHeading}><Text style={s.pageTitle}>Contratos</Text><Pressable style={s.smallAdd} onPress={() => setCreateOpen(true)}><Text style={s.smallAddText}>＋ Novo</Text></Pressable></View><Text style={s.muted}>Acompanhe contratos e parcelas em um só lugar.</Text><TextInput value={query} onChangeText={setQuery} placeholder="Buscar contrato ou cliente" placeholderTextColor="#999E96" style={s.search}/><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{['Todos', 'Em dia', 'Em atraso', 'Concluído', 'Arquivados'].map((x) => <Pressable key={x} onPress={() => setFilter(x)} style={[s.chip, filter === x && s.chipOn]}><Text style={[s.chipText, filter === x && s.chipTextOn]}>{x}</Text></Pressable>)}</ScrollView>{filteredCases.map((item) => <CaseCard key={item.id} item={item} onPress={() => setSelected(item)} />)}{filteredCases.length === 0 && <Empty text="Nenhum contrato encontrado."/>}</>}
      {screen === 'Pagamentos' && <><Text style={s.pageTitle}>Pagamentos</Text><Text style={[s.muted, { marginBottom: 10 }]}>Confirme recebimentos e acompanhe vencimentos.</Text><MonthPicker month={paymentMonth} onChange={setPaymentMonth}/><View style={[s.metricRow, { marginTop: 6, padding: 2 }]}><Metric value={String(paymentMonthPending.length)} label="Pendentes" color="#232820"/><Metric value={String(paymentMonthOverdue.length)} label="Atrasados" color="#C77F67"/><Metric value={String(paymentMonthPaid.length)} label="Pagos" color="#5E9B78"/></View>{[...paymentMonthItems].sort((a, b) => a.due.localeCompare(b.due)).map((p) => <Pressable key={`${p.caseId}-${p.number}`} style={s.paymentCard} onPress={() => setSelected(cases.find((c) => c.id === p.caseId) ?? null)}><View style={[s.paymentStatus, p.paidAt ? s.paidStatus : dayStart(p.due) ? s.lateStatus : s.pendingStatus]}><Text style={s.paymentStatusText}>{p.paidAt ? '✓' : dayStart(p.due) ? '!' : '·'}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>{p.caseTitle}</Text><Text style={s.rowSub}>Parcela {p.number} · {dateLabel(p.due)}{p.paidAt ? ` · paga ${dateLabel(p.paidAt)}` : ''}</Text></View><Text style={s.rowAmount}>{money(p.amount)}</Text></Pressable>)}</>}
      {screen === 'Ajustes' && <><Text style={s.pageTitle}>Ajustes</Text><Text style={s.muted}>Preferências e conta</Text><View style={s.settingsCard}><Text style={s.settingsTitle}>Conta</Text><Text style={s.settingsItem}>{user.name}</Text><Text style={s.settingsMuted}>{user.email}</Text></View><View style={s.settingsCard}><Text style={s.settingsTitle}>Lembretes</Text><Pressable style={s.settingToggle} onPress={() => setNotificationsEnabled((value) => !value)}><View><Text style={s.settingsItem}>Notificações de vencimento</Text><Text style={s.settingsMuted}>No dia do vencimento · 06:00</Text></View><View style={[s.toggle, notificationsEnabled && s.toggleOn]}><View style={[s.toggleKnob, notificationsEnabled && s.toggleKnobOn]}/></View></Pressable></View><View style={s.settingsCard}><Text style={s.settingsTitle}>Privacidade</Text><Text style={s.settingsMuted}>Seus contratos são vinculados à sua conta e ficam isolados dos dados de outros usuários.</Text></View><Pressable style={s.secondaryButton} onPress={() => Alert.alert('Sair da conta?', 'Você precisará entrar novamente para acessar seus contratos.', [{ text: 'Cancelar', style: 'cancel' }, { text: 'Sair', style: 'destructive', onPress: () => { void signOut(); } }])}><Text style={s.secondaryText}>Sair da conta</Text></Pressable></>}
      <View style={{ height: 80 + insets.bottom }}/>
    </ScrollView>
    <View style={[s.bottomNav, { bottom: 0, paddingBottom: insets.bottom + 8, paddingLeft: Math.max(insets.left, 8), paddingRight: Math.max(insets.right, 8) }]}>{tabs.map((tab, i) => <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: screen === tab }} style={s.navItem} onPress={() => { setScreen(tab); setQuery(''); }}><View style={s.navIconSlot}><Text style={[s.navIcon, tab !== 'Pagamentos' && { fontSize: 26 }, tab === 'Pagamentos' && { transform: [{ translateY: 2 }] }, screen === tab && s.navActive]}>{['⌂', '▤', '$', '⚙'][i]}</Text></View><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[s.navLabel, screen === tab && s.navActive]}>{tab}</Text></Pressable>)}</View>
    <Modal visible={createOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setCreateOpen(false)}><SafeAreaView style={s.modalSafe}><View style={s.modalHead}><Pressable onPress={() => setCreateOpen(false)}><Text style={s.modalCancel}>Cancelar</Text></Pressable><Text style={s.modalTitle}>{editingId ? "Editar contrato" : "Novo contrato"}</Text><Pressable onPress={createCase}><Text style={s.modalSave}>Salvar</Text></Pressable></View><ScrollView contentContainerStyle={s.form}><Text style={s.formIntro}>Cadastre os dados do acordo para gerar as parcelas automaticamente.</Text><Field label="Nome do contrato" value={name} onChangeText={setName} placeholder="Digite o nome que descreve o contrato"/><Field label="Cliente" value={client} onChangeText={setClient} placeholder="Digite o nome completo do cliente"/><Field label="Valor total (R$)" value={total} onChangeText={(value) => setTotal(formatMoneyInput(value))} placeholder="00,00" keyboardType="decimal-pad" editable={!editingId}/><View style={s.formPair}><Field label="Quantidade de parcelas" value={count} onChangeText={setCount} placeholder="Total de parcelas" keyboardType="number-pad" editable={!editingId}/><Field label="1º vencimento (DD/MM/AAAA)" value={firstDue} onChangeText={(value) => setFirstDue(formatDateInput(value))} placeholder="Digite a data" editable={!editingId}/></View><Field label="Nº do contrato (opcional)" value={number} onChangeText={setNumber} placeholder="0000000-00.0000.0.00.0000"/><Field label="Observações (opcional)" value={notes} onChangeText={setNotes} placeholder="Anotações do acordo"/><Pressable style={s.primaryButton} onPress={createCase}><Text style={s.primaryText}>Salvar</Text></Pressable></ScrollView></SafeAreaView></Modal>
    <Modal visible={!!selected} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSelected(null)}>{selected && <SafeAreaView style={s.modalSafe}><View style={s.modalHead}><Pressable onPress={() => setSelected(null)}><Text style={s.modalCancel}>Fechar</Text></Pressable><Text style={s.modalTitle}>Detalhes</Text><Pressable onPress={() => archiveCase(selected)}><Text style={s.modalCancel}>•••</Text></Pressable></View><ScrollView contentContainerStyle={s.form}><Text style={s.pageTitle}>{selected.title}</Text><Text style={s.muted}>{selected.client}{selected.courtNumber ? ` · ${selected.courtNumber}` : ''}</Text><View style={s.detailHero}><Text style={s.heroLabel}>SALDO PENDENTE</Text><Text style={s.heroAmount}>{money(outstanding(selected))}</Text><Text style={s.heroFoot}>{paidCount(selected)} de {selected.installments.length} parcelas pagas · {statusFor(selected)}</Text><View style={[s.progressTrack, { marginVertical: 8 }] }><View style={[s.progressFill, { width: `${selected.installments.length ? paidCount(selected) / selected.installments.length * 100 : 0}%` }]}/></View></View><SectionHeader title="Parcelas"/><Text style={s.detailNote}>Total contratado {money(selected.total)} · cadastro {dateLabel(selected.created)}</Text>{selected.notes ? <Text style={s.detailNote}>{selected.notes}</Text> : null}{selected.installments.map((p) => { const late = !p.paidAt && dayStart(p.due); return <View key={p.number} style={s.installmentRow}><View style={[s.paymentStatus, p.paidAt ? s.paidStatus : late ? s.lateStatus : s.pendingStatus]}><Text style={s.paymentStatusText}>{p.paidAt ? '✓' : late ? '!' : '·'}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle}>Parcela {String(p.number).padStart(2, '0')}</Text><Text style={s.rowSub}>Vencimento {dateLabel(p.due)}{p.paidAt ? ` · paga ${dateLabel(p.paidAt)}` : late ? ' · atrasada' : ' · pendente'}</Text></View><View style={{ alignItems: 'flex-end' }}><Text style={s.rowAmount}>{money(p.amount)}</Text><Pressable onPress={() => Alert.alert(p.paidAt ? 'Desfazer confirmação?' : 'Confirmar pagamento?', p.paidAt ? 'A parcela voltará ao estado pendente ou atrasado.' : 'A data de hoje será registrada como data do pagamento.', [{ text: 'Cancelar', style: 'cancel' }, { text: p.paidAt ? 'Desfazer' : 'Confirmar', onPress: () => togglePaid(selected.id, p.number) }])}><Text style={p.paidAt ? s.undoText : s.markText}>{p.paidAt ? 'Desfazer' : 'Marcar paga'}</Text></Pressable></View></View>})}</ScrollView></SafeAreaView>}</Modal>
    <Modal visible={!!actionMenuCase} transparent animationType="fade" onRequestClose={() => setActionMenuCase(null)}><View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0006' }}><Pressable style={{ flex: 1 }} onPress={() => setActionMenuCase(null)}/><View style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 22, paddingTop: 22, paddingBottom: 30, borderTopLeftRadius: 22, borderTopRightRadius: 22 }}><Text style={{ color: '#303830', fontSize: 14, fontWeight: '700', marginBottom: 5 }}>Ações do contrato</Text><Text style={{ color: '#858B83', fontSize: 11, marginBottom: 14 }} numberOfLines={1}>{actionMenuCase?.title}</Text>{actionMenuCase && <><Pressable style={{ paddingVertical: 14 }} onPress={() => { const item = actionMenuCase; setActionMenuCase(null); startEditing(item); }}><Text style={{ color: '#343B34', fontSize: 13 }}>Editar contrato</Text></Pressable><Pressable style={{ paddingVertical: 14 }} onPress={() => confirmArchive(actionMenuCase)}><Text style={{ color: '#343B34', fontSize: 13 }}>Arquivar contrato</Text></Pressable><Pressable style={{ paddingVertical: 14 }} onPress={() => confirmDelete(actionMenuCase)}><Text style={{ color: '#B85E4E', fontSize: 13 }}>Excluir contrato</Text></Pressable></>}<Pressable style={{ paddingVertical: 14, borderTopWidth: 1, borderTopColor: '#ECEFEB', marginTop: 4 }} onPress={() => setActionMenuCase(null)}><Text style={{ color: '#777F76', fontSize: 13, textAlign: 'center', fontWeight: '600' }}>Cancelar</Text></Pressable></View></View></Modal>
    {splashVisible && <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 100, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F8F6', opacity: splashOpacity }}><Animated.View style={{ alignItems: 'center', transform: [{ scale: splashScale }] }}><Text style={{ color: '#849087', fontSize: 10, letterSpacing: 3, fontWeight: '700', marginBottom: 8 }}>GESTÃO JURÍDICA</Text><Text style={{ color: '#1C241E', fontSize: 42, fontWeight: '800', letterSpacing: -2 }}>guardião<Text style={{ color: '#8DBFA4' }}>.</Text></Text></Animated.View></Animated.View>}
  </SafeAreaView>;
}

function Metric({ value, label, color }: { value: string; label: string; color: string }) { return <View style={s.metric}><Text style={[s.metricValue, { color }]}>{value}</Text><Text style={s.metricLabel}>{label}</Text></View>; }
function MonthPicker({ month, onChange }: { month: string; onChange: (month: string) => void }) { return <View style={s.monthPicker}><Pressable accessibilityLabel="Mês anterior" onPress={() => onChange(shiftMonth(month, -1))} style={s.monthArrow}><Text style={s.monthArrowText}>‹</Text></Pressable><Text style={s.monthLabel}>{new Date(`${month}-01T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</Text><Pressable accessibilityLabel="Próximo mês" onPress={() => onChange(shiftMonth(month, 1))} style={s.monthArrow}><Text style={s.monthArrowText}>›</Text></Pressable></View>; }
function SectionHeader({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) { return <View style={s.sectionHeader}><Text style={s.sectionTitle}>{title}</Text>{action && <Pressable onPress={onPress}><Text style={s.sectionAction}>{action} <Text style={s.chevron}>›</Text></Text></Pressable>}</View>; }
function Empty({ text }: { text: string }) { return <View style={s.empty}><Text style={s.emptyText}>{text}</Text></View>; }
function PaymentRow({ installment: p, onPress }: { installment: { number: number; amount: number; due: string; caseTitle: string; client: string }; onPress: () => void }) { return <Pressable style={s.paymentCard} onPress={onPress}><View style={s.calendar}><Text style={s.calendarMonth}>{monthShort(p.due)}</Text><Text style={s.calendarDay}>{p.due.slice(8, 10)}</Text></View><View style={{ flex: 1 }}><Text style={s.rowTitle} numberOfLines={1}>{p.caseTitle}</Text><Text style={s.rowSub}>{p.client} · Parcela {p.number}</Text></View><Text style={s.rowAmount}>{money(p.amount)}</Text></Pressable>; }
function CaseCard({ item, onPress }: { item: CaseFile; onPress: () => void }) { const progress = item.installments.length ? paidCount(item) / item.installments.length * 100 : 0; const status = statusFor(item); const next = item.installments.find((p) => !p.paidAt); return <Pressable style={s.caseCard} onPress={onPress}><View style={s.caseTop}><View style={{ flex: 1 }}><Text style={s.caseTitle} numberOfLines={1}>{item.title}</Text><Text style={s.rowSub}>{item.client}</Text></View><View style={[s.statusBadge, status === 'Com atraso' ? s.badgeLate : status === 'Concluído' ? s.badgeDone : s.badgeOk]}><Text style={[s.statusText, status === 'Com atraso' ? s.statusLateText : status === 'Concluído' ? s.statusDoneText : s.statusOkText]}>{status}</Text></View></View><View style={s.caseStats}><Text style={s.caseProgressText}>{paidCount(item)} de {item.installments.length} parcelas</Text><Text style={s.caseValue}>{money(item.total)}</Text></View><View style={s.progressTrack}><View style={[s.progressFill, { width: `${progress}%` }]}/></View><Text style={s.caseNext}>{next ? `Próximo vencimento · ${dateLabel(next.due)}` : 'Todas as parcelas foram pagas'}</Text></Pressable>; }
function Field(props: { label: string; value: string; onChangeText: (v: string) => void; placeholder: string; keyboardType?: 'default' | 'decimal-pad' | 'number-pad'; editable?: boolean }) { return <View style={s.fieldWrap}><Text style={s.fieldLabel}>{props.label}</Text><TextInput value={props.value} onChangeText={props.onChangeText} placeholder={props.placeholder} placeholderTextColor="#A6AAA3" keyboardType={props.keyboardType ?? 'default'} editable={props.editable} style={[s.input, props.editable === false && { backgroundColor: '#F0F1EF', color: '#858B83' }]}/></View>; }

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F8F6' }, content: { paddingHorizontal: 22, paddingTop: 10 }, topbar: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, eyebrow: { color: '#849087', fontSize: 9, letterSpacing: 2, fontWeight: '700' }, brand: { color: '#1C241E', fontSize: 24, fontWeight: '800', letterSpacing: -1 }, avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E5EEE7' }, avatarText: { color: '#54765E', fontSize: 12, fontWeight: '700' }, welcome: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, marginBottom: 18 }, greeting: { fontSize: 21, color: '#222720', fontWeight: '700', letterSpacing: -0.5 }, muted: { color: '#838981', fontSize: 12, marginTop: 5 }, datePill: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 20, backgroundColor: '#EFF1EE' }, dateText: { fontSize: 10, color: '#666E65',  }, heroCard: { borderRadius: 19, padding: 20, backgroundColor: '#202821', marginBottom: 13 }, heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }, heroLabel: { color: '#AFB9AF', fontSize: 9, letterSpacing: 1.1, fontWeight: '700' }, heroAmount: { color: '#FFFFFF', fontSize: 29, fontWeight: '700', letterSpacing: -1, marginTop: 8 }, heroIcon: { borderColor: '#4D5B4E', borderWidth: 1, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' }, heroIconText: { color: '#B7D8C1', fontSize: 19 }, heroDivider: { height: 1, backgroundColor: '#39433A', marginVertical: 15 }, heroBottom: { flexDirection: 'row', justifyContent: 'space-between' }, heroFoot: { color: '#B1B9B1', fontSize: 10 }, metricRow: { flexDirection: 'row', gap: 9, marginBottom: 18 }, metric: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 14, paddingVertical: 13, paddingHorizontal: 12, borderWidth: 1, borderColor: '#ECEFEB' }, metricValue: { fontSize: 19, fontWeight: '700' }, metricLabel: { fontSize: 9, color: '#858B82', marginTop: 5 }, alertCard: { backgroundColor: '#FAF1ED', borderColor: '#F1E1DA', borderWidth: 1, borderRadius: 13, padding: 13, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 }, alertDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#C77F67' }, alertTitle: { color: '#65473D', fontSize: 11, fontWeight: '700' }, alertCopy: { color: '#99766A', fontSize: 10, marginTop: 3 }, chevron: { color: '#A3A99F', fontSize: 20 }, sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 11 }, sectionTitle: { fontSize: 15, fontWeight: '700', color: '#272D27', letterSpacing: -0.2 }, sectionAction: { color: '#6D9E7B', fontSize: 10, fontWeight: '600' }, cardList: { backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#ECEFEB', overflow: 'hidden', marginBottom: 21 }, paymentCard: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 13, paddingVertical: 13, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#F0F2EF' }, calendar: { width: 38, height: 42, borderRadius: 10, backgroundColor: '#F1F5F1', alignItems: 'center', justifyContent: 'center' }, calendarMonth: { color: '#73907A', textTransform: 'uppercase', fontSize: 8, fontWeight: '700' }, calendarDay: { color: '#2D372F', fontSize: 15, fontWeight: '700', marginTop: 1 }, rowTitle: { fontSize: 11, color: '#303630', fontWeight: '600' }, rowSub: { fontSize: 9, color: '#92978F', marginTop: 4 }, rowAmount: { color: '#303630', fontWeight: '700', fontSize: 10 }, caseCard: { padding: 14, borderRadius: 15, borderWidth: 1, borderColor: '#ECEFEB', backgroundColor: '#FFFFFF', marginBottom: 10 }, caseTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, caseTitle: { color: '#2E342E', fontSize: 12, fontWeight: '700', marginBottom: 1 }, statusBadge: { borderRadius: 20, paddingHorizontal: 8, paddingVertical: 5 }, badgeOk: { backgroundColor: '#EDF5EF' }, badgeLate: { backgroundColor: '#FAEFEB' }, badgeDone: { backgroundColor: '#F0F1EF' }, statusText: { fontSize: 8, fontWeight: '700' }, statusOkText: { color: '#6B9975' }, statusLateText: { color: '#B97560' }, statusDoneText: { color: '#70776E' }, caseStats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, marginBottom: 7 }, caseProgressText: { color: '#737B72', fontSize: 9 }, caseValue: { color: '#313731', fontSize: 9, fontWeight: '700' }, progressTrack: { height: 4, borderRadius: 5, backgroundColor: '#EDF0EC', overflow: 'hidden' }, progressFill: { height: '100%', borderRadius: 5, backgroundColor: '#91C59D' }, caseNext: { color: '#92978F', fontSize: 9, marginTop: 8 }, primaryButton: { height: 50, borderRadius: 15, backgroundColor: '#202821', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 8 }, primaryText: { color: '#FFFFFF', fontWeight: '600', fontSize: 12 }, primaryPlus: { color: '#C2DDC9', fontSize: 19, lineHeight: 21 }, bottomNav: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingBottom: 21, paddingTop: 11, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#EBEEEA', flexDirection: 'row', justifyContent: 'space-around' }, navItem: { alignItems: 'center', minWidth: 55, gap: 4 }, navIconSlot: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }, navIcon: { color: '#9CA39A', fontSize: 22, width: 30, height: 30, lineHeight: 30, textAlign: 'center', textAlignVertical: 'center', includeFontPadding: false }, navLabel: { color: '#929990', fontSize: 8 }, navActive: { color: '#527D5D', fontWeight: '700' }, monthPicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#ECEFEB', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5, marginTop: 16, marginBottom: 15 }, monthArrow: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#F3F5F2' }, monthArrowText: { fontSize: 24, lineHeight: 26, color: '#607A65' }, monthLabel: { color: '#343B34', fontSize: 12, fontWeight: '600',  }, pageHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 7 }, pageTitle: { color: '#252C26', fontSize: 25, fontWeight: '700', letterSpacing: -0.7 }, smallAdd: { backgroundColor: '#202821', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 }, smallAddText: { color: '#FFF', fontSize: 10, fontWeight: '600' }, search: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9ECE8', borderRadius: 13, paddingHorizontal: 14, height: 44, marginTop: 18, marginBottom: 10, fontSize: 12, color: '#2B312B' }, chips: { gap: 7, paddingBottom: 14 }, chip: { backgroundColor: '#ECEFEB', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8 }, chipOn: { backgroundColor: '#263128' }, chipText: { color: '#767E75', fontSize: 9 }, chipTextOn: { color: '#FFF', fontWeight: '600' }, empty: { paddingVertical: 25, alignItems: 'center' }, emptyText: { fontSize: 11, color: '#969D94' }, paymentStatus: { width: 29, height: 29, borderRadius: 15, justifyContent: 'center', alignItems: 'center' }, paidStatus: { backgroundColor: '#E8F2EA' }, lateStatus: { backgroundColor: '#FAEDE8' }, pendingStatus: { backgroundColor: '#F0F1EF' }, paymentStatusText: { fontSize: 14, color: '#63896D', fontWeight: '700' }, settingsCard: { backgroundColor: '#FFF', padding: 16, borderRadius: 15, borderWidth: 1, borderColor: '#EBEEEA', marginTop: 14 }, settingsTitle: { fontSize: 11, fontWeight: '700', color: '#303830', marginBottom: 12 }, settingsItem: { color: '#555D54', fontSize: 11, marginTop: 7 }, settingsMuted: { color: '#969D94', fontSize: 10, marginTop: 5, lineHeight: 16 }, settingToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, toggle: { width: 38, height: 22, borderRadius: 11, backgroundColor: '#D9DDD8', padding: 2, justifyContent: 'center' }, toggleOn: { backgroundColor: '#8DBF99' }, toggleKnob: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#FFF' }, toggleKnobOn: { alignSelf: 'flex-end' }, secondaryButton: { borderWidth: 1, borderColor: '#E6E9E5', borderRadius: 13, height: 46, justifyContent: 'center', alignItems: 'center', marginTop: 17 }, secondaryText: { color: '#777F76', fontSize: 11, fontWeight: '600' }, modalSafe: { flex: 1, backgroundColor: '#F7F8F6' }, modalHead: { height: 55, paddingHorizontal: 19, borderBottomWidth: 1, borderColor: '#E9ECE8', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, modalCancel: { color: '#7F897F', fontSize: 11 }, modalTitle: { color: '#2B322C', fontWeight: '700', fontSize: 13 }, modalSave: { color: '#62896A', fontSize: 11, fontWeight: '700' }, form: { padding: 21, paddingBottom: 42 }, formIntro: { color: '#7D857C', fontSize: 11, lineHeight: 17, marginBottom: 16 }, fieldWrap: { flex: 1, marginBottom: 15 }, fieldLabel: { color: '#586057', fontSize: 10, fontWeight: '600', marginBottom: 7 }, input: { height: 46, backgroundColor: '#FFFFFF', borderColor: '#E8EBE7', borderWidth: 1, borderRadius: 13, paddingHorizontal: 13, fontSize: 11, color: '#303730' }, formPair: { flexDirection: 'row', gap: 10 }, formNote: { backgroundColor: '#EDF4EE', borderRadius: 12, padding: 12, marginBottom: 16 }, formNoteText: { color: '#66836C', fontSize: 10, lineHeight: 15 }, detailHero: { backgroundColor: '#202821', borderRadius: 18, padding: 18, marginTop: 20, marginBottom: 21 }, detailNote: { color: '#858C83', fontSize: 10, marginBottom: 11 }, installmentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: '#EAEEEA' }, markText: { color: '#668F6D', fontSize: 9, fontWeight: '700', marginTop: 5 }, undoText: { color: '#9A8178', fontSize: 9, marginTop: 5 },
});
