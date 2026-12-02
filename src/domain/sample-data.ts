// src/domain/sample-data.ts
//
// The setting that marks a database as sample data: "true" on every database
// demo/build-sample-db.ts builds. Its own file so the server can read the stamp without
// loading the demo household.
export const SAMPLE_STAMP_KEY = "sample_data";

/** The setting that marks a sample built for the setup walk-through (`build-sample-db.ts --walkthrough`):
 *  "true" there, absent on the filled sample. Only such a sample may load the sample bank. */
export const SAMPLE_WALKTHROUGH_KEY = "sample_walkthrough";

/** A fresh random mark written by every sample build. The server reports it with each health
 *  answer, so a page left open on an earlier build can tell the sample was started again. */
export const SAMPLE_BUILD_KEY = "sample_build";
