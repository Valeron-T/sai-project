import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import './style.css';

function App() {
  const [service, setService] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    fetch(`/api/dashboard?service=${encodeURIComponent(service)}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Dashboard request failed');
        return response.json();
      })
      .then(setData)
      .catch(error => { if (error.name !== 'AbortError') setError(true); });
    return () => controller.abort();
  }, [service]);
  if (error) return <main role="alert">Could not load dashboard data. Reload the page to retry.</main>;
  if (!data) return <main className="loading">Loading service telemetry…</main>;
  const summary = data.summary;
  const leadingService = data.breakdown[0];
  const totalErrors = summary.errors || 1;
  const metricCards = [
    ['Requests', summary.requests?.toLocaleString() ?? '—', 'On ' + data.latest_date],
    ['Errors', summary.errors?.toLocaleString() ?? '—', 'Across reported services'],
    ['Error rate', summary.error_rate == null ? '—' : summary.error_rate.toFixed(2) + '%', 'Errors ÷ requests'],
  ];
  return <main>
    <header><div><div className="eyebrow">OPERATIONS / SERVICE HEALTH</div><h1>Service overview</h1><p>Daily usage and reliability · {data.latest_date}</p></div><label>Service <select value={service} onChange={e => setService(e.target.value)}><option value="all">All services</option>{data.services.map(s => <option key={s}>{s}</option>)}</select></label></header>
    
    <section className="cards">{metricCards.map(([label, value, caption]) => <article className="card" key={label}><div className="muted">{label}</div><strong>{value}</strong><small>{caption}</small></article>)}</section>
    {service === 'all' && leadingService?.errors > 0 && <section className="insight"><div className="signal">!</div><div><b>{leadingService.service} had the most errors</b><p>{leadingService.errors.toLocaleString()} of {summary.errors?.toLocaleString() ?? '—'} errors ({(leadingService.errors / totalErrors * 100).toFixed(1)}%) on {data.latest_date}.</p></div><button onClick={() => setService(leadingService.service)}>Inspect {leadingService.service} <span>↗</span></button></section>}
    <section className="panel"><div className="panel-title"><div><h2>Error rate</h2><p>Daily errors as a share of requests</p></div><span className="legend"><i></i>{service === 'all' ? 'All services' : service}</span></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.trend} margin={{left: 0, right: 10, top: 12, bottom: 0}}><defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#35d3b4" stopOpacity={0.22}/><stop offset="100%" stopColor="#35d3b4" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#263344" vertical={false}/><XAxis dataKey="date" tickFormatter={v => v.slice(8)} stroke="#708197" tickLine={false} axisLine={false}/><YAxis stroke="#708197" tickLine={false} axisLine={false} tickFormatter={v => v.toFixed(1)+'%'} width={52}/><Tooltip contentStyle={{background:'#111c2b',border:'1px solid #304158',borderRadius:8}} formatter={(v, n) => [v == null ? 'No data' : `${v.toFixed(2)}%`, 'Error rate']} labelFormatter={(label, payload) => payload?.[0]?.payload?.reported < payload?.[0]?.payload?.expected ? `${label} · incomplete coverage` : label}/><Area dataKey="error_rate" type="monotone" stroke="#35d3b4" strokeWidth={2.5} fill="url(#shade)" connectNulls={false} dot={p => p.payload.reported > 0 && p.payload.reported < p.payload.expected ? <circle cx={p.cx} cy={p.cy} r="4" fill="#111c2b" stroke="#f0a94b" strokeWidth="2"/> : null} activeDot={{r:5}}/></AreaChart></ResponsiveContainer></div>{data.trend.filter(day => day.reported < day.expected).map(day =>
      <p className="coverage" key={day.date}>
        {day.date} · {day.reported} of {day.expected} services reported.
        {' '}Missing: {day.missing_services.join(', ')}.
      </p>
    )}</section>
    <section className="panel table-panel"><div className="panel-title"><div><h2>Service breakdown</h2><p>Sorted by errors on {data.latest_date}</p></div><span className="table-note">{data.breakdown.length} services</span></div><div className="table-wrap"><table><thead><tr><th>Service</th><th>Requests</th><th>Errors</th><th>Error rate</th><th>Share of errors</th></tr></thead><tbody>{data.breakdown.map(row => <tr key={row.service}><td><button type="button" className="service-link" onClick={() => setService(row.service)}><span className="dot"></span>{row.service}</button></td><td>{row.requests?.toLocaleString() ?? '—'}</td><td>{row.errors?.toLocaleString() ?? '—'}</td><td>{row.error_rate == null ? '—' : row.error_rate.toFixed(2) + '%'}</td><td><div className="share"><span><i style={{width: `${row.errors / totalErrors * 100}%`}}></i></span>{(row.errors / totalErrors * 100).toFixed(1)}%</div></td></tr>)}</tbody></table></div></section>
    <footer>Source: 30-day service usage sample <span>·</span> Select a service name to filter</footer>
  </main>;
}

createRoot(document.getElementById('root')).render(<App/>);
