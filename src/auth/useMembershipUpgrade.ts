// An applicant whose application has been approved becomes the member it
// made at the session's next refresh (docs/member-api.md, "When the
// application is approved"). This asks for that refresh as soon as the app
// can tell: an approved application in their list, or a profile that
// already answers as a member. The list is looked at when the app opens,
// when it comes back to the front, and on every pull to refresh; so the
// member's accounts appear then, with no signing out and linking again.
//
// A server that has not linked the session yet answers as the applicant
// again, and nothing changes until the list is next fetched.
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useApplications, useMe } from '../hooks/queries';
import { useAuth } from './AuthContext';

export function useMembershipUpgrade() {
  const { session, refreshIdentity } = useAuth();
  const applications = useApplications();
  const me = useMe();
  const qc = useQueryClient();
  const router = useRouter();

  const isApplicant = session?.identity.kind === 'applicant';
  const approved = applications.data?.some(a => a.status === 'approved') ?? false;
  const profileMoved = !!me.data && me.data.kind !== 'applicant';
  // One refresh per fetch of what prompted it, never one per render.
  const seen = `${applications.dataUpdatedAt}:${me.dataUpdatedAt}`;
  const tried = useRef<string | null>(null);

  // Back to the front: look at the list again.
  const { refetch } = applications;
  useEffect(() => {
    if (!isApplicant) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') refetch();
    });
    return () => sub.remove();
  }, [isApplicant, refetch]);

  useEffect(() => {
    if (!isApplicant || !(approved || profileMoved) || tried.current === seen) return;
    tried.current = seen;
    refreshIdentity()
      .then(renewed => {
        if (!renewed || renewed.identity.kind === 'applicant') return;
        // Everything read as the applicant is stale: the profile, the
        // accounts, the requests. Home first, where the balance now is.
        qc.invalidateQueries();
        router.replace('/(member)/home');
      })
      // A network failure leaves the session as it was; the next fetch
      // tries again. A refusal has already signed the device out.
      .catch(() => undefined);
  }, [isApplicant, approved, profileMoved, seen, refreshIdentity, qc, router]);
}
