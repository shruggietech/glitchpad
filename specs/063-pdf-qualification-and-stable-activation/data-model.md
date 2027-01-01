# Candidate evidence

A source commit owns four staging runs. Each run records its attempt, package manifests and payload digests. The eight payloads serve ten installed profiles. Each profile retains the runtime version, application and fixture digests, observed checks, measurements, failure history and output identity. Bind each retained result to the applicable package and source. Reject missing, stale, duplicate or mismatched required rows.

A case is passed, failed, waived or unrun. A retry adds a record. A newer failure invalidates an older pass. Staged artifacts remain unpublished until separate owner action.
