'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

type Result = { title: string; body: unknown };

export default function TestToolsPage() {
  const [password, setPassword] = useState('');
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [providerCode, setProviderCode] = useState(1);
  const [emailFailure, setEmailFailure] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch('/api/test-tools/session', { cache: 'no-store' });
        const data = await response.json();
        setAuthenticated(Boolean(data.authenticated));
      } catch {
        setAuthenticated(false);
      } finally {
        setCheckingSession(false);
      }
    })();
  }, []);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch('/api/test-tools/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (data === null) {
        setAuthenticated(false);
        setResult({
          title: 'Login failed',
          body: { error: `Server returned an invalid response (HTTP ${response.status}).` },
        });
        return;
      }
      setAuthenticated(response.ok);
      setResult({ title: response.ok ? 'Logged in' : 'Login failed', body: data });
      if (response.ok) setPassword('');
    } catch (error) {
      setResult({ title: 'Login failed', body: String(error) });
    } finally {
      setBusy(false);
    }
  }

  async function action(actionName: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    const controller = new AbortController();
    const longRunning = actionName === 'bulk10' || actionName === 'bulk20' || actionName === 'retry-allocations';
    const timer = window.setTimeout(() => controller.abort(), longRunning ? 90_000 : 30_000);
    try {
      const response = await fetch('/api/test-tools/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: actionName, ...extra }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (response.status === 401) setAuthenticated(false);
      setResult({ title: `${actionName} · HTTP ${response.status}`, body: data });
    } catch (error) {
      setResult({
        title: 'Request failed',
        body:
          error instanceof DOMException && error.name === 'AbortError'
            ? 'The server did not respond in time. Check the MongoDB connection and the terminal running npm run dev.'
            : String(error),
      });
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  }

  async function logout() {
    await fetch('/api/test-tools/logout', { method: 'POST' });
    setAuthenticated(false);
    setResult(null);
  }

  const paymentExtra = { providerCode };
  const button = (title: string, actionName: string, extra: Record<string, unknown> = {}) => (
    <button className="button" disabled={busy} onClick={() => void action(actionName, extra)}>
      {title}
    </button>
  );

  if (checkingSession) {
    return (
      <main className="page-wrap">
        <p className="empty">Checking admin session…</p>
      </main>
    );
  }

  return (
    <main className="page-wrap">
      <header className="topbar">
        <Link className="brand" href="/">
          prowider<b>.</b>
        </Link>
        <Link className="navlink" href="/dashboard">
          Provider dashboard →
        </Link>
      </header>
      <section className="dashboard-head">
        <div>
          <span className="eyebrow">Protected operations</span>
          <h1>Test tools</h1>
          <p>Simulate lead allocation, payment events and recovery actions.</p>
        </div>
        {authenticated && (
          <button className="text-link" onClick={() => void logout()}>
            Log out
          </button>
        )}
      </section>

      {!authenticated ? (
        <form className="form-card" onSubmit={login} style={{ maxWidth: 420 }}>
          <div className="field">
            <label htmlFor="password">Admin password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
              placeholder="admin123"
            />
          </div>
          <button className="button" disabled={busy}>
            Log in
          </button>
        </form>
      ) : (
        <>
          <section className="form-card" style={{ marginBottom: 18 }}>
            <span className="label">Lead generation</span>
            <div className="actions">
              {button('Generate 1 lead', 'lead')}
              {button('Generate 10 simultaneously', 'bulk10')}
              {button('Generate 20 simultaneously', 'bulk20')}
            </div>
          </section>

          <section className="form-card" style={{ marginBottom: 18 }}>
            <span className="label">Payments · Provider</span>
            <p className="navlink" style={{ marginTop: 8 }}>
              Subscribe on the dashboard first. Success/failed use that pending payment. Duplicate webhook replays the last successful event for the selected provider.
            </p>
            <div className="toolbar" style={{ marginTop: 14 }}>
              <select value={providerCode} onChange={(event) => setProviderCode(Number(event.target.value))}>
                {Array.from({ length: 8 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Provider {i + 1}
                  </option>
                ))}
              </select>
            </div>
            <div className="actions">
              {button('Successful payment', 'payment-success', paymentExtra)}
              {button('Failed payment', 'payment-failed', paymentExtra)}
              {button('Duplicate webhook', 'duplicate-webhook', paymentExtra)}
              {button('Invalid signature', 'invalid-signature', paymentExtra)}
            </div>
          </section>

          <section className="form-card" style={{ marginBottom: 18 }}>
            <span className="label">Inspection and recovery</span>
            <div className="actions">
              {button('View quotas', 'quotas')}
              {button('View pending leads', 'pending')}
              {button('Retry allocations', 'retry-allocations')}
              {button('Retry notifications', 'retry-notifications')}
            </div>
          </section>

          <section className="form-card" style={{ marginBottom: 18 }}>
            <span className="label">Provider and email controls</span>
            <div className="toolbar" style={{ marginTop: 14 }}>
              <select value={providerCode} onChange={(event) => setProviderCode(Number(event.target.value))}>
                {Array.from({ length: 8 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Provider {i + 1}
                  </option>
                ))}
              </select>
              <button className="button" disabled={busy} onClick={() => void action('toggle-provider', { providerCode, enabled: false })}>
                Set inactive
              </button>
              <button className="button" disabled={busy} onClick={() => void action('toggle-provider', { providerCode, enabled: true })}>
                Set active
              </button>
            </div>
            <label className="navlink">
              <input
                type="checkbox"
                checked={emailFailure}
                disabled={busy}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setEmailFailure(enabled);
                  void action('email-failure', { enabled });
                }}
              />{' '}
              Simulate email delivery failure
            </label>
          </section>

          <section className="form-card">
            <span className="label">Demo reset</span>
            <p className="navlink">Clears leads, assignments, notifications, payments, events, quotas and rotation cursors.</p>
            <button
              className="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Reset demo data? This clears all leads and payment records.')) {
                  void action('reset', { confirm: true }).then(() => setEmailFailure(false));
                }
              }}
            >
              Reset demo data
            </button>
          </section>
        </>
      )}

      {result && (
        <section className="form-card" style={{ marginTop: 18 }}>
          <strong>{result.title}</strong>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 }}>{JSON.stringify(result.body, null, 2)}</pre>
        </section>
      )}
    </main>
  );
}
