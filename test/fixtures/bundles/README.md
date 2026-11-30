# Recorded bundles

Data for `test/attest.mjs`. A bundle here holds a public key and signatures
only, never a private key.

- `v0-7-2/`: a small attestation bundle in the shape 0.7.2 wrote: no
  `enforcement` and no `roles` in the manifest, `coverage.knownLimits` empty.
  It was generated once with the test harness's `buildBundle` before the
  enforcement level existed, with a throwaway key. Its signer fingerprint is
  `sha256:0561a28f9799e9f209ffbddfc810e9da44f81017d4aafde13db056232c013d8d`.
  The verifier must keep accepting it, with the note
  `enforcement absent (bundle from 0.7.x); read as hook`.
- `v0-9-0/`: a clean-room bundle made once by plugin 0.9.0's `kukulu_attest`
  on `main` at this flight's base, with a throwaway key. Its signer fingerprint
  is `sha256:3293857f519f74927ad4839e0a4840728e828ee21931dd7acd432619fe9e66bc`.
  Its implementer stopped twice, so its `roles.implementer.usage` is the 0.9.0
  sum of both stops. Its manifest has no `usageRule`. It is never regenerated.
  `v0-9-0.verify.json` beside it is the verifier's recorded `--json` result.
