// SQL for dates in the app's zone. Queries using these must pass
// APP_TIME_ZONE (see localDate.ts) as $2.

/** "Today" in the app zone, independent of the DB server zone. */
export const TODAY = `(now() AT TIME ZONE $2::text)::date`;

/** First day of this month. ::timestamp keeps date_trunc off timestamptz, so the DB session zone never matters. */
export const MONTH_START = `date_trunc('month', ${TODAY}::timestamp)::date`;

/** First day of next month: the exclusive end of this one. */
export const NEXT_MONTH_START = `(${MONTH_START} + interval '1 month')::date`;
