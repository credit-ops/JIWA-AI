# Contributing to JIWA

This is an early-stage prototype. Before contributing, read the README, the privacy model, and the Windows test checklist.

Useful areas for testing and improvement:
- Hinglish (including Roman Hindi) command recognition and accessibility.
- Windows browser microphone permissions and recording cancellation.
- Consent UX and narrow desktop-action approval.
- Documentation and reproducible testing.

Please avoid adding real credentials, personal recordings, screenshots of private data, or customer information. Use synthetic fixtures. Do not weaken local-first routing or explicit action approvals.

Python checks: `python -m unittest discover -s tests -v`.
JavaScript checks: `node --test tests/voice.test.cjs tests/ui.test.cjs`.

Licensing is pending owner approval. Do not treat the source as openly licensed until a LICENSE file has been adopted.
