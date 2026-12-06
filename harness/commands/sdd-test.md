---
name: sdd-test
description: Run tests and coverage without modifying code.
agent: sdd-test-runner
skill: sdd-test
usage: <feature>
---

Run the test and coverage verification for: $ARGUMENTS

Load the `sdd-test` skill. Select the narrowest sufficient allowlisted command, run it in the foreground, and report the exact command, exit code, and summary. Do not edit anything.
