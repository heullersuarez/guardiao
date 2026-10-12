import type { ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ToastViewport } from '@/components/toast';

type Props = {
  visible: boolean;
  title: string;
  message?: string;
  children?: ReactNode;
  cancelLabel?: string;
  confirmLabel: string;
  destructive?: boolean;
  disabled?: boolean;
  priority?: number;
  onCancel: () => void;
  onConfirm: () => void;
};

export function SystemDialog({
  visible,
  title,
  message,
  children,
  cancelLabel = 'Cancelar',
  confirmLabel,
  destructive = false,
  disabled = false,
  priority = 50,
  onCancel,
  onConfirm,
}: Props) {
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
    <View style={styles.backdrop}>
      <Pressable accessibilityLabel="Fechar diálogo" style={StyleSheet.absoluteFill} onPress={onCancel}/>
      <View style={styles.card}>
        <ToastViewport active={visible} priority={priority}/>
        <Text style={styles.title}>{title}</Text>
        {message ? <Text style={styles.message}>{message}</Text> : null}
        {children}
        <View style={styles.actions}>
          <Pressable disabled={disabled} onPress={onCancel} style={styles.actionButton}>
            <Text style={styles.cancelText}>{cancelLabel}</Text>
          </Pressable>
          <Pressable disabled={disabled} onPress={onConfirm} style={[styles.actionButton, styles.confirmButton, destructive && styles.destructiveButton, disabled && styles.disabled]}>
            <Text style={[styles.confirmText, destructive && styles.destructiveText]}>{confirmLabel}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', backgroundColor: '#0007', padding: 22 },
  card: { width: '100%', maxWidth: 440, alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20, zIndex: 1 },
  title: { color: '#2B322C', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  message: { color: '#838981', fontSize: 12, lineHeight: 18, marginTop: 10, textAlign: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  actionButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12 },
  confirmButton: { backgroundColor: '#EDF4EE', borderRadius: 11 },
  destructiveButton: { backgroundColor: '#FDEDEA' },
  disabled: { opacity: 0.55 },
  cancelText: { color: '#7F897F', fontSize: 12 },
  confirmText: { color: '#62896A', fontSize: 12, fontWeight: '700' },
  destructiveText: { color: '#B85E4E' },
});
