// Verification: the code proves the person holds the mobile or the email
// the challenge went to. On success the session that comes back is the authentication
// from here on — for a member, this is the moment the phone is linked.
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { api, ApiError } from '@/api';
import type { OtpChallenge } from '@/api/types';
import { useAuth } from '@/auth/AuthContext';
import { asSentBy, whereItWent } from '@/lib/codes';
import { useStillWaiting, STILL_SENDING } from '@/hooks/useStillWaiting';
import { Banner, Body, Button, Screen, Spacer, TextField, Title } from '@/ui';

export default function Verify() {
  const router = useRouter();
  const { signIn } = useAuth();
  const params = useLocalSearchParams<{
    challengeId: string;
    sentTo?: string;
    sentBy?: string;
    purpose: 'link_member' | 'sign_up';
  }>();
  const [challengeId, setChallengeId] = useState(params.challengeId);
  const [sentTo, setSentTo] = useState<string | null>(params.sentTo || null);
  const [sentBy, setSentBy] = useState<OtpChallenge['sentBy']>(asSentBy(params.sentBy));
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(30);
  const [resending, setResending] = useState(false);
  const stillWaiting = useStillWaiting(resending);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(s => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function verify() {
    setError(null);
    setProblem(null);
    setBusy(true);
    try {
      const session = await api.verifyOtp(challengeId, code.trim());
      await signIn(session);
      if (params.purpose === 'sign_up') {
        router.replace('/(apply)');
      } else {
        router.replace('/(member)/home');
      }
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.details.code?.[0]) setError(e.details.code[0]);
        else if (e.code === 'not_found') {
          setProblem(`${e.message} Go back to start again.`);
        } else setProblem(e.userMessage);
      } else setProblem('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  // Nothing came: back to where the code was asked for, with the other way
  // of sending it chosen and everything typed still there.
  const otherWay = sentBy === 'email' ? 'phone' : 'email';
  function sendAnotherWay() {
    router.dismissTo({
      pathname: params.purpose === 'sign_up' ? '/(auth)/sign-up' : '/(auth)/link',
      params: { channel: otherWay, asked: String(Date.now()) },
    });
  }

  async function resend() {
    setProblem(null);
    setResending(true);
    try {
      const challenge = await api.resendOtp(challengeId);
      setChallengeId(challenge.challengeId);
      setSentTo(challenge.sentTo);
      setSentBy(challenge.sentBy);
      setResendIn(30);
    } catch (e) {
      setProblem(e instanceof ApiError ? e.userMessage : 'Could not resend. Try again.');
    } finally {
      setResending(false);
    }
  }

  return (
    <Screen>
      <Title>Enter the code</Title>
      <Body muted>{whereItWent(params.purpose, sentBy, sentTo)}</Body>
      <Spacer size="xl" />
      {problem ? <Banner tone="danger">{problem}</Banner> : null}
      <TextField
        label="6-digit code"
        value={code}
        onChangeText={v => setCode(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={6}
        error={error}
        autoFocus
        onSubmitEditing={verify}
        style={{ letterSpacing: 8, fontSize: 24, textAlign: 'center' }}
      />
      <Button title="Continue" onPress={verify} loading={busy} disabled={code.length !== 6} />
      <Spacer />
      <Button
        title={resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
        variant="ghost"
        onPress={resend}
        loading={resending}
        disabled={resendIn > 0}
      />
      {stillWaiting ? <Banner tone="info">{STILL_SENDING}</Banner> : null}
      {resendIn <= 0 && !resending ? (
        <Button
          title={otherWay === 'email' ? 'Send it by email instead' : 'Send it by WhatsApp instead'}
          variant="ghost"
          onPress={sendAnotherWay}
        />
      ) : null}
    </Screen>
  );
}

