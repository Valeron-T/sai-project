import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import './style.css';

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const percent = (value) => value.toFixed(2) + '%';
const formatCount = (value) => (value == null ? '—' : number.format(value));
const formatRate = (value) => (value == null ? '—' : percent(value));
const emptyDates = { start: '', end: '' };
const requestTimeoutMs = 12_000;

function TrendChart({
  days,
  field,
  title,
  caption,
  format,
  formatAxis = format,
  showCoverage = false,
}) {
  return (
    <section className="panel">
      <div className="panel-title">
        <div>
          <h2>{title}</h2>
          <p>{caption}</p>
        </div>
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={days}
            margin={{ left: 0, right: 10, top: 12, bottom: 0 }}
          >
            <defs>
              <linearGradient id={`shade-${field}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#35d3b4" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#35d3b4" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#263344" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(value) => value.slice(5)}
              stroke="#8492a5"
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              stroke="#8492a5"
              width={68}
              tickFormatter={formatAxis}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                background: '#111c2b',
                border: '1px solid #304158',
                borderRadius: 8,
              }}
              formatter={(value) => [format(value), title]}
            />
            <Area
              dataKey={field}
              stroke="#35d3b4"
              strokeWidth={2.5}
              fill={`url(#shade-${field})`}
              connectNulls={false}
              isAnimationActive={false}
              dot={({ cx, cy, payload }) => {
                const partial = payload.reported < payload.expected;
                if (payload[field] == null || (days.length > 1 && !partial))
                  return null;
                return (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={4}
                    fill="#111c2b"
                    stroke={partial ? '#f0a94b' : '#35d3b4'}
                    strokeWidth={2}
                  />
                );
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {showCoverage &&
        days
          .filter((day) => day.reported < day.expected)
          .map((day) => (
            <p className="coverage" key={day.date}>
              {day.date} · {day.reported} of {day.expected} services reported.{' '}
              Missing: {day.missing_services.join(', ')}.
            </p>
          ))}
    </section>
  );
}

function RegressionNotice({ regression, onInspect }) {
  return (
    <section className="insight regression">
      <div>
        <h2>Investigate {regression.service}</h2>
        <p>
          {regression.date} compared with the prior seven days (
          {regression.baseline_start} through {regression.baseline_end})
        </p>
        <dl>
          <div>
            <dt>Error rate</dt>
            <dd>
              {percent(regression.error_rate)}{' '}
              <span>vs {percent(regression.baseline_error_rate)}</span>
            </dd>
          </div>
          <div>
            <dt>p95 latency</dt>
            <dd>
              {number.format(regression.p95_ms)} ms{' '}
              <span>
                vs {number.format(regression.baseline_p95_ms)} ms daily avg
              </span>
            </dd>
          </div>
          <div>
            <dt>Requests</dt>
            <dd>
              {number.format(regression.requests)}{' '}
              <span>
                vs {number.format(regression.baseline_daily_requests)}/day
              </span>
            </dd>
          </div>
        </dl>
        <p>
          About {number.format(regression.excess_errors)} more errors than
          expected at the prior error rate for the same request volume.
        </p>
      </div>
      {onInspect && (
        <button type="button" onClick={onInspect}>
          View service trends
        </button>
      )}
    </section>
  );
}

function DateFilter({ firstDay, lastDay, onApply }) {
  // Keep edits local until Apply so adjusting both dates sends one request.
  const [dates, setDates] = useState({ start: firstDay, end: lastDay });
  const invalidRange = Boolean(
    dates.start && dates.end && dates.start > dates.end,
  );

  return (
    <form
      className="date-filter"
      aria-label="Date range"
      aria-describedby="date-filter-help"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const start = values.get('start') || firstDay;
        const end = values.get('end') || lastDay;
        if (start <= end) {
          setDates({ start, end });
          onApply({ start, end });
        }
      }}
    >
      <label>
        Start date{' '}
        <input
          type="date"
          name="start"
          min={firstDay}
          max={lastDay}
          value={dates.start}
          onChange={(event) =>
            setDates({ ...dates, start: event.target.value })
          }
        />
      </label>
      <label>
        End date{' '}
        <input
          type="date"
          name="end"
          min={firstDay}
          max={lastDay}
          value={dates.end}
          onChange={(event) => setDates({ ...dates, end: event.target.value })}
        />
      </label>
      <button type="submit" disabled={Boolean(invalidRange)}>
        Apply dates
      </button>
      <button
        type="button"
        onClick={() => {
          setDates({ start: firstDay, end: lastDay });
          onApply(emptyDates);
        }}
      >
        Reset dates
      </button>
      {invalidRange && (
        <p role="alert">End date must be on or after start date.</p>
      )}
    </form>
  );
}

function LoadError({ message, onRetry }) {
  return (
    <div className="load-error">
      <p role="alert">{message}</p>
      <button type="button" onClick={onRetry}>Retry</button>
    </div>
  );
}

function ServiceTable({ rows, summaryPeriod, totalErrors, onSelect }) {
  return (
    <section className="panel table-panel">
      <div className="panel-title">
        <div>
          <h2>Service breakdown</h2>
          <p>Sorted by errors {summaryPeriod}</p>
        </div>
        <span className="table-note">
          {rows.length} {rows.length === 1 ? 'service' : 'services'}
        </span>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Service</th>
              <th scope="col">Requests</th>
              <th scope="col">Errors</th>
              <th scope="col">Error rate</th>
              <th scope="col">Share of errors</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const share =
                row.errors != null && totalErrors
                  ? (row.errors / totalErrors) * 100
                  : null;
              return (
                <tr key={row.service}>
                  <td>
                    <button
                      type="button"
                      className="service-link"
                      onClick={() => onSelect(row.service)}
                    >
                      <span className="dot"></span>
                      {row.service}
                    </button>
                  </td>
                  <td>{formatCount(row.requests)}</td>
                  <td>{formatCount(row.errors)}</td>
                  <td>{formatRate(row.error_rate)}</td>
                  <td>
                    {share == null ? (
                      '—'
                    ) : (
                      <div className="share">
                        <span>
                          <i style={{ width: `${share}%` }}></i>
                        </span>
                        {share.toFixed(1)}%
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function App() {
  const [service, setService] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [range, setRange] = useState(emptyDates);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt((count) => count + 1);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setError('The dashboard took too long to respond.');
      setLoading(false);
      controller.abort();
    }, requestTimeoutMs);
    setError(null);
    setLoading(true);
    const params = new URLSearchParams({ service });
    if (range.start) params.set('start_date', range.start);
    if (range.end) params.set('end_date', range.end);
    fetch(`/api/dashboard?${params}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Dashboard request failed');
        return response.json();
      })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load dashboard data.');
      })
      .finally(() => {
        clearTimeout(timer);
        if (!controller.signal.aborted) setLoading(false);
      });
    // Discard an older response if the user changes filters mid-request.
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [service, range, attempt]);
  if (!data)
    return (
      <main>
        <h1>Service health triage</h1>
        {error
          ? <LoadError message={error} onRetry={retry} />
          : <p role="status">Loading service telemetry…</p>}
      </main>
    );
  const summary = data.summary;
  const summaryPeriod =
    data.summary_start === data.summary_end
      ? `on ${data.summary_end}`
      : `from ${data.summary_start} through ${data.summary_end}`;
  const leadingService = data.breakdown[0];
  const totalErrors = summary.errors;
  const { errors, latency, reliability, date: reportingDay } = data.comparisons;
  const signed = (value) => Math.round(value).toLocaleString('en-US', { signDisplay: 'exceptZero' });
  const metricCards = [
    [
      'Errors vs expected',
      errors ? signed(errors.delta) : '—',
      errors ? `${errors.service} · at observed traffic` : 'Needs seven prior reporting days',
      errors ? [errors.service] : [],
    ],
    [
      'p95 vs baseline',
      latency ? `${signed(latency.delta)}%` : '—',
      latency
        ? `${latency.service} · ${formatCount(latency.current_ms)} ms vs ${formatCount(latency.baseline_ms)} ms`
        : 'Needs seven prior days and a current p95',
      latency ? [latency.service] : [],
    ],
    [
      'Services with worsening reliability',
      reliability.assessed ? `${reliability.affected.length} of ${reliability.assessed}` : '—',
      reliability.assessed < reliability.total
        ? `Baseline available for ${reliability.assessed} of ${reliability.total}`
        : 'Both error rate and p95 meet the regression thresholds',
      reliability.affected,
    ],
  ];
  return (
    <main>
      <header>
        <div>
          <h1>Service health triage</h1>
          <p>
            Data available {data.available_start} through {data.available_end}
          </p>
        </div>
        <label>
          Service{' '}
          <select value={service} onChange={(e) => setService(e.target.value)}>
            <option value="all">All services</option>
            {data.services.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </header>
      <DateFilter
        firstDay={data.available_start}
        lastDay={data.available_end}
        onApply={(dates) => setRange({ ...dates })}
      />
      <p id="date-filter-help" className="filter-help">
        {range.start || range.end
          ? 'Charts and table use the applied range. Comparisons use its end date.'
          : 'Showing the full trend. Apply dates to change the reporting window.'}
      </p>
      {error ? (
        <LoadError message={error} onRetry={retry} />
      ) : loading ? (
        <p role="status">Loading results…</p>
      ) : (
        <>
          {data.regression && (
            <RegressionNotice
              regression={data.regression}
              onInspect={
                data.selected === 'all'
                  ? () => setService(data.regression.service)
                  : null
              }
            />
          )}
          <p className="summary-period">
            {data.selected === 'all' ? 'Largest service changes' : 'Service changes'} on {reportingDay}
            {' '}vs the previous seven days
          </p>
          <section className="cards">
            {metricCards.map(([label, value, caption, targetServices]) => (
              <article className="card" key={label}>
                <div className="muted">{label}</div>
                <strong>{value}</strong>
                <small>{caption}</small>
                {data.selected === 'all' && targetServices.map((targetService) => (
                  <button key={targetService} type="button" className="card-inspect" onClick={() => setService(targetService)}>
                    Inspect {targetService}
                  </button>
                ))}
              </article>
            ))}
          </section>
          {!data.regression &&
            data.selected === 'all' &&
            leadingService?.errors > 0 && (
              <section className="insight">
                <div className="signal">!</div>
                <div>
                  <b>{leadingService.service} had the most errors</b>
                  <p>
                    {leadingService.errors.toLocaleString()} of{' '}
                    {formatCount(summary.errors)} errors (
                    {((leadingService.errors / totalErrors) * 100).toFixed(1)}%){' '}
                    {summaryPeriod}.
                  </p>
                </div>
                <button onClick={() => setService(leadingService.service)}>
                  Inspect {leadingService.service} <span>↗</span>
                </button>
              </section>
            )}
          <TrendChart
            days={data.trend}
            field="error_rate"
            title="Error rate"
            caption="Daily errors as a share of requests"
            format={percent}
            showCoverage
          />
          {data.selected !== 'all' && (
            <div className="service-trends">
              <TrendChart
                days={data.trend}
                field="p95_ms"
                title="Daily p95 latency"
                caption="95th percentile of request latency as reported for each day"
                format={(value) => `${number.format(value)} ms`}
              />
              <TrendChart
                days={data.trend}
                field="requests"
                title="Requests"
                caption="Daily request volume"
                format={(value) => number.format(value)}
                formatAxis={(value) => compact.format(value)}
              />
            </div>
          )}
          <ServiceTable
            rows={data.breakdown}
            summaryPeriod={summaryPeriod}
            totalErrors={totalErrors}
            onSelect={setService}
          />
          <footer>
            Source: 30-day service usage sample <span>·</span> Select a service
            name to filter
          </footer>
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
