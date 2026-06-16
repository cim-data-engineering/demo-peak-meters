#!/usr/bin/env node
// peak-meters CLI — fetch aggregated meter history from the CIM PEAK API.
//
//   peak-meters --site 786 --out out.csv          (history is the default command)
//   peak-meters history --site 786 --utility Gas
//   peak-meters meters  --site 786
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Command, Option, InvalidArgumentError } from 'commander';
import { getAggregatedMeterHistory } from '../src/history.js';
import { getReportableMeters } from '../src/meters.js';
import { toCsv } from '../src/csv.js';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));

function parsePositiveInt(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new InvalidArgumentError('must be a positive integer.');
  }
  return n;
}

function parseSiteId(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new InvalidArgumentError('site id must be a positive integer.');
  }
  return n;
}

function fail(err) {
  process.stderr.write(`Error: ${err.message}\n`);
  process.exitCode = 1;
}

const program = new Command();

program
  .name('peak-meters')
  .description('Fetch aggregated meter history from the CIM PEAK API and export to CSV.\nCredentials are read from .env (ACCESS_TOKEN_URL, CLIENT_ID, OFFLINE_ACCESS_TOKEN).')
  .version(pkg.version, '-v, --version', 'output the version number')
  .showHelpAfterError('(add --help for usage)');

program
  .command('history', { isDefault: true })
  .summary('export aggregated meter history (default)')
  .description('Export aggregated meter history for a site as CSV (or JSON).')
  .requiredOption('-s, --site <id>', 'site id (e.g. 786)', parseSiteId)
  .addOption(
    new Option('-u, --utility <type>', 'utility type')
      .choices(['Electricity', 'Gas', 'Water'])
      .default('Electricity'),
  )
  .addOption(
    new Option('-p, --period <period>', 'aggregation bucket size')
      .choices(['hour', 'day', 'month', 'year'])
      .default('month'),
  )
  .addOption(
    new Option('-e, --entity <entity>', 'aggregation entity')
      .choices(['site', 'meter', 'stream', 'all'])
      .default('site'),
  )
  .addOption(
    new Option('-m, --meters <set>', 'which meters to include')
      .choices(['reportable', 'all'])
      .default('reportable'),
  )
  .option('-n, --months <n>', 'window length in months (hour/day/month/year)', parsePositiveInt, 12)
  .option('-d, --days <n>', 'window length in days (used when --period hour)', parsePositiveInt, 7)
  .option('-l, --label <text>', 'value column label', 'All Usage')
  .option('-o, --out <file>', 'write output to this file')
  .option('--no-include-today', "exclude today from the hourly window")
  .option('--no-align-weekdays', 'compare to the same calendar date last year, not the same weekday')
  .option('--no-compare', 'omit the prior-year comparison columns')
  .option('--no-stdout', 'do not print to stdout (use with --out)')
  .option('--json', 'output structured JSON instead of CSV')
  .addHelpText(
    'after',
    `
Window: month/day/year aggregate over the last --months complete months (default 12);
hour aggregates over the last --days days (default 7, includes today). The "previous"
column is the same period one year earlier — weekday-aligned (52 weeks back) for hour/day
unless --no-align-weekdays.

Examples:
  # Last 12 months of monthly electricity usage with year-over-year comparison
  # (matches the PEAK web "History" export). Writes CSV and prints to stdout.
  $ peak-meters --site 786 --out out.csv

  # Daily totals over the last 12 months
  $ peak-meters history --site 786 --period day --out daily.csv

  # Hourly totals over the last 7 days (incl. today)
  $ peak-meters history --site 786 --period hour --out hourly.csv

  # Yearly totals; or a longer monthly window; or usage-only JSON
  $ peak-meters history --site 786 --period year
  $ peak-meters history --site 429 --months 24 --out site-429.csv
  $ peak-meters history --site 519 --no-compare --json`,
  )
  .action(async (opts) => {
    try {
      const result = await getAggregatedMeterHistory({
        siteId: opts.site,
        utilityType: opts.utility,
        aggregatePeriod: opts.period,
        aggregateEntity: opts.entity,
        meters: opts.meters,
        months: opts.months,
        days: opts.days,
        includeToday: opts.includeToday,
        alignWeekdays: opts.alignWeekdays,
        compare: opts.compare,
      });

      const output = opts.json
        ? `${JSON.stringify(result, null, 2)}\n`
        : toCsv(result.rows, {
            tz: result.timezone,
            unit: result.unit,
            valueLabel: opts.label,
            compare: result.compare,
          });

      if (opts.out) writeFileSync(opts.out, output);
      if (opts.stdout) process.stdout.write(output);
      if (opts.out) {
        process.stderr.write(`Wrote ${result.rows.length} rows -> ${opts.out}\n`);
      }
    } catch (err) {
      fail(err);
    }
  });

program
  .command('meters')
  .summary('list reportable meter streams for a site')
  .description('List the reportable meter streams for a site.')
  .requiredOption('-s, --site <id>', 'site id (e.g. 786)', parseSiteId)
  .addOption(
    new Option('-u, --utility <type>', 'filter by utility type').choices([
      'Electricity',
      'Gas',
      'Water',
    ]),
  )
  .option('--json', 'output JSON instead of a table')
  .addHelpText(
    'after',
    `
Examples:
  # List reportable electricity meters for a site (prints nmi id + stream id)
  $ peak-meters meters --site 786 --utility Electricity

  # All reportable meters for a site, as JSON
  $ peak-meters meters --site 519 --json`,
  )
  .action(async (opts) => {
    try {
      const meters = await getReportableMeters(opts.site, opts.utility);

      if (opts.json) {
        process.stdout.write(`${JSON.stringify(meters, null, 2)}\n`);
        return;
      }
      if (meters.length === 0) {
        process.stderr.write('No reportable meters found.\n');
        return;
      }

      process.stdout.write('NMI_ID\tSTREAM_ID\tNAME\n');
      for (const m of meters) {
        const name = m.display_name || m.description || '';
        process.stdout.write(`${m.nmi_id}\t${m.stream_id ?? ''}\t${name}\n`);
      }
      process.stderr.write(`${meters.length} reportable meter stream(s)\n`);
    } catch (err) {
      fail(err);
    }
  });

await program.parseAsync(process.argv);
