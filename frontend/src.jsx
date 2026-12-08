import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import './style.css';

function App() {
  const [service, setService] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [dates, setDates] = useState({ start: '', end: '' });
  const [range, setRange] = useState({ start: '', end: '' });
  const [loading, setLoading] = useState(true);
  const invalidRange = dates.start && dates.end && dates.start > dates.end;
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setLoading(true);
    const params = new URLSearchParams({ service });
    if (range.start) params.set('start_date', range.start);
    if (range.end) params.set('end_date', range.end);
    fetch(`/api/dashboard?${params}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Dashboard request failed');
        return response.json();
      })
      .then(setData)
      .catch(error => { if (error.name !== 'AbortError') setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [service, range]);
  if (!data) return <main role="status">{error ? 'Could not load dashboard data. Reload the page to retry.' : 'Loading service telemetry…'}</main>;
  const summary = data.summary;
  const summaryPeriod = data.summary_start === data.summary_end
    ? `on ${data.summary_end}`
    : `from ${data.summary_start} through ${data.summary_end}`;
  const leadingService = data.breakdown[0];
  const totalErrors = summary.errors || 1;
  const metricCards = [
    ['Requests', summary.requests?.toLocaleString() ?? '—', 'Across reported services'],
    ['Errors', summary.errors?.toLocaleString() ?? '—', 'Across reported services'],
    ['Error rate', summary.error_rate == null ? '—' : summary.error_rate.toFixed(2) + '%', 'Errors ÷ requests'],
  ];
  return <main>
    <header><div><div className="eyebrow">OPERATIONS / SERVICE HEALTH</div><h1>Service overview</h1><p>Data available {data.available_start} through {data.available_end}</p></div><label>Service <select value={service} onChange={e => setService(e.target.value)}><option value="all">All services</option>{data.services.map(s => <option key={s}>{s}</option>)}</select></label></header>
    <form className="date-filter" aria-label="Date range" onSubmit={event => {
      event.preventDefault();
      if (!invalidRange) setRange({ ...dates });
    }}>
      <label>Start date <input type="date" min={data.available_start} max={data.available_end}
        value={dates.start} onChange={event => setDates({ ...dates, start: event.target.value })} /></label>
      <label>End date <input type="date" min={data.available_start} max={data.available_end}
        value={dates.end} onChange={event => setDates({ ...dates, end: event.target.value })} /></label>
      <button type="submit" disabled={Boolean(invalidRange)}>Apply dates</button>
      <button type="button" onClick={() => {
        setDates({ start: '', end: '' });
        setRange({ start: '', end: '' });
      }}>Reset dates</button>
      {invalidRange && <p role="alert">End date must be on or after start date.</p>}
    </form>
    {error ? <p role="alert">Could not load these results. Try applying the filters again.</p>
      : loading ? <p role="status">Loading results…</p> : <>
    <p className="summary-period">Summary {summaryPeriod}</p>
    <section className="cards">{metricCards.map(([label, value, caption]) => <article className="card" key={label}><div className="muted">{label}</div><strong>{value}</strong><small>{caption}</small></article>)}</section>
    {data.selected === 'all' && leadingService?.errors > 0 && <section className="insight"><div className="signal">!</div><div><b>{leadingService.service} had the most errors</b><p>{leadingService.errors.toLocaleString()} of {summary.errors?.toLocaleString() ?? '—'} errors ({(leadingService.errors / totalErrors * 100).toFixed(1)}%) {summaryPeriod}.</p></div><button onClick={() => setService(leadingService.service)}>Inspect {leadingService.service} <span>↗</span></button></section>}
    <section className="panel"><div className="panel-title"><div><h2>Error rate</h2><p>Daily errors as a share of requests</p></div><span className="legend"><i></i>{service === 'all' ? 'All services' : service}</span></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.trend} margin={{left: 0, right: 10, top: 12, bottom: 0}}><defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#35d3b4" stopOpacity={0.22}/><stop offset="100%" stopColor="#35d3b4" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#263344" vertical={false}/><XAxis dataKey="date" tickFormatter={v => v.slice(8)} stroke="#708197" tickLine={false} axisLine={false}/><YAxis stroke="#708197" tickLine={false} axisLine={false} tickFormatter={v => v.toFixed(1)+'%'} width={52}/><Tooltip contentStyle={{background:'#111c2b',border:'1px solid #304158',borderRadius:8}} formatter={(v, n) => [v == null ? 'No data' : `${v.toFixed(2)}%`, 'Error rate']} labelFormatter={(label, payload) => payload?.[0]?.payload?.reported < payload?.[0]?.payload?.expected ? `${label} · incomplete coverage` : label}/><Area dataKey="error_rate" type="monotone" stroke="#35d3b4" strokeWidth={2.5} fill="url(#shade)" connectNulls={false} dot={p => p.payload.error_rate != null && (data.trend.length === 1 || p.payload.reported < p.payload.expected) ? <circle cx={p.cx} cy={p.cy} r="4" fill="#111c2b" stroke={p.payload.reported < p.payload.expected ? "#f0a94b" : "#35d3b4"} strokeWidth="2"/> : null} activeDot={{r:5}}/></AreaChart></ResponsiveContainer></div>{data.trend.filter(day => day.reported < day.expected).map(day =>
      <p className="coverage" key={day.date}>
        {day.date} · {day.reported} of {day.expected} services reported.
        {' '}Missing: {day.missing_services.join(', ')}.
      </p>
    )}</section>
    <section className="panel table-panel"><div className="panel-title"><div><h2>Service breakdown</h2><p>Sorted by errors {summaryPeriod}</p></div><span className="table-note">{data.breakdown.length} services</span></div><div className="table-wrap"><table><thead><tr><th>Service</th><th>Requests</th><th>Errors</th><th>Error rate</th><th>Share of errors</th></tr></thead><tbody>{data.breakdown.map(row => <tr key={row.service}><td><button type="button" className="service-link" onClick={() => setService(row.service)}><span className="dot"></span>{row.service}</button></td><td>{row.requests?.toLocaleString() ?? '—'}</td><td>{row.errors?.toLocaleString() ?? '—'}</td><td>{row.error_rate == null ? '—' : row.error_rate.toFixed(2) + '%'}</td><td>{row.errors == null || !summary.errors ? '—' : <div className="share"><span><i style={{width: `${row.errors / totalErrors * 100}%`}}></i></span>{(row.errors / totalErrors * 100).toFixed(1)}%</div>}</td></tr>)}</tbody></table></div></section>
    <footer>Source: 30-day service usage sample <span>·</span> Select a service name to filter</footer>
    </>}
  </main>;
}

createRoot(document.getElementById('root')).render(<App/>);
