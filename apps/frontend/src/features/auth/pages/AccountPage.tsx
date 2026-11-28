import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { getCurrentUser, login, logout, logoutAllSessions, register } from '../api/auth.api';
import { announceSessionChange } from '../../../shared/auth/session-sync';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { ConnectedAppsPanel } from '../components/ConnectedAppsPanel';

const CREDENTIAL_FIELDS = ['fullName', 'email', 'password'] as const;

export function AccountPage() {
  const tr = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = params.get('redirect');
  const destination =
    redirect?.startsWith('/') && !redirect.startsWith('//') ? redirect : '/reservations';
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const userQuery = useQuery({
    queryKey: [queryKeys.authUser],
    queryFn: getCurrentUser,
    retry: false,
  });
  const signInMutation = useMutation({
    mutationFn: () =>
      mode === 'login' ? login(email, password) : register(fullName, email, password),
    onSuccess: () => {
      announceSessionChange();
      void navigate(destination);
    },
  });
  // Every sign-out path ends the session the cached data was fetched with, so the
  // other tabs have to drop it too.
  const endSession = (): void => {
    announceSessionChange();
    void navigate('/');
  };

  const signOutMutation = useMutation({ mutationFn: logout, onSuccess: endSession });
  const signOutEverywhereMutation = useMutation({
    mutationFn: logoutAllSessions,
    onSuccess: endSession,
  });

  // Derived during render: no effect needed to mirror the latest failure.
  const serverErrors = splitServerFieldErrors(signInMutation.error, CREDENTIAL_FIELDS);
  const summary = summarizeServerError(signInMutation.error, serverErrors);
  const messageFor = (field: (typeof CREDENTIAL_FIELDS)[number]): string | undefined =>
    serverErrors.fields.find((candidate) => candidate.name === field)?.message;

  if (userQuery.data !== undefined) {
    return (
      <div className="wa-stack wa-gap-xl">
        <wa-card>
          <div className="wa-stack wa-gap-m">
            <div className="wa-cluster wa-gap-m">
              <wa-avatar label={userQuery.data.fullName}>
                <wa-icon slot="icon" name="user"></wa-icon>
              </wa-avatar>
              <div>
                <h1>{tr('Account')}</h1>
                <p className="muted">
                  <strong>{userQuery.data.fullName}</strong> · {userQuery.data.email}
                </p>
              </div>
              <wa-tag variant="brand" appearance="filled" pill>
                {tr(userQuery.data.role)}
              </wa-tag>
            </div>
            {signOutMutation.isError && <ErrorPanel error={signOutMutation.error} />}
            {signOutEverywhereMutation.isError && (
              <ErrorPanel error={signOutEverywhereMutation.error} />
            )}
            <div className="wa-cluster wa-gap-s">
              <button
                className="wa-neutral wa-outlined"
                disabled={signOutMutation.isPending}
                onClick={() => signOutMutation.mutate()}
              >
                <wa-icon name="right-from-bracket"></wa-icon>
                <span>{tr('Sign out')}</span>
              </button>
              <button
                className="wa-neutral wa-outlined"
                disabled={signOutEverywhereMutation.isPending}
                onClick={() => signOutEverywhereMutation.mutate()}
              >
                <wa-icon name="power-off"></wa-icon>
                <span>{tr('Sign out everywhere')}</span>
              </button>
            </div>
          </div>
        </wa-card>

        <ChangePasswordForm onChanged={endSession} />

        <ConnectedAppsPanel />
      </div>
    );
  }

  return (
    <div className="auth-layout">
      <section className="auth-visual">
        <h2>{tr('Your next journey starts here.')}</h2>
        <p>{tr('Everything in one place')}</p>
      </section>
      <wa-card className="auth-card">
        <div slot="header">
          <h1>{tr(mode === 'login' ? 'Sign in' : 'Create an account')}</h1>
          <p className="muted">
            {tr('An account is required to book a car and manage your reservations.')}
          </p>
        </div>
        <form
          noValidate
          className="wa-stack wa-gap-m"
          onSubmit={(event) => {
            event.preventDefault();
            signInMutation.mutate();
          }}
        >
          {mode === 'register' && (
            <label>
              {tr('Full name')}
              <input
                value={fullName}
                minLength={2}
                maxLength={120}
                required
                autoComplete="name"
                onChange={(event) => setFullName(event.target.value)}
              />
              <span className="field-error">{tr(messageFor('fullName') ?? '')}</span>
            </label>
          )}
          <label>
            E-mail
            <input
              type="email"
              value={email}
              required
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
            />
            <span className="field-error">{tr(messageFor('email') ?? '')}</span>
          </label>
          <label>
            {tr('Password')}
            <input
              type="password"
              value={password}
              minLength={10}
              maxLength={128}
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              onChange={(event) => setPassword(event.target.value)}
            />
            <span className="field-error">{tr(messageFor('password') ?? '')}</span>
          </label>
          {summary !== null && (
            <wa-callout variant="danger" role="alert">
              <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
              {summary}
            </wa-callout>
          )}
          <button type="submit" className="wa-brand wa-accent" disabled={signInMutation.isPending}>
            <wa-icon name="right-to-bracket"></wa-icon>
            <span>{tr(mode === 'login' ? 'Sign in' : 'Register')}</span>
          </button>
        </form>
        <button
          slot="footer"
          type="button"
          className="wa-neutral wa-plain"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            signInMutation.reset();
          }}
        >
          {tr(mode === 'login' ? 'Create new account' : 'Already have an account? Sign in')}
        </button>
      </wa-card>
    </div>
  );
}
