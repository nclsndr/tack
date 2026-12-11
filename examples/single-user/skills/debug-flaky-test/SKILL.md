---
name: debug-flaky-test
description: Find why a test passes and fails without a code change. Use when a test fails only sometimes.
---

# Debug a flaky test

1. Run the test alone, then twenty times in a row, and note how often it fails.
2. Look for shared state, time, randomness and test order.
3. Fix the cause, never the symptom: no retries and no longer timeouts.
