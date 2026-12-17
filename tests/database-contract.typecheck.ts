import type { Database, Tables } from '../src/lib/database.generated';

type Assert<T extends true> = T;
type PreferenceArgs = Database['public']['Functions']['account_preferences']['Args'];

export type PreferenceReadUsesDefaults = Assert<object extends PreferenceArgs ? true : false>;
export type MarketObservationIsNullable = Assert<null extends Tables<'latest_prices'>['observed_at'] ? true : false>;
// @ts-expect-error A misspelled column must fail the generated row contract.
export type IncorrectProjection = Tables<'latest_prices'>['obseved_at'];
