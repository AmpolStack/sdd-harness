---
description: "Run the test suite and coverage, recording evidence without writing code."
argument-hint: "<feature>"
disable-model-invocation: true
context: fork
agent: sdd-test-runner
background: false
---

Run the test and coverage verification for: $ARGUMENTS

Load the `sdd-test` skill. Select the narrowest sufficient allowlisted command, run it in the foreground, and report the exact command, exit code, and summary. Do not edit anything.
