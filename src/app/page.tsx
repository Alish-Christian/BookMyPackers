import Link from 'next/link';

export default function Home() {
  return <main className="landing"><span className="eyebrow">Prowider lead network</span><h1>Good enquiries,<br /><em>right providers.</em></h1><p>Send a service request and we’ll distribute it to eligible providers.</p><div className="actions"><Link className="button" href="/request-service">Request a service <span>↗</span></Link><Link className="text-link" href="/dashboard">View provider dashboard →</Link></div><div className="landing-note">Service requests are routed according to provider availability and monthly quota.</div></main>;
}
