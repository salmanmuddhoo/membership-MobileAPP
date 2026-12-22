import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '@/api';
import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { LockGate } from '@/auth/LockGate';
import { PushRegistration } from '@/push/PushRegistration';
import { BalanceVisibilityProvider } from '@/store/balances';
import { stackHeader } from '@/ui/header';
import { Opening } from '@/ui/Opening';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A refused request will be refused again; only a network blip is
      // worth a second try.
      retry: (count, error) =>
        count < 2 && error instanceof ApiError && error.code === 'network',
      staleTime: 30_000,
    },
  },
});

// The native splash (the emblem on paper-white) stays up until the opening
// has drawn the same picture beneath it, and the opening until the keychain
// has been read, so the app opens straight onto the lock or the home screen
// — never a blank frame and a spinner in between.
SplashScreen.preventAutoHideAsync().catch(() => undefined);
SplashScreen.setOptions({ duration: 200, fade: true });
const hideNativeSplash = () => {
  SplashScreen.hideAsync().catch(() => undefined);
};

// Balances, the card and personal details never reach a screenshot or a
// screen recording while someone is signed in (Android FLAG_SECURE; iOS
// hides the content). Mounted only with a session, so the welcome and
// sign-in screens stay capturable for support.
function ScreenGuard() {
  usePreventScreenCapture('signed-in');
  return null;
}

function GuardWhenSignedIn() {
  const { session } = useAuth();
  return session ? <ScreenGuard /> : null;
}

// Push notifications need a session to register against (docs/push-notifications.md).
// The web preview has no push, and expo-notifications throws there.
function PushWhenSignedIn() {
  const { session } = useAuth();
  return session && Platform.OS !== 'web' ? <PushRegistration /> : null;
}

function OpeningUntilReady() {
  const { ready } = useAuth();
  return <Opening ready={ready} onShown={hideNativeSplash} />;
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <BalanceVisibilityProvider>
            {/* Dark text on the light headers; the emerald screens (home,
                welcome) turn it white while they show. */}
            <StatusBar style="dark" />
            <Stack screenOptions={stackHeader}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="(auth)" options={{ headerShown: false }} />
              <Stack.Screen name="(member)" options={{ headerShown: false }} />
              <Stack.Screen name="(apply)" options={{ headerShown: false }} />
              <Stack.Screen name="account/[id]" options={{ title: 'Account' }} />
              <Stack.Screen
                name="dependent/[dependentId]/account/[accountId]"
                options={{ title: 'Account' }}
              />
              <Stack.Screen name="details-edit" options={{ title: 'My details' }} />
              <Stack.Screen name="transact/deposit" options={{ title: 'Deposit' }} />
              <Stack.Screen name="transact/withdrawal" options={{ title: 'Withdrawal' }} />
              <Stack.Screen name="transact/transfer" options={{ title: 'Transfer' }} />
            </Stack>
            <LockGate />
            <GuardWhenSignedIn />
            <PushWhenSignedIn />
            <OpeningUntilReady />
            </BalanceVisibilityProvider>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
