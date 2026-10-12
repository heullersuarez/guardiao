import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { makeRedirectUri, ResponseType } from 'expo-auth-session';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import Svg, { Path } from 'react-native-svg';
import { useToast } from '@/components/toast';
import { ApiError, authRequest, restoreSessionToken, setSessionToken } from './case-storage';

WebBrowser.maybeCompleteAuthSession();

type User = { id: string; name: string; email: string };
type SessionContextValue = { user: User; signOut: () => Promise<void> };
const SessionContext = createContext<SessionContextValue | null>(null);
export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession precisa estar dentro de AuthGate.');
  return value;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';
type RegistrationErrors = { name: boolean; email: boolean; password: boolean };
const getRegistrationErrors = (name: string, email: string, password: string): RegistrationErrors => ({
  name: name.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean).length < 2,
  email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()),
  password: password.length < 8,
});
const googleWebClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const googleAndroidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const googleConfigured = Platform.OS === 'android' ? Boolean(googleAndroidClientId) : Platform.OS === 'ios' ? Boolean(googleIosClientId) : Boolean(googleWebClientId);

export function AuthGate({ children }: { children: ReactNode }) {
  const { showToast } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [registrationAttempted, setRegistrationAttempted] = useState(false);
  const [loginErrors, setLoginErrors] = useState({ email: false, password: false });
  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: googleWebClientId || 'not-configured.apps.googleusercontent.com',
    androidClientId: googleAndroidClientId || googleWebClientId || 'not-configured.apps.googleusercontent.com',
    iosClientId: googleIosClientId || googleWebClientId || 'not-configured.apps.googleusercontent.com',
    redirectUri: makeRedirectUri({ native: 'com.heuller.guardiao:/oauthredirect' }),
    responseType: ResponseType.Code,
    shouldAutoExchangeCode: true,
    scopes: ['openid', 'profile', 'email'],
    selectAccount: true,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const saved = await restoreSessionToken();
        if (!saved) return;
        const result = await authRequest<{ user: User }>('/api/auth/me', undefined);
        if (active) setUser(result.user);
      } catch {
        await setSessionToken(null);
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const applyResetLink = (url: string | null) => {
      if (!url) return;
      try {
        const resetToken = new URL(url).searchParams.get('reset_token');
        if (resetToken) { setToken(resetToken); setMode('reset'); }
      } catch { /* Ignore links without a valid URL. */ }
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') applyResetLink(window.location.href);
    Linking.getInitialURL().then(applyResetLink).catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => applyResetLink(url));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const idToken = response?.type === 'success' ? response.authentication?.idToken || response.params.id_token : undefined;
    if (response?.type === 'error') {
      showToast({ type: 'error', title: 'Falha no login com Google', message: response.error?.message || 'Não foi possível concluir a autenticação.' });
      return;
    }
    if (!idToken) {
      if (response?.type === 'success') setTimeout(() => setBusy(false), 0);
      return;
    }
    authRequest<{ token: string; user: User }>('/api/auth/google', { idToken })
      .then(async (session) => {
        await setSessionToken(session.token);
        setUser(session.user);
        showToast({ type: 'success', title: 'Login realizado', message: `Bem-vindo, ${session.user.name.split(' ')[0]}!` });
      })
      .catch((error) => showToast({ type: 'error', title: 'Falha no login com Google', message: error instanceof Error ? error.message : 'Não foi possível entrar com Google.' }))
      .finally(() => setBusy(false));
  }, [response, showToast]);

  const signOut = useCallback(async () => {
    try {
      await setSessionToken(null);
      setUser(null);
      setPassword('');
      setMode('login');
      showToast({ type: 'success', title: 'Sessão encerrada' });
    } catch (error) {
      showToast({ type: 'error', title: 'Não foi possível sair', message: error instanceof Error ? error.message : 'Tente novamente.' });
    }
  }, [showToast]);
  const context = useMemo(() => user ? { user, signOut } : null, [user, signOut]);

  async function submit() {
    if (mode === 'login') setLoginErrors({ email: false, password: false });
    const normalizedName = name.trim().replace(/\s+/g, ' ');
    const normalizedEmail = email.trim();
    if (mode !== 'reset' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      showToast({ type: 'warning', title: 'Confira seu e-mail', message: 'Informe um endereço de e-mail válido.' });
      return;
    }
    if (mode === 'login' && !password) {
      showToast({ type: 'warning', title: 'Informe sua senha' });
      setLoginErrors({ email: false, password: true });
      return;
    }
    if (mode === 'register') {
      setRegistrationAttempted(true);
      const errors = getRegistrationErrors(name, email, password);
      if (errors.name) {
        showToast({ type: 'warning', title: 'Confira seu nome', message: 'Informe seu nome completo com pelo menos dois nomes.' });
        return;
      }
      if (errors.email) {
        showToast({ type: 'warning', title: 'Confira seu e-mail', message: 'Informe um endereço de e-mail válido.' });
        return;
      }
      if (errors.password) {
        showToast({ type: 'warning', title: 'Confira sua senha', message: 'A senha deve ter pelo menos 8 caracteres.' });
        return;
      }
    }
    if (mode === 'reset' && (!token.trim() || password.length < 8)) {
      showToast({ type: 'warning', title: 'Confira os dados', message: 'Informe um link válido e uma senha com pelo menos 8 caracteres.' });
      return;
    }

    setBusy(true);
    try {
      if (mode === 'forgot') {
        await authRequest<{ message: string }>('/api/auth/forgot-password', { email: normalizedEmail });
        showToast({ type: 'success', title: 'Solicitação enviada', message: 'Se houver uma conta com esse e-mail, enviaremos as instruções.' });
        return;
      }
      if (mode === 'reset') {
        await authRequest<{ message: string }>('/api/auth/reset-password', { token, password });
        showToast({ type: 'success', title: 'Senha alterada', message: 'Entre com sua nova senha.' });
        setMode('login'); setPassword('');
        return;
      }
      const path = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const result = await authRequest<{ token: string; user: User }>(path, {
        name: mode === 'register' ? normalizedName : name,
        email: normalizedEmail,
        password,
      });
      await setSessionToken(result.token);
      setUser(result.user);
      showToast({ type: 'success', title: mode === 'register' ? 'Conta criada' : 'Login realizado', message: `Bem-vindo, ${result.user.name.split(' ')[0]}!` });
    } catch (error) {
      showToast({ type: 'error', title: mode === 'login' ? 'Falha no login' : mode === 'register' ? 'Falha ao criar conta' : mode === 'forgot' ? 'Falha ao solicitar recuperação' : 'Falha ao redefinir senha', message: error instanceof Error ? error.message : 'Não foi possível concluir a solicitação.' });
      if (mode === 'login' && error instanceof ApiError) {
        if (error.status === 404) setLoginErrors({ email: true, password: false });
        if (error.status === 401) setLoginErrors({ email: false, password: true });
      }
    } finally { setBusy(false); }
  }

  async function startGoogleLogin() {
    if (!googleConfigured || !request || busy) return;
    setBusy(true);
    try {
      const result = await promptAsync();
      if (result.type !== 'success') {
        setBusy(false);
      }
    } catch (error) {
      showToast({ type: 'error', title: 'Falha no login com Google', message: error instanceof Error ? error.message : 'Não foi possível abrir o login.' });
      setBusy(false);
    }
  }

  if (loading) return <View style={styles.loading}><ActivityIndicator color="#557D63" /></View>;
  if (user && context) return <SessionContext.Provider value={context}>{children}</SessionContext.Provider>;

  const title = mode === 'register' ? 'Crie sua conta' : mode === 'forgot' ? 'Recuperar senha' : mode === 'reset' ? 'Nova senha' : 'Bem-vindo';
  const subtitle = mode === 'register' ? 'Organize seus contratos com segurança.' : mode === 'forgot' ? 'Enviaremos um link para seu e-mail.' : mode === 'reset' ? 'Defina uma nova senha para sua conta.' : 'Entre para gerenciar seus contratos.';
  const registrationErrors = getRegistrationErrors(name, email, password);
  const firstRegistrationError = registrationErrors.name ? 'name' : registrationErrors.email ? 'email' : registrationErrors.password ? 'password' : null;
  return <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <View style={styles.formContent}>
        <Text style={styles.title}>{title}</Text><Text style={styles.subtitle}>{subtitle}</Text>
        {(mode === 'login' || mode === 'register') && <>
          <Pressable disabled={!request || busy || !googleConfigured} style={[styles.google, !googleConfigured && styles.disabled]} onPress={startGoogleLogin}><View style={styles.googleContent}><GoogleMark/><Text style={styles.googleText}>{googleConfigured ? 'Continuar com Google' : 'Google · configure os client IDs'}</Text></View></Pressable>
          <View style={styles.divider}><View style={styles.line}/><Text style={styles.or}>ou</Text><View style={styles.line}/></View>
        </>}
        {mode === 'register' && <Field label="Nome completo" value={name} onChangeText={setName} error={registrationAttempted && firstRegistrationError === 'name'} autoCapitalize="words"/>}
        {mode !== 'reset' && <Field label="E-mail" value={email} onChangeText={(value) => { setEmail(value); setLoginErrors((current) => ({ ...current, email: false })); }} error={(mode === 'login' && loginErrors.email) || (registrationAttempted && firstRegistrationError === 'email')} keyboardType="email-address" autoCapitalize="none"/>}
        {mode === 'reset' && <Field label="Código do link de recuperação" value={token} onChangeText={setToken} autoCapitalize="none"/>}
        {(mode === 'login' || mode === 'register' || mode === 'reset') && <Field label="Senha" value={password} onChangeText={(value) => { setPassword(value); setLoginErrors((current) => ({ ...current, password: false })); }} error={(mode === 'login' && loginErrors.password) || (mode === 'register' && registrationAttempted && firstRegistrationError === 'password')} secureTextEntry/>}
        <Pressable disabled={busy} style={[styles.primary, busy && styles.disabled]} onPress={submit}>
          {busy ? <ActivityIndicator color="#FFF"/> : <Text style={styles.primaryText}>{mode === 'register' ? 'Criar conta' : mode === 'forgot' ? 'Enviar link' : mode === 'reset' ? 'Salvar nova senha' : 'Entrar'}</Text>}
        </Pressable>
        <View style={styles.footerRow}><Text style={styles.footerText}>{mode === 'login' ? 'Ainda não tem conta?' : mode === 'register' ? 'Já tem uma conta?' : 'Lembrou a senha?'}</Text><Pressable onPress={() => { setRegistrationAttempted(false); setMode(mode === 'register' || mode === 'forgot' || mode === 'reset' ? 'login' : 'register'); }}><Text style={styles.link}> {mode === 'login' ? 'Cadastre-se' : 'Entrar'}</Text></Pressable></View>
        </View>
      </View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

function Field({ label, error, ...props }: { label: string; error?: boolean } & React.ComponentProps<typeof TextInput>) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput {...props} style={[styles.input, error && styles.inputError]} placeholderTextColor="#A0A79F" autoCorrect={false}/></View>;
}

function GoogleMark() {
  return <Svg width={18} height={18} viewBox="0 0 48 48" accessibilityLabel="Google">
    <Path fill="#4285F4" d="M48 24.55c0-1.57-.14-3.09-.4-4.55H24v9.02h13.45c-.58 2.96-2.29 5.47-4.84 7.16l7.82 6.07C44.99 37.83 48 31.7 48 24.55z"/>
    <Path fill="#34A853" d="M24 48c6.48 0 11.92-2.15 15.9-5.75l-7.82-6.07c-2.17 1.45-4.94 2.3-8.08 2.3-6.22 0-11.49-4.2-13.38-9.85l-8.08 6.26C6.5 42.44 14.62 48 24 48z"/>
    <Path fill="#FBBC05" d="M10.62 28.63a14.4 14.4 0 0 1 0-9.26l-8.08-6.26a24 24 0 0 0 0 21.78l8.08-6.26z"/>
    <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.5 5.56 2.54 13.11l8.08 6.26C12.51 13.7 17.78 9.5 24 9.5z"/>
  </Svg>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  screen: { flex: 1, backgroundColor: '#FFFFFF' }, scroll: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 40, paddingBottom: 22 },
  card: { width: '100%', maxWidth: 440, flex: 1, alignSelf: 'center', backgroundColor: '#FFF', padding: 2 }, formContent: { flex: 1, justifyContent: 'center' },
  title: { color: '#252C25', fontSize: 23, fontWeight: '700', marginTop: 28 }, subtitle: { color: '#858B83', fontSize: 13, marginTop: 6, marginBottom: 22 },
  field: { marginBottom: 14 }, label: { fontSize: 12, fontWeight: '600', color: '#50584F', marginBottom: 7 }, input: { height: 49, borderWidth: 1, borderColor: '#E2E7E1', borderRadius: 11, paddingHorizontal: 13, color: '#252C25', fontSize: 14, backgroundColor: '#FCFDFC' }, inputError: { borderColor: '#D84949' },
  primary: { height: 50, backgroundColor: '#365C43', borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 5 }, disabled: { opacity: 0.65 }, primaryText: { color: '#FFF', fontSize: 14, fontWeight: '700' },
  message: { color: '#9D4F42', fontSize: 12, lineHeight: 17, marginBottom: 12 }, divider: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 19 }, line: { height: 1, flex: 1, backgroundColor: '#E9ECE8' }, or: { color: '#929990', fontSize: 12 },
  google: { height: 48, borderWidth: 1, borderColor: '#E1E5E0', borderRadius: 11, alignItems: 'center', justifyContent: 'center' }, googleContent: { flexDirection: 'row', alignItems: 'center', gap: 9 }, googleText: { color: '#333A33', fontSize: 13, fontWeight: '600' },
  linkButton: { alignSelf: 'flex-end', paddingVertical: 14 }, link: { color: '#456B50', fontSize: 12, fontWeight: '700' }, footerRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 18 }, footerText: { color: '#858B83', fontSize: 12 },
});
