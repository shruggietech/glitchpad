# Verification

1. Use the pinned Linux validation image, frozen pnpm install and `cargo xtask check`. Run `node --test scripts/android-offline-mode.test.mjs scripts/pdf-tools-contract.test.mjs scripts/pdf-conformance.test.mjs`.
2. Run both production browser journeys from the CI PDF job. Check generated output with qpdf and Poppler. Compare text, field exports, page relationships, descriptions and appearances.
3. Run the four staging workflows on one revision with release staging enabled. Inspect all ten profile receipts. Validate accepted staging inputs before local assembly. Do not publish.
4. On isolated installed systems follow the manual scenarios in [S059](../059-pdf-tools-contracts-and-reader/quickstart.md), [S060](../060-pdf-editing-and-page-organization/quickstart.md), [S061](../061-pdf-markup-and-accessible-images/quickstart.md) and [S062](../062-pdf-signatures-and-form-filling/quickstart.md). Record observations and any missing evidence separately.
