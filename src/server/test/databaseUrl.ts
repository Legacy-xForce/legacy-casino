/** Where tests run: the `compose.yml` database unless told otherwise. They wipe it. */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL || 'postgresql://casino:casino@127.0.0.1:5433/casino_test?schema=public'
  if (!new URL(url).pathname.endsWith('_test')) throw new Error('refusing to wipe a database whose name does not end in _test')
  return url
}
