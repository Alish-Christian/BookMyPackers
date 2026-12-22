'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Lead = {
  id: string;
  name: string;
  mobile: string;
  city: string;
  serviceCode: number;
  description: string;
  createdAt: string;
};

type Provider = {
  id: string;
  code: number;
  name: string;
  serviceCodes: number[];
  active: boolean;
  monthlyQuota: number;
  usedInCycle: number;
  remainingQuota: number;
  subscriptionStatus: string;
  totalLeads: number;
  totalMatching: number;
  page: number;
  pageSize: number;
  leads: Lead[];
};

export default function DashboardPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [search, setSearch] = useState('');
  const [service, setService] = useState('');
  const [page, setPage] = useState(1);
  const [updatedAt, setUpdatedAt] = useState('');
  const [error, setError] = useState('');
  const [subscribeMessage, setSubscribeMessage] = useState('');
  const [subscribingId, setSubscribingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ search, page: String(page), pageSize: '5' });
    if (service) params.set('service', service);
    try {
      const response = await fetch(`/api/dashboard?${params}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setProviders(data.providers);
      setUpdatedAt(data.updatedAt);
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Dashboard update failed.');
    }
  }, [search, service, page]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function subscribe(provider: Provider) {
    setSubscribingId(provider.id);
    setSubscribeMessage('');
    try {
      const response = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ providerId: provider.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Subscribe failed.');
      setSubscribeMessage(
        `Provider ${provider.code}: payment ${data.paymentId} is ${data.status}. Quota is unchanged until a successful webhook.`,
      );
      await load();
    } catch (failure) {
      setSubscribeMessage(failure instanceof Error ? failure.message : 'Subscribe failed.');
    } finally {
      setSubscribingId(null);
    }
  }

  const formatDate = (value: string) =>
    new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <main className="page-wrap">
      <header className="topbar">
        <Link className="brand" href="/">
          prowider<b>.</b>
        </Link>
        <div style={{ display: 'flex', gap: 16 }}>
          <Link className="navlink" href="/request-service">
            Request a service →
          </Link>
          <Link className="navlink" href="/test-tools">
            Test tools →
          </Link>
        </div>
      </header>
      <section className="dashboard-head">
        <div>
          <span className="eyebrow">Provider overview</span>
          <h1>Lead dashboard</h1>
          <p>Provider allocations, quota and recently received enquiries.</p>
        </div>
        <span className="live">
          <i />
          Live updates · every 3 seconds
        </span>
      </section>
      <div className="toolbar">
        <input
          aria-label="Search leads"
          placeholder="Search name, mobile, city or details"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Filter by service"
          value={service}
          onChange={(event) => {
            setService(event.target.value);
            setPage(1);
          }}
        >
          <option value="">All services</option>
          <option value="1">Service 1</option>
          <option value="2">Service 2</option>
          <option value="3">Service 3</option>
        </select>
      </div>
      {error && (
        <p role="alert" className="message error">
          {error}
        </p>
      )}
      {subscribeMessage && (
        <p role="status" className="message success">
          {subscribeMessage}
        </p>
      )}
      <section className="provider-grid">
        {providers.map((provider) => (
          <article className="provider-card" key={provider.id}>
            <div className="provider-title">
              <div>
                <h2>{provider.name}</h2>
                <p>{provider.serviceCodes.map((code) => `Service ${code}`).join(' · ')}</p>
              </div>
              <span className="status">{provider.active ? provider.subscriptionStatus : 'Inactive'}</span>
            </div>
            <div className="stats">
              <div className="stat">
                <strong>{provider.monthlyQuota}</strong>
                <span>Monthly quota</span>
              </div>
              <div className="stat">
                <strong>{provider.totalLeads}</strong>
                <span>All time leads</span>
              </div>
              <div className="stat">
                <strong>{provider.remainingQuota}</strong>
                <span>Remaining</span>
              </div>
            </div>
            <div>
              {provider.leads.length ? (
                provider.leads.map((lead) => (
                  <div className="lead-item" key={lead.id}>
                    <strong>
                      {lead.name} · {lead.city}
                    </strong>
                    <p>
                      {lead.mobile} · Service {lead.serviceCode}
                      <br />
                      {lead.description}
                    </p>
                    <small>{formatDate(lead.createdAt)}</small>
                  </div>
                ))
              ) : (
                <p className="empty">No matching leads on this page.</p>
              )}
            </div>
            <div className="pagination">
              <span>{provider.totalMatching} matching</span>
              <button disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                Previous
              </button>
              <span>
                Page {page} / {Math.max(1, Math.ceil(provider.totalMatching / provider.pageSize))}
              </span>
              <button
                disabled={page >= Math.ceil(provider.totalMatching / provider.pageSize)}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
            <button
              className="button"
              style={{ marginTop: 14, width: '100%' }}
              disabled={subscribingId === provider.id}
              onClick={() => void subscribe(provider)}
            >
              {subscribingId === provider.id ? 'Creating payment…' : 'Subscribe'}
            </button>
          </article>
        ))}
      </section>
      {!providers.length && !error && <p className="empty">Loading provider dashboard…</p>}
      {updatedAt && <p className="empty">Updated {formatDate(updatedAt)}</p>}
    </main>
  );
}
