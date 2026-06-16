# PEAK aggregated meter history → CSV

A small, reusable Node.js tool that, given a **site id**, fetches **aggregated meter
history** from the CIM PEAK API (`https://api.cimenviro.com`) and exports it as CSV.

Out of the box it reproduces the PEAK web "History" export: **Electricity** usage for
**reportable** meters, aggregated **monthly**, for the **last 12 complete months**, with a
**year-over-year comparison** — and it is parameterised so you can change utility, period,
meter set, window, and comparison.

```
Timestamp (Australia/Melbourne),All Usage kWh,Comparison Timestamp (Australia/Melbourne),All Usage (Previous) kWh
Jun 2025,102615.58,Jun 2024,51773.64
...
May 2026,86416.99,May 2025,102793.51
```

## Requirements

- Node.js ≥ 20 (uses built-in `fetch`, `node:test`, `node:util`).
- API credentials in `.env` (see below). Runtime dependencies: `dotenv`, `commander`.

## Setup

```bash
npm install
cp .env.example .env   # then fill in OFFLINE_ACCESS_TOKEN (CLIENT_ID + URL are pre-filled)
```

`.env` keys:

| key                    | meaning                                                        |
| ---------------------- | -------------------------------------------------------------- |
| `ACCESS_TOKEN_URL`     | Keycloak token endpoint (cimenviro realm)                      |
| `CLIENT_ID`            | OAuth client id (`api-external`)                               |
| `OFFLINE_ACCESS_TOKEN` | Long-lived offline/refresh token — **secret**                  |
| `API_BASE_URL`         | optional override (default `https://api.cimenviro.com`)        |

Authentication uses the OAuth2 **offline-token** flow: the offline token is exchanged for a
short-lived access token (`grant_type=refresh_token`) which is cached in-process and sent as
`Authorization: Bearer …`.

## CLI — `peak-meters`

The CLI is built with [commander](https://github.com/tj/commander.js). The command is
named **`peak-meters`**. To get the `peak-meters` command on your `PATH`:

```bash
npm link            # symlinks the `peak-meters` command globally (run once)
peak-meters --help
```

Or run it without linking via `npx peak-meters …`, `node bin/peak-meters.js …`, or
`npm start -- …` — all equivalent. The examples below use `peak-meters`.

### `peak-meters history` (default command)

```bash
# default: Electricity, reportable meters, monthly, last 12 months, YoY compare
peak-meters --site 786 --out out.csv

# different bucket sizes
peak-meters history --site 786 --period day  --out daily.csv    # daily, last 12 months
peak-meters history --site 786 --period hour --out hourly.csv   # hourly, last 7 days
peak-meters history --site 786 --period year                    # yearly

# other windows / options
peak-meters history --site 786 --months 24 --out two-years.csv
peak-meters history --site 786 --no-compare --out usage-only.csv
peak-meters history --site 786 --json            # structured JSON instead of CSV
```

`history` is the default command, so `peak-meters --site 786` and
`peak-meters history --site 786` are the same. The CSV is written to `--out` (if given)
**and** printed to stdout (suppress with `--no-stdout`).

**Window:** `month`/`day`/`year` aggregate over the last `--months` complete months
(default 12); `hour` aggregates over the last `--days` days (default 7, includes today).
The "previous" column is the same period one year earlier — for `hour`/`day` it is
**weekday-aligned** (shifted back 52 weeks) unless you pass `--no-align-weekdays`.

Options (run `peak-meters history --help` for the full list):

| flag                     | default       | choices / notes                          |
| ------------------------ | ------------- | ---------------------------------------- |
| `-s, --site <id>`        | — (required)  | site id, e.g. `786`                      |
| `-u, --utility <type>`   | `Electricity` | `Electricity` \| `Gas` \| `Water`        |
| `-p, --period <period>`  | `month`       | `hour` \| `day` \| `month` \| `year`     |
| `-e, --entity <entity>`  | `site`        | `site` \| `meter` \| `stream` \| `all`   |
| `-m, --meters <set>`     | `reportable`  | `reportable` \| `all`                    |
| `-n, --months <n>`       | `12`          | window length in months (hour/day/month/year) |
| `-d, --days <n>`         | `7`           | window length in days (used when `--period hour`) |
| `-l, --label <text>`     | `All Usage`   | value column label                       |
| `-o, --out <file>`       | —             | write output to this file                |
| `--no-include-today`     | (today on)    | exclude today from the hourly window     |
| `--no-align-weekdays`    | (aligned on)  | compare to same calendar date last year  |
| `--no-compare`           | (compare on)  | omit prior-year comparison columns       |
| `--no-stdout`            | (stdout on)   | don't print to stdout                    |
| `--json`                 | (CSV)         | output structured JSON instead of CSV    |

Invalid choices, a non-numeric `--months`, or a missing `--site` produce a clear error and
a non-zero exit code.

### `peak-meters meters`

List the reportable meter streams for a site (handy for discovering `nmi_id`s):

```bash
peak-meters meters --site 786
peak-meters meters --site 786 --utility Electricity --json
```

```
NMI_ID	STREAM_ID	NAME
13418	1
15258	1
```

## As a module

```js
import { getAggregatedMeterHistory, toCsv } from './src/index.js';

const result = await getAggregatedMeterHistory({ siteId: 786 });
// result = { siteId, utilityType, timezone, unit, period, months, compare, alignWeekdays, rows }

const csv = toCsv(result.rows, {
  tz: result.timezone,
  unit: result.unit,
  valueLabel: 'All Usage',
  compare: result.compare,
});
```

`getAggregatedMeterHistory(opts)` options (with defaults):

| option            | default          | notes                                              |
| ----------------- | ---------------- | -------------------------------------------------- |
| `siteId`          | — (required)     |                                                    |
| `utilityType`     | `Electricity`    | `Electricity` \| `Gas` \| `Water`                  |
| `aggregatePeriod` | `month`          | `hour` \| `day` \| `month` \| `year` (or raw `P1M`)|
| `aggregateEntity` | `site`           | `site` \| `meter` \| `stream` \| `all`             |
| `meters`          | `reportable`     | `reportable` \| `all`                              |
| `months`          | `12`             | window length in months (hour/day/month/year)      |
| `days`            | `7`              | window length in days (used when period is `hour`) |
| `includeToday`    | `true`           | include today in the hourly window                 |
| `compare`         | `true`           | include prior-year columns                         |
| `alignWeekdays`   | `true`           | weekday-align the hour/day comparison (−52 weeks)  |
| `timezone`        | site's tz        | override the IANA tz used for bucketing/labels     |
| `now`             | current time     | override "now" (used for deterministic tests)      |

## How it works

1. **Auth** (`src/auth.js`): offline token → access token (cached).
2. **Reportable meters / timezone** (`src/meters.js`): `GET /sites/{id}` for the site's
   timezone; `GET /sites/{id}/nmi/streams` lists reportable streams.
3. **History** (`src/history.js`): `GET /meterdata/history` with
   `aggregate_entity=site`, `meters=reportable`, `period_timestamp=period-start`, and
   `aggregate_period` mapped from the period (`PT1H`/`P1D`/`P1M`/`P1Y`). The **usage**
   series for the utility is selected automatically (net active energy for electricity).
   The window is the last `months` complete months (or last `days` days for hourly).
   Hourly is fetched as two small queries — the current window and the comparison
   window — because a single span over the year-back lookback would be ~370 days of
   hourly data and times out.
4. **Transform** (`src/transform.js`): sum the usage series into a
   `periodKey → total` map (bucketed in the site timezone), then build a row per period,
   each carrying the comparison period (same month/year a year back; weekday-aligned
   −364 days for hour/day).
5. **CSV** (`src/csv.js`): render the gold export format (2-dp numbers, trailing zeros
   stripped; period-specific labels; tz in the headers).

> Note: `aggregate_period` is an ISO-8601 interval. Friendly names
> (`hour`/`day`/`month`/`year`) map to `PT1H`/`P1D`/`P1M`/`P1Y`; the API rejects `"1 month"`,
> and `year`/hour windows must be aligned to their period boundary (handled for you).

## Tests

A single **end-to-end** test (`test/e2e.test.js`) exercises the public
`getAggregatedMeterHistory()` function (the CLI is just a wrapper, so it isn't tested
separately). It fetches real data from the API for all three intervals — **monthly**,
**daily**, **hourly** — and validates the **shape** of the output rather than exact
numbers, so the test stays green even if the platform backfills or revises historical
values:

- envelope: `unit` (`kWh`), `timezone`, `period`, and row count;
- the CSV header, plus the first/last timestamp (which pins the window — these labels are
  derived from `now`, not from live data);
- every label's format and the **year-over-year alignment** of the comparison column
  (same month a year back for monthly; the same weekday/time exactly 364 days back for
  daily/hourly);
- that every value cell is numeric-or-blank, and that the grid is mostly populated.

`now` is pinned to a fixed date so the windows are deterministic. The suite **auto-skips**
when `.env` has no credentials.

```bash
npm test
```

> The CSV files in `examples/` are reference exports from the PEAK web app; the test
> validates structure, so it doesn't depend on their exact figures.
