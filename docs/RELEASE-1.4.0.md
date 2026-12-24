# StatusGlance 1.4.0

Readiness and Runs now share one project view. Open Readiness for the weighted audit and validation command. Open Runs for observed work, progress and receipts. A run can finish without earning readiness credit. Older `#progress` links open Runs.

## Use the dashboard

The dashboard ships in the source checkout. The six ZIPs contain the portable skills and host plugins. Existing `project-status` and `runglance` installation names, CLI commands, MCP identities, paths and retention settings stay the same.

Follow the [local preview instructions](https://github.com/Openly-Useful/project-status/tree/v1.4.0#one-project-view) to select one project and one session. The preview reads the project manifest on startup and watches only the selected snapshot through local requests. A missing session leaves Readiness available. A frozen heartbeat marks active work stale. A finished session disappears when the CLI removes its snapshot under the default retention policy.

## Hosting

Before enabling Runs, verify the selected snapshot’s origin at ingestion and set its `initiativeId` to the manifest’s `initiative.id`. The dashboard sends the matching `X-StatusGlance-Initiative` header. Missing or mismatched bindings return 503. A project ID is public metadata. Enforce viewer access separately and keep private sessions out of public bindings. The bundled manifest remains a historical demonstration.

## Verification and rollback

Release checks cover both MCP packages, generated wrappers, the production build and Sites worker, same-project and cross-project session handling, and six reproducible archives. A local preview does not establish hosted ingestion, production access controls or an installed host’s event stream.

Restore v1.3.0 to roll back the dashboard or plugin files. Keep existing manifests and run data. GitHub releases, npm, MCP Registry, provider marketplaces and deployments remain separate.
