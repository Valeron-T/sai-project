# Service health triage

An operations dashboard for answering **which service should I investigate first, and why?** It uses the supplied October 1–30, 2026 usage sample for eight services. [Live demo](https://sai.valeron.me/)

## Run locally

With Docker and Docker Compose installed, run this from the repository root:

```sh
docker compose up --build
```

Open [localhost:8000](http://localhost:8000). The Compose service binds to localhost. The image builds React with Vite and serves it from FastAPI alongside the API. The JSON file ships with the image, so running it requires no database or credentials.

## Use the dashboard

- The first view shows two service changes on October 30, the count of services with worsening reliability, and the full 30-day error-rate trend. The date inputs start at the first and last available days.
- Choose a service in the dropdown or table to see its error rate, daily p95 latency, and request volume over the same dates.
- **Apply dates** uses the selected dates inclusively for the charts and table. The comparison cards use the end date. **Reset dates** restores the full trend and latest-day summary.
- An amber chart marker and coverage note identify a partial fleet report. A missing service-day or latency reading leaves a gap on the relevant chart.

Requests and errors are summed over the displayed summary period. Error rate is total errors divided by total requests. The table sorts by error count and shows each service's share of errors in the current selection.

## Read the comparison cards

**Errors vs expected** estimates the number of errors above or below what each service would have produced at the prior seven-day error rate, given its actual traffic on the reporting day. **p95 vs baseline** compares daily p95 with the mean of the previous seven daily p95 readings. Each card independently shows the service with the largest signed change. Negative values indicate improvement. Select **Inspect** to open that service. A missing baseline shows a dash, and missing latency does not suppress a valid error comparison.

**Services with worsening reliability** counts services meeting both regression thresholds out of those with enough data for comparison. It lists each affected service for inspection and shows baseline coverage when incomplete. On October 30, search is the only qualifying service (1 of 8). A dash means no service could be assessed.

## How the regression finding works

The finding compares the reporting day (the selected end date, or the latest date by default) with the seven preceding calendar days. This baseline can extend before the selected chart range. It requires one report with positive request volume and a p95 reading on each of the eight dates.

A service qualifies when its error rate is at least **1.5×** the baseline and up at least **0.5 percentage points**, and its p95 is at least **40%** above the baseline. If several qualify, the dashboard displays the service with the most estimated excess errors. These are triage heuristics for this sample.

The baseline error rate is request-weighted across the prior seven days. Baseline latency is the arithmetic mean of the seven reported daily p95 values. The excess-error estimate subtracts the errors expected at the baseline error rate for the reporting day's volume. The baseline includes weekdays and weekends, which can affect the comparison. A true fleet-wide p95 would require compatible latency histograms or request-level data.

**Example.** On October 30, the fleet logged **12,884 errors on 1,693,167 requests (0.76%)**. Search contributed **9,911 errors**. Its error rate reached **3.59%** versus **2.31%** across October 23–29, and its p95 reached **1,389 ms** versus **946 ms** average daily p95. That is about **3,513 excess errors** at the observed volume. Use **View service trends** to see how traffic, latency, and errors moved together.

## Data handling

| Source issue | Treatment |
| --- | --- |
| Exact duplicate for `payments-api` on October 12 | Counted once. |
| Conflicting `Payments-API` record on October 19 | The canonical payments row is retained. The ambiguous record is excluded, and the missing `web-gateway` report is visible in coverage. |
| Two null p95 values | Requests and errors are retained. Those latency readings remain missing in the service trend. |
| Out-of-order source records | The API emits trend days in calendar order. |
| Negative `search` cost on October 9 | The source value is preserved. Spend is outside the dashboard's scope. |
| Sample ends October 30 | The UI bounds the date filter to the supplied 30 days. |

After cleanup, **239 of 240 expected service-days** are available.

## API and checks

- `GET /api/dashboard` returns the default view. Optional parameters are `service`, `start_date`, and `end_date`. Use ISO dates (`YYYY-MM-DD`). An omitted date boundary uses the corresponding sample boundary. Unknown services return 404. Invalid dates and ranges return 422.
- `GET /healthz` reports readiness after the app loads the bundled data. Docker checks this route over loopback.
- [OpenAPI docs](http://localhost:8000/docs) describe the API when running locally.

```sh
python -m pip install -r requirements.txt pytest httpx
python -m pytest -q
```

The app runs as a non-root container user, and only the files needed to build the app enter the Docker build context. The dashboard sends a content security policy, frame protection, MIME-sniffing protection, and a referrer policy. The UI times out stalled requests after 12 seconds and offers a retry. The hosted demo uses HTTPS through a reverse proxy.

## Code layout

- `backend/main.py` defines the API routes, health check, and static frontend mount.
- `backend/usage.py` cleans and indexes the source data and computes the metrics and regression finding.
- `frontend/` contains the React dashboard and Vite build.
- `tests/` covers ingestion, missing data, filtering, the regression baseline, and HTTP safeguards.

## One thing I would change

Use stable service IDs from the source system so a spelling or casing collision can be resolved without setting a report aside.
