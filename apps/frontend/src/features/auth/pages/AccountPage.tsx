import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import {
  splitServerFieldErrors,
  summarizeServerError,
} from '../../../shared/api/server-field-errors';
import { getCurrentUser, login, logout, logoutAllSessions, register } from '../api/auth.api';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { ConnectedAppsPanel } from '../components/ConnectedAppsPanel';

const CREDENTIAL_FIELDS = ['fullName', 'email', 'password'] as const;

export function AccountPage() {
  const queryClient = useQueryClient();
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
    queryKey: ['auth-user'],
    queryFn: getCurrentUser,
    retry: false,
  });
  const signInMutation = useMutation({
    mutationFn: () =>
      mode === 'login' ? login(email, password) : register(fullName, email, password),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['auth-user'] });
      void navigate(destination);
    },
  });
  // Every sign-out path drops the cached server state: the session cookie it was
  // fetched with is gone.
  const endSession = (): void => {
    queryClient.clear();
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
      <div className="stack-lg">
        <section className="form-card stack-md">
          <h1>Account</h1>
          <p>
            Signed in as <strong>{userQuery.data.fullName}</strong> ({userQuery.data.email})
          </p>
          <p>Role: {userQuery.data.role}</p>
          {signOutMutation.isError && (
            <div className="error-panel">{signOutMutation.error.message}</div>
          )}
          {signOutEverywhereMutation.isError && (
            <div className="error-panel">{signOutEverywhereMutation.error.message}</div>
          )}
          <div className="card-actions">
            <button
              className="button button-secondary"
              disabled={signOutMutation.isPending}
              onClick={() => signOutMutation.mutate()}
            >
              Sign out
            </button>
            <button
              className="button button-secondary"
              disabled={signOutEverywhereMutation.isPending}
              onClick={() => signOutEverywhereMutation.mutate()}
            >
              Sign out everywhere
            </button>
          </div>
        </section>

        <section className="form-card">
          <ChangePasswordForm onChanged={endSession} />
        </section>

        <ConnectedAppsPanel />
      </div>
    );
  }

  return (
    <section className="form-card stack-md">
      <h1>{mode === 'login' ? 'Sign in' : 'Create an account'}</h1>
      <p className="muted">An account is required to book a car and manage your reservations.</p>
      <form
        className="stack-md"
        onSubmit={(event) => {
          event.preventDefault();
          signInMutation.mutate();
        }}
      >
        {mode === 'register' && (
          <label>
            Full name
            <input
              value={fullName}
              minLength={2}
              maxLength={120}
              required
              autoComplete="name"
              onChange={(event) => setFullName(event.target.value)}
            />
            <span className="field-error">{messageFor('fullName')}</span>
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
          <span className="field-error">{messageFor('email')}</span>
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            minLength={10}
            maxLength={128}
            required
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            onChange={(event) => setPassword(event.target.value)}
          />
          <span className="field-error">{messageFor('password')}</span>
        </label>
        {summary !== null && <div className="error-panel">{summary}</div>}
        <button type="submit" className="button button-primary" disabled={signInMutation.isPending}>
          {mode === 'login' ? 'Sign in' : 'Register'}
        </button>
      </form>
      <button
        type="button"
        className="button button-secondary"
        onClick={() => {
          setMode(mode === 'login' ? 'register' : 'login');
          signInMutation.reset();
        }}
      >
        {mode === 'login' ? 'Create new account' : 'Already have an account? Sign in'}
      </button>
    </section>
  );
}
