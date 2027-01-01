# Lifetime and identity

A private record pairs a versioned UUID filename with its canonical parent and native identities of the parent and temporary file. Only the application selects the temporary basename. Never record document content, a chosen destination name or recovery authority.

The writer obtains an exclusive lock and persists the ownership record before payload writes. The lock covers flush, validation and publication. A normal return removes the owned temporary name and retires the record. An abrupt exit releases the lock. A later host may reclaim only an unlocked matching file. A missing stage after publication never authorizes deletion of the destination. Recovery snapshots follow their own save and discard rules.
