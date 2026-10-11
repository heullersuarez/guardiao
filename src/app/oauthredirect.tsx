import { Redirect } from 'expo-router';

// The OAuth callback is consumed by expo-auth-session. This route prevents
// Expo Router from treating the callback URL as an unknown screen.
export default function OAuthRedirectScreen() {
  return <Redirect href="/" />;
}
