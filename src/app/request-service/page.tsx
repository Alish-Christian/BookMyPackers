'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';

export default function RequestServicePage() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(null);
    const form = event.currentTarget; const data = new FormData(form);
    try {
      const response = await fetch('/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: data.get('name'), mobile: data.get('mobile'), city: data.get('city'), serviceCode: data.get('serviceCode'), description: data.get('description') }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to submit your request.');
      setMessage({
        kind: 'success',
        text:
          result.status === 'allocated'
            ? `Your request is in. Assigned to providers: ${(result.providerCodes || []).map((code: number) => `P${code}`).join(', ') || 'eligible providers'}.`
            : `Your request is saved and waiting for allocation. ${result.reason || ''}`,
      });
      form.reset();
    } catch (error) { setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Unable to submit your request.' }); }
    finally { setBusy(false); }
  }
  return <main className="page-wrap"><header className="topbar"><Link className="brand" href="/">prowider<b>.</b></Link><Link className="navlink" href="/dashboard">Provider dashboard →</Link></header><div className="form-layout"><section className="intro"><span className="eyebrow">Customer enquiry</span><h1>Tell us what<br />you need.</h1><p>Share a few details and your request will be sent to eligible providers for your service.</p></section><form className="form-card" onSubmit={submit}><div className="field"><label htmlFor="name">Your name</label><input id="name" name="name" autoComplete="name" required maxLength={120} placeholder="e.g. Asha Patel" /></div><div className="field"><label htmlFor="mobile">Mobile number</label><input id="mobile" name="mobile" inputMode="numeric" autoComplete="tel-national" pattern="[0-9 +()-]{10,18}" required placeholder="10-digit number" /></div><div className="field"><label htmlFor="city">City</label><input id="city" name="city" autoComplete="address-level2" required maxLength={100} placeholder="Your city" /></div><div className="field"><label htmlFor="serviceCode">Service type</label><select id="serviceCode" name="serviceCode" required defaultValue=""><option value="" disabled>Select a service</option><option value="1">Service 1</option><option value="2">Service 2</option><option value="3">Service 3</option></select></div><div className="field"><label htmlFor="description">What do you need help with?</label><textarea id="description" name="description" required maxLength={2000} placeholder="Describe your requirement" /></div>{message && <p role="status" className={`message ${message.kind}`}>{message.text}</p>}<button className="button" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Submit request'} <span>→</span></button></form></div></main>;
}
