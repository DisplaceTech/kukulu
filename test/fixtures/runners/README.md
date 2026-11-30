# Recorded runner errors

`template-error-400.json` holds one runner error line. Its two sentences,
`Unable to generate parser for this template.` and
`Jinja Exception: System message must be at the beginning.`, are the fragments
the flight's specification records from `llama-server` build 8245 (2026-11-26).
The object around them is constructed, so the file is not a recording.

`unknown-model-404.json` is constructed whole: a runner that does not know the
model name answers `404` with a short error. It is not a recording either.
