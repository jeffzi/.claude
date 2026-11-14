# Test-Only Plans

**Load this reference when:** every task's deliverable is test code with no production-code changes.

When every task's deliverable is test code with **no production-code changes**, `/tdd` is the
**only** step the plan may omit — replace **Implementation** with the concrete change. **Verify**
(same before-Final-Task exception as Task Structure) and the Final Task `claim-reviewer` **still run
— no plan ever skips them**; claims cover what each test now exercises and asserts.

| Excuse                                                      | Reality                                                                                                                                                                                                                            |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "A green suite proves the tests assert the right thing"     | Running the suite proves the tests _pass_, never that they assert the _correct_ behavior — a test can pass while checking the wrong thing. That gap is a behavioral claim, never mechanical; it is exactly `claim-reviewer`'s job. |
| "Convention here is to skip review on test-only fixes"      | Any plan that skipped it was non-compliant. Precedent is not permission.                                                                                                                                                           |
| "I already read every cited line, so the pass is redundant" | You verified your own work; independent review catches what your reading missed. Confidence is not evidence.                                                                                                                       |
| "Low-risk cleanup — the reviewer's time is expensive"       | Risk and cost do not change the rule. `claim-reviewer` runs on every plan.                                                                                                                                                         |
