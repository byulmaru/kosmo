# Pending local Post requests

## Temporal namespace setup

The Argo CD `PreSync` namespace Job fails on a Search Attribute type mismatch or other Temporal error, which blocks the sync.

The live retention settings were not changed or verified against the chart values. As checked on 2026-10-31, the Temporal server was 1.31.2 and reported Nexus enabled, which provides the documented baseline for system completion callbacks and Use-Existing. This is read-only version and capability evidence; it does not include a live callback smoke test.

## Worker and client rollout

Make the Worker build that registers the Post Request, Media Upload, and V2 Post-create workflows and the internal Media Upload Nexus service available on every active poller before exposing this API behavior through clients. Make sure the Media service also exposes `publishUploadV2` before the new Worker uses it. The V2 Post-create workflow and Activity names alias the shared implementation so request identity and authorization checks remain in the write path. Keep these aliases when changing workflow or Activity registrations.

A Post Request cancellation detaches that caller from the shared Media upload; it does not cancel the upload.

Keep the legacy polling Activity and the old-history patch branches registered until pre-Nexus Post Request histories drain. New histories use the Nexus operation; old histories retain their original Activity sequence.

The Worker is a rolling Deployment with no Temporal SDK version routing. Stage rollout availability so no old Worker poller can receive new pending-request work; wait for the Worker rollout to complete before making the API/client capability available. This guidance does not require changing the Worker Deployment strategy.

Roll out Media's `publishUploadV2` on every Media poller before the new Kosmo Worker, and roll out the Worker Update-with-Start handler on every Kosmo poller before the API change. Ship clients that accept either a direct `post` or a `request` before deploying the API. The new client remains compatible with the older request-only API; an older request-only client can show a failure and retain the draft after a direct Post has committed. This is compatible with the existing nullable payload schema, not a schema break.

A caller wait deadline only ends that caller's wait; it does not cancel an already-started Media or Post Workflow.
