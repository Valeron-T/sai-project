# Service Operations Dashboard

A compact operations dashboard for the provided 30-day service usage sample. It highlights the service contributing the most errors, shows daily error-rate trends, and lets the reader filter by service.

## Run

```sh
docker compose up --build
```

Open [http://localhost:8000](http://localhost:8000). The API is available at `/api/dashboard` and accepts `?service=search`.

The default view shows latest-day totals and the full trend. Apply a start date, an end date, or both to use an inclusive reporting window for the cards, chart, and service table. A blank boundary uses the first or last available date. Reset dates restores the default view. The equivalent API parameters are `start_date` and `end_date` in `YYYY-MM-DD` format.

## Metric choices

- Requests and errors are summed for the latest reporting day.
- Error rate is total errors divided by total requests. Rates are request-weighted.
- The trend shows each day's weighted error rate. Missing service reports remain visible as incomplete coverage. A service with no row has no point rather than a fabricated zero.
- The service table sorts by latest-day error count and gives each service's share of the latest fleet errors.

## Regression finding

The dashboard compares the selected end date with the seven preceding calendar days, which can start before the selected chart range. It flags a service when its error rate is at least 1.5 times the baseline and up at least 0.5 percentage points, and its p95 is at least 40% above the baseline. The finding requires a single report with requests and p95 for each of the eight days. These thresholds are heuristics for this sample.

The baseline error rate is total errors divided by total requests over the previous seven days. Baseline latency is the arithmetic mean of the seven reported daily p95 values. Estimated excess errors subtract the errors expected at the previous error rate for the same observed volume. If several services qualify, the dashboard shows the one with the most estimated excess errors.

Selecting a service shows daily p95 latency and request volume alongside the error-rate trend. Missing latency readings leave gaps. The comparison includes weekdays and weekends, so day-of-week effects can influence the result.

## Data cleanup

- An exact duplicate for payments-api on October 12 is counted once.
- The October 19 `Payments-API` row conflicts with the existing `payments-api` key. Since a separate web-gateway row is absent that day, the dashboard treats the differently-cased row as ambiguous and excludes it. This assumption should be resolved against the source system in production.
- Null p95 values are omitted from latency aggregation. The current dashboard focuses on errors and does not present latency.
- The negative search cost is preserved in source data. Cost is not used in dashboard calculations.

## Checks

Run the data tests with `pytest`.

For October 30, the all-service totals are 1,693,167 requests and 12,884 errors, for a 0.76% error rate. Search contributed 9,911 errors that day. Its error rate rose from 0.84% in Oct 17–23 to 2.70% in Oct 24–30, while requests fell 2.6% between those periods.

## One thing to improve

I would replace service-name matching with stable service identifiers from the source system, then add an explicit freshness and completeness status to every service-day observation.
