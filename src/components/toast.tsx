import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type ToastKind = 'success' | 'warning' | 'error';
type ToastOptions = { type: ToastKind; title: string; message?: string; duration?: number };
type ToastItem = ToastOptions & { id: number };
type ToastContextValue = {
  toast: ToastItem | null;
  activeHostId: string | null;
  showToast: (options: ToastOptions) => void;
  dismissToast: () => void;
  registerHost: (id: string, priority: number, active: boolean) => () => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [activeHostId, setActiveHostId] = useState<string | null>(null);
  const hosts = useRef(new Map<string, { priority: number; order: number; active: boolean }>());
  const nextToastId = useRef(0);
  const nextHostOrder = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const chooseHost = useCallback(() => {
    const activeHosts = [...hosts.current.entries()].filter(([, host]) => host.active);
    activeHosts.sort((a, b) => b[1].priority - a[1].priority || b[1].order - a[1].order);
    setActiveHostId(activeHosts[0]?.[0] ?? null);
  }, []);

  const registerHost = useCallback((id: string, priority: number, active: boolean) => {
    const current = hosts.current.get(id);
    hosts.current.set(id, { priority, active, order: current?.order ?? ++nextHostOrder.current });
    chooseHost();
    return () => {
      hosts.current.delete(id);
      chooseHost();
    };
  }, [chooseHost]);

  const dismissToast = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setToast(null);
  }, []);

  const showToast = useCallback((options: ToastOptions) => {
    if (timer.current) clearTimeout(timer.current);
    const id = ++nextToastId.current;
    setToast({ ...options, id });
    timer.current = setTimeout(() => {
      setToast((current) => current?.id === id ? null : current);
      timer.current = null;
    }, options.duration ?? 4000);
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const value = useMemo(() => ({ toast, activeHostId, showToast, dismissToast, registerHost }), [toast, activeHostId, showToast, dismissToast, registerHost]);
  return <ToastContext.Provider value={value}>
    {children}
    <ToastViewport priority={0} />
  </ToastContext.Provider>;
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast precisa estar dentro de ToastProvider.');
  return { showToast: context.showToast, dismissToast: context.dismissToast };
}

export function ToastViewport({ active = true, priority = 0 }: { active?: boolean; priority?: number }) {
  const context = useContext(ToastContext);
  const insets = useSafeAreaInsets();
  const generatedId = useId();
  const id = `toast-host-${generatedId}`;
  const registerHost = context?.registerHost;

  useEffect(() => {
    if (!registerHost) return;
    return registerHost(id, priority, active);
  }, [registerHost, id, priority, active]);

  if (!context?.toast || context.activeHostId !== id || !active) return null;
  const { toast, dismissToast } = context;
  const color = toast.type === 'success' ? '#28734B' : toast.type === 'warning' ? '#9A6416' : '#A33E36';
  const backgroundColor = toast.type === 'success' ? '#EAF5ED' : toast.type === 'warning' ? '#FFF5E2' : '#FDEDEA';
  const symbol = toast.type === 'success' ? '✓' : toast.type === 'warning' ? '!' : '×';

  return <View pointerEvents="box-none" style={[styles.layer, { paddingTop: insets.top + 8 }]}>
    <Pressable accessibilityRole="alert" accessibilityLiveRegion="polite" onPress={dismissToast} style={[styles.toast, { backgroundColor, borderColor: color }]}>
      <View style={[styles.icon, { backgroundColor: color }]}><Text style={styles.iconText}>{symbol}</Text></View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color }]}>{toast.title}</Text>
        {toast.message ? <Text style={styles.message}>{toast.message}</Text> : null}
      </View>
      <Text accessibilityLabel="Fechar aviso" style={[styles.close, { color }]}>×</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10000, elevation: 10000, alignItems: 'center', paddingHorizontal: 14 },
  toast: { width: '100%', maxWidth: 520, minHeight: 58, borderWidth: 1, borderRadius: 15, paddingVertical: 12, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 11, shadowColor: '#17251A', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.15, shadowRadius: 14, elevation: 12 },
  icon: { width: 25, height: 25, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  iconText: { color: '#FFFFFF', fontSize: 15, lineHeight: 18, fontWeight: '800' },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 13, fontWeight: '700' },
  message: { color: '#596158', fontSize: 11, lineHeight: 15 },
  close: { fontSize: 20, lineHeight: 22, paddingHorizontal: 2 },
});
