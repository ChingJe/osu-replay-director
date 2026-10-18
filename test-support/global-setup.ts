import { LOCAL_DIR, REQUIRE_LOCAL_DATA } from './local-data.ts';

/** Vitest global setup: reminds that real-data suites skip unless forced. */
export default function setup(): () => void {
  return () => {
    if (REQUIRE_LOCAL_DATA) return;
    console.info(
      `Real-data suites read from ${LOCAL_DIR} and are skipped when their files are missing; ` +
        'set ORD_REQUIRE_LOCAL_DATA=1 to make missing data a failure.',
    );
  };
}
