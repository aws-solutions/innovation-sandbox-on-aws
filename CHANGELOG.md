# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.2] - 2026-12-18

### Added

- The user menu shows the signed-in user's highest Innovation Sandbox role beside their email address ([#220](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/220), [#221](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/221) @henriqueribeiro)

### Fixed

- Allowed IAM, STS, CloudFront, Route 53 and AWS Budgets operations in `us-east-1` when it is not an Innovation Sandbox managed Region
- Scheduled catalog refreshes now find registered permission sets when IAM Identity Center uses a delegated administrator.
- Sandbox account cleanup now checks only the built-in user permission set and custom permission sets recorded for the account’s current lease, preserving assignments on other permission sets
- Lease updates keep the stored lease duration in step with the expiration date, so changing or removing an expiration no longer breaks termination, freezes or cost history
- Set a finite retention period on the Sandbox Spaces log groups (WebSocket access and execution logs, AgentCore runtime logs) and added them to the log archive
- Prevented AWS services from using the solution's KMS key on behalf of other AWS accounts
- Scoped the account cleanup function's durable execution permissions to its own executions
- Public source checkouts can run the API-model tests and the open-source build command without internal build files ([#218](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/218), [#219](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/219) @henriqueribeiro)

### Security

- Refreshed the pinned Amazon Linux 2023 minimal base images for account cleanup and the Sandbox Spaces agent runtime

## [1.4.1] - 2026-12-10

### Fixed

- Prevented permission-set rows from reordering during selection
- Prevented concurrent lease lifecycle updates from overwriting newer state
- Added recoverable UI error pages that preserve navigation and hide raw errors

### Security

- Upgraded React and React Router dependencies and removed the legacy Northstar dependency to mitigate:
  - `react-router`: [CVE-2026-53666](https://nvd.nist.gov/vuln/detail/CVE-2026-53666)
  - `react-router`: [CVE-2026-53669](https://nvd.nist.gov/vuln/detail/CVE-2026-53669)
- Updated transitive dependencies to mitigate:
  - `cross-spawn`: [CVE-2026-137199](https://nvd.nist.gov/vuln/detail/CVE-2026-137199)
  - `terser`: [CVE-2026-140012](https://nvd.nist.gov/vuln/detail/CVE-2026-140012)
  - `ws`: [CVE-2026-140009](https://nvd.nist.gov/vuln/detail/CVE-2026-140009)
- Removed `glob` from the dependency tree to mitigate:
  - [CVE-2026-118773](https://nvd.nist.gov/vuln/detail/CVE-2026-118773)
  - [CVE-2026-144291](https://nvd.nist.gov/vuln/detail/CVE-2026-144291)
- Updated the frontend linter's `minimatch` to 11.0.12 to mitigate [CVE-2026-141514](https://nvd.nist.gov/vuln/detail/CVE-2026-141514)
- Refreshed the pinned Amazon Linux 2023 minimal base images for account cleanup and the sandbox agent runtime to mitigate:
  - `glibc`: [CVE-2026-84243](https://nvd.nist.gov/vuln/detail/CVE-2026-84243)
  - `gpgme`: [CVE-2026-129975](https://nvd.nist.gov/vuln/detail/CVE-2026-129975)
  - `krb5-libs`: [CVE-2026-71199](https://nvd.nist.gov/vuln/detail/CVE-2026-71199)
  - `krb5-libs`: [CVE-2026-71200](https://nvd.nist.gov/vuln/detail/CVE-2026-71200)
  - `krb5-libs`: [CVE-2026-107364](https://nvd.nist.gov/vuln/detail/CVE-2026-107364)
  - `krb5-libs`: [CVE-2026-112319](https://nvd.nist.gov/vuln/detail/CVE-2026-112319)
  - `krb5-libs`: [CVE-2026-112320](https://nvd.nist.gov/vuln/detail/CVE-2026-112320)
  - `krb5-libs`: [CVE-2026-112321](https://nvd.nist.gov/vuln/detail/CVE-2026-112321)
  - `krb5-libs`: [CVE-2026-112322](https://nvd.nist.gov/vuln/detail/CVE-2026-112322)
  - `krb5-libs`: [CVE-2026-112323](https://nvd.nist.gov/vuln/detail/CVE-2026-112323)
  - `krb5-libs`: [CVE-2026-119079](https://nvd.nist.gov/vuln/detail/CVE-2026-119079)
  - `libzstd`: [CVE-2026-124851](https://nvd.nist.gov/vuln/detail/CVE-2026-124851)
  - `openssl`: [CVE-2026-35190](https://nvd.nist.gov/vuln/detail/CVE-2026-35190)
  - `openssl`: [CVE-2026-84785](https://nvd.nist.gov/vuln/detail/CVE-2026-84785)
  - `openssl`: [CVE-2026-84786](https://nvd.nist.gov/vuln/detail/CVE-2026-84786)
  - `openssl`: [CVE-2026-88822](https://nvd.nist.gov/vuln/detail/CVE-2026-88822)
  - `openssl`: [CVE-2026-88823](https://nvd.nist.gov/vuln/detail/CVE-2026-88823)
  - `openssl`: [CVE-2026-95691](https://nvd.nist.gov/vuln/detail/CVE-2026-95691)
  - `openssl`: [CVE-2026-95692](https://nvd.nist.gov/vuln/detail/CVE-2026-95692)
  - `openssl`: [CVE-2026-107493](https://nvd.nist.gov/vuln/detail/CVE-2026-107493)
  - `openssl`: [CVE-2026-107494](https://nvd.nist.gov/vuln/detail/CVE-2026-107494)
  - `openssl`: [CVE-2026-107496](https://nvd.nist.gov/vuln/detail/CVE-2026-107496)
  - `openssl`: [CVE-2026-121482](https://nvd.nist.gov/vuln/detail/CVE-2026-121482)
  - `sqlite-libs`: [CVE-2026-119586](https://nvd.nist.gov/vuln/detail/CVE-2026-119586)

## [1.4.0] - 2026-11-24

### Added

- Sandbox Spaces, AI agent workspaces in the web console for natural-language work in leased accounts, with streamed chat, persistent lease-scoped history, administrator-selected Amazon Bedrock models, permission-set and SCP-bound access, and inference spend included in lease budgets ([#171](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/171))
- MCP access to Innovation Sandbox APIs from Kiro, Claude Code, Codex, Cursor, and other MCP clients, using standard Innovation Sandbox sign-in and role-based tool filtering (`scripts/mcp/`) ([#174](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/174))
- Opt-in predictive budget controls with cost history, current-spend estimates, spend-rate actions, budget-exhaustion views, ten-minute Bedrock token cost monitoring, and incomplete-monitoring alarms ([#168](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/168), [#153](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/153), [#92](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/92))
- Configurable IAM Identity Center permission sets for lease-template defaults and per-user or group assignments, registered with the `ISB:<namespace>:ManagedPermissionSet=true` tag and removed during account cleanup. Unconfigured templates retain the built-in user permission set ([#170](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/170), [#28](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/28))
- Configurable SES and SNS notification delivery with independent Admin Settings controls, filterable SNS metadata, and optional cross-account delegated SES sending through `SesIdentityArn` ([#169](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/169), [#155](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/155), [#46](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/46))
- Optional `AccountPoolOuName` CloudFormation parameter on the Account Pool stack for a custom top-level Innovation Sandbox account pool OU name, defaulting to `<namespace>_InnovationSandboxAccountPool` ([#145](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/145), [#146](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/146) @RoseSecurity)
- Optional `ForceConfigurationUpdate` parameter for refreshing shared Compute stack configuration, including propagating a changed `AwsAccessPortalUrl` to frontend and Lambda configuration ([#190](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/190))
- Account Pool automation for CloudFormation StackSets trusted access and organization-wide sharing through AWS Resource Access Manager

### Changed

- Lease monitoring records cost history for every monitored lease after upgrade. Projection and prediction-based enforcement remain opt-in
- Redesigned Admin Settings and lease-template workflows with grouped saves, search, review indicators, and updated budget, blueprint, access, sharing, and Sandbox Spaces controls
- CDK deployment scripts treat `.env` as the source of truth, restoring CloudFormation defaults when optional values are cleared
- Account Pool stacks now default `BedrockInferenceProfilePatterns` to `arn:aws:bedrock:*:*:inference-profile/*`, exempting all Bedrock inference profiles from the Region restriction SCP. Updates run through `scripts/cdk/deploy.sh` apply this default when `BEDROCK_INFERENCE_PROFILE_PATTERNS` is unset

### Fixed

- Upgraded deployments now explicitly disable the unused API Gateway cache cluster, removing the cache and its charges from deployments that retained it after updating to v1.3.6 or v1.3.7 ([#204](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/204))
- Monthly solution cost metrics and cost report group CSVs now include the final day of the month and every Cost Explorer page. Group reports rate-limit every page request and fail without uploading partial data when any account batch fails
- Account-ejection confirmations now warn that ejection does not run account cleanup or stop charges from resources left in the account
- Lease monitoring updates only the fields it owns, preventing hourly scans from reverting concurrent lease freezes, terminations, or administrator edits and avoiding duplicate processing across overlapping status scans
- Lease-template forms ignore hidden budget and duration values when their controls are off, reject all-whitespace blueprint tag keys, and prevent requiring a cost report group before one is configured
- Lease and lease-template APIs reject budget thresholds at or above the maximum spend amount while allowing unrelated edits to legacy records

### Security

- Updated or removed dependencies to mitigate:
  - `systeminformation`: [CVE-2026-116576](https://nvd.nist.gov/vuln/detail/CVE-2026-116576)
  - `body-parser`: [CVE-2026-111181](https://nvd.nist.gov/vuln/detail/CVE-2026-111181)
  - `@modelcontextprotocol/sdk`: [CVE-2026-104850](https://nvd.nist.gov/vuln/detail/CVE-2026-104850), [CVE-2026-111767](https://nvd.nist.gov/vuln/detail/CVE-2026-111767), [CVE-2026-111768](https://nvd.nist.gov/vuln/detail/CVE-2026-111768), and [GHSA-f897-62hf-6gxq](https://github.com/advisories/GHSA-f897-62hf-6gxq)
  - `@opentelemetry/propagator-jaeger`: [CVE-2026-59892](https://nvd.nist.gov/vuln/detail/CVE-2026-59892)
  - `zod`: [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)
- REST API connections require TLS 1.2 or later with forward-secrecy cipher suites, and CloudFront removes S3 encryption, KMS key, and object-version metadata from web responses
- Validation covers persisted DynamoDB keys, pagination cursors, account and resource identifiers, principals, configuration values, and M2M role ARNs before data access, and Lambda event logging redacts identity tokens and SigV4 credentials
- Service control policies protect Innovation Sandbox, AWS Control Tower, and AWS Organizations administrative roles at any IAM path from sandbox lease principals
- Exact user lookup and cache hydration return only members of configured Innovation Sandbox user, manager, or administrator groups
- Account cleanup waits for in-progress IAM Identity Center assignment grants to settle before revoking access, preventing a pending grant from completing after the account is recycled

## [1.3.7] - 2026-11-19

### Security

- Upgraded `fast-uri` to 3.1.9 to mitigate:
  - [CVE-2026-110095](https://nvd.nist.gov/vuln/detail/CVE-2026-110095) — path traversal via improper relative URI normalization
  - [CVE-2026-110180](https://nvd.nist.gov/vuln/detail/CVE-2026-110180) — security policy bypass via improper host canonicalization
  - [CVE-2026-110306](https://nvd.nist.gov/vuln/detail/CVE-2026-110306) — cross-site scripting via improper URI scheme decoding
  - [CVE-2026-110725](https://nvd.nist.gov/vuln/detail/CVE-2026-110725) — cross-site scripting via an unescaped colon in relative URI paths
- Upgraded the `minimatch` dependency used by `@typescript-eslint/typescript-estree` to 11.0.8 to mitigate [CVE-2026-118764](https://nvd.nist.gov/vuln/detail/CVE-2026-118764).
- Updated `amazonlinux:2023-minimal` base image digest to mitigate:
  - `ca-certificates`:
    - [CVE-2026-113470](https://nvd.nist.gov/vuln/detail/CVE-2026-113470)
    - [CVE-2026-114406](https://nvd.nist.gov/vuln/detail/CVE-2026-114406)
  - `curl-minimal`, `libcurl-minimal`:
    - [CVE-2026-18924](https://nvd.nist.gov/vuln/detail/CVE-2026-18924)
    - [CVE-2026-19931](https://nvd.nist.gov/vuln/detail/CVE-2026-19931)
    - [CVE-2026-92392](https://nvd.nist.gov/vuln/detail/CVE-2026-92392)
  - `glibc`, `glibc-common`, `glibc-minimal-langpack`:
    - [CVE-2026-86805](https://nvd.nist.gov/vuln/detail/CVE-2026-86805)
  - `libcap`:
    - [CVE-2026-78659](https://nvd.nist.gov/vuln/detail/CVE-2026-78659)
    - [CVE-2026-78667](https://nvd.nist.gov/vuln/detail/CVE-2026-78667)
    - [CVE-2026-94440](https://nvd.nist.gov/vuln/detail/CVE-2026-94440)
  - `libxml2`:
    - [CVE-2026-76781](https://nvd.nist.gov/vuln/detail/CVE-2026-76781)
  - `pcre2`, `pcre2-syntax`:
    - [CVE-2026-86145](https://nvd.nist.gov/vuln/detail/CVE-2026-86145)
    - [CVE-2026-89156](https://nvd.nist.gov/vuln/detail/CVE-2026-89156)
    - [CVE-2026-89160](https://nvd.nist.gov/vuln/detail/CVE-2026-89160)
    - [CVE-2026-103111](https://nvd.nist.gov/vuln/detail/CVE-2026-103111)
  - `rpm`, `rpm-libs`:
    - [CVE-2026-84837](https://nvd.nist.gov/vuln/detail/CVE-2026-84837)
    - [CVE-2026-95519](https://nvd.nist.gov/vuln/detail/CVE-2026-95519)
    - [CVE-2026-95520](https://nvd.nist.gov/vuln/detail/CVE-2026-95520)
    - [CVE-2026-95521](https://nvd.nist.gov/vuln/detail/CVE-2026-95521)
    - [CVE-2026-103242](https://nvd.nist.gov/vuln/detail/CVE-2026-103242)
  - `sqlite-libs`:
    - [CVE-2026-119371](https://nvd.nist.gov/vuln/detail/CVE-2026-119371)
    - [CVE-2026-119372](https://nvd.nist.gov/vuln/detail/CVE-2026-119372)
    - [CVE-2026-119373](https://nvd.nist.gov/vuln/detail/CVE-2026-119373)
    - [CVE-2026-119375](https://nvd.nist.gov/vuln/detail/CVE-2026-119375)
    - [CVE-2026-119376](https://nvd.nist.gov/vuln/detail/CVE-2026-119376)
    - [CVE-2026-119377](https://nvd.nist.gov/vuln/detail/CVE-2026-119377)
    - [CVE-2026-119378](https://nvd.nist.gov/vuln/detail/CVE-2026-119378)

### Changed

- Updated `aws-nuke` from 3.68.3 to 3.69.1
- Switched the account cleaner image build to the Go toolchain provided by Amazon Linux 2023

### Fixed

- Fixed `deploy.sh` and `destroy.sh` exiting with status 1 when all stacks succeed ([#209](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/209), [#210](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/210) @rupe120)
- Excluded the default AWS X-Ray group from post-cleanup validation, so accounts are no longer quarantined for a group that cannot be deleted ([#208](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/208) @kwevers)

## [1.3.6] - 2026-10-20

### Security

- Upgraded `brace-expansion` to mitigate:
  - [CVE-2026-102276](https://nvd.nist.gov/vuln/detail/CVE-2026-102276) — denial of service via uncontrolled recursion in nested brace groups
  - [CVE-2026-102277](https://nvd.nist.gov/vuln/detail/CVE-2026-102277) — denial of service via quadratic-time brace expansion
  - [CVE-2026-102278](https://nvd.nist.gov/vuln/detail/CVE-2026-102278) — denial of service via stack exhaustion from nested brace patterns
- Upgraded the Go toolchain used to build the account cleaner container image from 1.26.6 to 1.26.9 to mitigate:
  - [CVE-2026-56857](https://nvd.nist.gov/vuln/detail/CVE-2026-56857)
  - [CVE-2026-78663](https://nvd.nist.gov/vuln/detail/CVE-2026-78663)
  - [CVE-2026-56866](https://nvd.nist.gov/vuln/detail/CVE-2026-56866)
  - [CVE-2026-78659](https://nvd.nist.gov/vuln/detail/CVE-2026-78659)
  - [CVE-2026-78660](https://nvd.nist.gov/vuln/detail/CVE-2026-78660)
  - [CVE-2026-78667](https://nvd.nist.gov/vuln/detail/CVE-2026-78667)
  - [CVE-2026-78669](https://nvd.nist.gov/vuln/detail/CVE-2026-78669)
  - [CVE-2026-94439](https://nvd.nist.gov/vuln/detail/CVE-2026-94439)
  - [CVE-2026-94440](https://nvd.nist.gov/vuln/detail/CVE-2026-94440)
  - [CVE-2026-97031](https://nvd.nist.gov/vuln/detail/CVE-2026-97031)
  - [CVE-2026-97032](https://nvd.nist.gov/vuln/detail/CVE-2026-97032)
  - [CVE-2026-94448](https://nvd.nist.gov/vuln/detail/CVE-2026-94448)
  - [CVE-2026-97030](https://nvd.nist.gov/vuln/detail/CVE-2026-97030)
- Updated the account cleaner container base image (`amazonlinux:2023-minimal`) to the latest digest to pick up upstream operating system package fixes

### Changed

- Updated `aws-nuke` from 3.67.0 to 3.68.3, adding Security Hub V2 cleanup and improved handling of AWS-managed EventBridge and ElastiCache resources
- Refreshed transitive npm dependencies and removed overrides that are no longer required

### Fixed

- Removed the unused API Gateway cache cluster and its associated security-rule suppression, avoiding cache-cluster cost when API response caching is disabled ([#204](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/204))

## [1.3.5] - 2026-10-07

### Fixed

- Corrected legacy Cost Explorer pagination so lease cost totals accumulate across every `GetCostAndUsage` page instead of only the final page, preventing undercounted spend for leases on the pre-tagging fallback path
- Suppressed redundant freeze alerts for leases that are already Frozen; the lifecycle handler previously rejected those events because only Active leases can freeze, causing unnecessary retries and allowing a freeze threshold to shadow an eligible ordinary alert
- Extended the lease-monitoring Lambda timeout to 15 minutes so large catch-up cohorts can complete a full scan

### Security

- Pinned `source-map-js` and `postcss-selector-parser` to their patched versions

## [1.3.4] - 2026-10-01

### Security

- Upgraded `brace-expansion` to mitigate:
  - [CVE-2026-102276](https://nvd.nist.gov/vuln/detail/CVE-2026-102276) — denial of service via stack exhaustion from crafted brace patterns
  - [CVE-2026-102278](https://nvd.nist.gov/vuln/detail/CVE-2026-102278) — denial of service via uncontrolled recursion in nested brace patterns
- Upgraded `fast-uri` to mitigate:
  - [CVE-2026-84292](https://nvd.nist.gov/vuln/detail/CVE-2026-84292) — authority injection via unvalidated port serialization
  - [CVE-2026-84394](https://nvd.nist.gov/vuln/detail/CVE-2026-84394) — host confusion via unbalanced URI brackets, bypassing security policies
- Updated `amazonlinux:2023-minimal` base image digest to mitigate:
  - `curl-minimal`, `libcurl-minimal`:
    - [CVE-2026-80230](https://nvd.nist.gov/vuln/detail/CVE-2026-80230)
  - `pcre2`, `pcre2-syntax`:
    - [CVE-2026-89161](https://nvd.nist.gov/vuln/detail/CVE-2026-89161)
  - `rpm`, `rpm-libs`:
    - [CVE-2026-78367](https://nvd.nist.gov/vuln/detail/CVE-2026-78367)
    - [CVE-2026-84233](https://nvd.nist.gov/vuln/detail/CVE-2026-84233)

### Fixed

- Restored email notification delivery for deployments whose Amazon SES sending identity has a default configuration set, by authorizing `ses:SendEmail` against configuration set resources in addition to the sender identity ([#195](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/195))
- Logged Amazon SES authorization failures once and surfaced them immediately, instead of retrying against progressively smaller recipient batches and logging one failure per recipient
- Prevented sandbox users from tagging AWS Config resources with case variants of the AWS Control Tower management tag key, which could make those resources appear Control Tower-managed and block account cleanup and account reuse
- Excluded the AWS-managed Amazon ElastiCache defaults `default.iam-user` and `default.iam-user-group` from account cleanup and post-cleanup validation, so that AWS rejecting the delete calls for these identifiers no longer ends the cleanup run in a failed state

## [1.3.3] - 2026-09-21

### Added

- Added a global setting to allow or deny new IAM Identity Center group assignments while preserving existing group assignments
- Increased the number of searchable cost report groups to 250 and added filtering to the lease template cost group selector ([#186](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/186))
- Added an AWS CLI-compatible service model and installer for using Innovation Sandbox operations through `aws isb`
- Added support for creating and cleaning up Amazon S3 Files resources in sandbox accounts ([#162](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/162))

### Changed

- Defined the HTTP API with Smithy and generated the server adapters, TypeScript client, OpenAPI document, and AWS CLI model from the shared contract
- Updated `aws-nuke` from 3.66.0 to 3.67.0 and refreshed the Amazon Linux 2023 minimal account cleaner base image

### Fixed

- Prevented customer-managed service roles from being blocked by the write-protection SCP during account cleanup ([#189](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/189))
- Ensured M2M client stack deployments refresh the API endpoint after the compute stack replaces the REST API
- Forwarded additional principal exceptions and Amazon Bedrock inference profile patterns through `scripts/cdk/deploy.sh` for CDK deployments of the Account Pool stack
- Corrected lease visibility and access while leases are provisioning
- Prevented table action buttons from wrapping

## [1.3.2] - 2026-09-11

### Security

- Updated the account cleaner container base image (`amazonlinux:2023-minimal`) to the latest digest to pick up upstream operating system package fixes

### Fixed

- Included the ECR image tag manifest in the open-source distribution so source builds can validate and apply the release image tags
- Corrected the `AccountCleanupLogs` CloudWatch Logs Insights saved query, which asked for an account cleaner state machine execution ID that no longer exists. The query now names the AWS CodeBuild build ID that scopes the AWS Nuke logs for a cleanup
- Removed a dead `StateMachineExecutionId` line from the account cleaner buildspec, which logged an empty value on every cleanup build

## [1.3.1] - 2026-09-03

### Fixed

- Restored the API WAF allow-list to match on the originating client IP, resolving legitimate requests being incorrectly blocked when the solution is fronted by CloudFront
- Corrected the account cleaner container image tag (`v1.2` → `v1.3`) so account cleanup runs on the image built for this release
- Aligned account cleanup structured logging so execution metadata and structured fields reach the log root without losing durable-execution replay suppression

### Changed

- Refreshed transitive npm dependencies to their latest compatible versions (no declared version ranges changed)

## [1.3.0] - 2026-08-26

### Added

- Multi-user lease sharing enabling collaborative access to sandbox accounts with support for individual users and IAM Identity Center groups ([#15](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/15), [#77](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/77), [#89](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/89))
- In-app configuration management replacing AWS AppConfig with a DynamoDB-backed Admin Settings UI, with automated migration on upgrade
- Amazon Cognito authentication with SigV4 request signing, replacing the custom SAML + self-signed JWT implementation
- Machine-to-machine (M2M) API access via per-client IAM roles with CloudTrail audit trail and CLI helper scripts (`scripts/m2m/`) ([#19](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/19))
- Post-cleanup resource validation using AWS Resource Explorer to detect residual resources before account reuse
- Configurable account cooldown period after cleanup to ensure cost data settlement before reuse ([#70](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/70))
- Cleanup summary reports visible in the UI showing per-stage outcomes and execution history
- Account tagging for native AWS cost allocation, enabling Cost Explorer, Budgets, and Cost Anomaly Detection analysis by user, team, and lease template
- SCP customization parameters (`AdditionalAllowedServices`, `AdditionalPrincipalExceptions`, `BedrockInferenceProfilePatterns`) that persist across upgrades ([#74](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/74), [#83](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/83), [#39](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/39))
- 18 new services added to the baseline allowed services SCP including `sts:*`, `ssm-guiconnect:*`, `execute-api:*`, `ecr-public:*`, `eks-auth:*`, Bedrock AgentCore, S3 Tables, S3 Vectors, and Textract ([#59](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/59) @YutaOkoshi, [#67](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/67) @marcpeiser, [#73](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/73) @chrisns, [#163](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/163) @ia9, [#81](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/81), [#109](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/109))
- Manual account quarantine allowing administrators to temporarily isolate accounts from the UI ([#85](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/85))
- User self-service lease termination from the lease details page ([#33](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/33))
- Custom domain support for CloudFront with BYO ACM certificate ([#65](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/65))
- Support for multiple Innovation Sandbox deployments within the same AWS Organization via namespaced global resources ([#14](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/14))

### Fixed

- Account cleanup now passes the ISB spoke role to CloudFormation during stack deletion, resolving failures on stacks deployed with a creation role ([#118](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/118))
- Account cleanup no longer fails when AWS Security Incident Response is enabled in sandbox accounts ([#101](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/101))
- Concurrent cleanup executions no longer spuriously quarantine accounts
- Email notifications render properly formatted HTML anchor tags
- Fixed stale data displayed in UI after state changes

### Changed

- For deployments with customized AWS Nuke filters, updating from a version earlier than v1.3.0 activates the packaged AWS Nuke configuration instead of the customized version (**breaking**). Before updating, save the active version. After an update or rollback, verify the active version and redeploy the intended version if they differ. See [Preserve AWS Nuke configuration customizations](https://docs.aws.amazon.com/solutions/latest/innovation-sandbox-on-aws/update-the-solution.html#v1-3-0-preserve-nuke-config). ([#193](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/193))
- Authentication mechanism migrated from custom SAML + self-signed JWT to Amazon Cognito with SigV4 (**breaking** — post-deployment SAML app reconfiguration required; see [upgrade guide](https://docs.aws.amazon.com/solutions/latest/innovation-sandbox-on-aws/update-the-solution.html))

### Removed

- Amazon CloudWatch Application Insights integration
- AppConfig extension from all non-nuke Lambda functions
- Custom JWT secret rotation Lambda and Secrets Manager secret
- SSO Handler Lambda (replaced by Cognito hosted UI)
- Amazon Lex V1 from the allowed services SCP

### Security

- API Gateway authorization migrated to IAM (SigV4)

## [1.2.17] - 2026-08-18

### Security

- Upgraded `aws-cdk-lib` to 2.265.0, which refreshes its bundled `brace-expansion` to 5.0.9, to mitigate:
  - [CVE-2026-69152](https://nvd.nist.gov/vuln/detail/CVE-2026-69152) — denial of service via unbounded intermediate arrays, bypassing the CVE-2026-14257 mitigation
- Upgraded the Go toolchain used to build the `innovation-sandbox-on-aws-account-cleaner` container image from 1.26.5 to 1.26.6, rebuilding `aws-nuke` against a patched Go standard library to mitigate:
  - [CVE-2026-39821](https://nvd.nist.gov/vuln/detail/CVE-2026-39821) — validation bypass / privilege escalation from failure to reject ASCII-only Punycode-encoded labels
  - [CVE-2026-33818](https://nvd.nist.gov/vuln/detail/CVE-2026-33818) — stack exhaustion in `encoding/asn1` when parsing deeply nested structures
  - [CVE-2026-46600](https://nvd.nist.gov/vuln/detail/CVE-2026-46600) — panic when parsing invalid SVCB/HTTPS DNS records
  - [CVE-2026-56853](https://nvd.nist.gov/vuln/detail/CVE-2026-56853) — missing `ReadHeaderTimeout` on the unencrypted HTTP/2 preface check in `net/http`
  - [CVE-2026-56859](https://nvd.nist.gov/vuln/detail/CVE-2026-56859) — stack exhaustion in `encoding/xml` from a reset recursion-depth counter
  - [CVE-2026-56862](https://nvd.nist.gov/vuln/detail/CVE-2026-56862) — unbounded post-handshake key derivation in `crypto/tls`

## [1.2.16] - 2026-08-10

### Security

- Upgraded `brace-expansion` to mitigate:
  - [CVE-2026-14257](https://nvd.nist.gov/vuln/detail/CVE-2026-14257) — denial of service via malformed expansion input
- Upgraded `fast-uri` to mitigate:
  - [CVE-2026-18446](https://nvd.nist.gov/vuln/detail/CVE-2026-18446) — host confusion via backslash in URI authority
- Upgraded `js-yaml` to mitigate:
  - [GHSA-5p4m-2wfm-xmqj](https://github.com/advisories/GHSA-5p4m-2wfm-xmqj) — quadratic CPU consumption in `!!omap` resolution
- Upgraded `nanoid` to mitigate:
  - [CVE-2026-67213](https://nvd.nist.gov/vuln/detail/CVE-2026-67213) — infinite loop in the custom alphabet code path
- Upgraded `pyasn1` in the AWS CLI Lambda layer via an `@aws-cdk/asset-awscli-v1` override to mitigate:
  - [CVE-2026-59884](https://nvd.nist.gov/vuln/detail/CVE-2026-59884)
  - [CVE-2026-59885](https://nvd.nist.gov/vuln/detail/CVE-2026-59885)
  - [CVE-2026-59886](https://nvd.nist.gov/vuln/detail/CVE-2026-59886)
- Updated `amazonlinux:2023-minimal` base image digest to mitigate:
  - `gawk`:
    - [CVE-2026-40467](https://nvd.nist.gov/vuln/detail/CVE-2026-40467)
    - [CVE-2026-40553](https://nvd.nist.gov/vuln/detail/CVE-2026-40553)
  - `glib2`:
    - [CVE-2026-16118](https://nvd.nist.gov/vuln/detail/CVE-2026-16118)
  - `python3`, `python3-libs`, `python-unversioned-command`:
    - [CVE-2026-15308](https://nvd.nist.gov/vuln/detail/CVE-2026-15308)
  - `rpm`, `rpm-libs`:
    - [CVE-2026-44605](https://nvd.nist.gov/vuln/detail/CVE-2026-44605)

## [1.2.15] - 2026-07-28

### Security

- Upgraded `postcss` to mitigate:
  - [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849) — path traversal in previous source map auto-loading (`sourceMappingURL`) leading to arbitrary `.map` file disclosure
- Refreshed npm dependencies to their latest in-range versions.
- Updated `amazonlinux:2023-minimal` base image digest to the latest available (routine hygiene; no outstanding high/critical OS CVEs).

### Fixed

- Updated `TagEditorField` to accommodate the `FieldArray` value/type export change introduced in `react-hook-form` 7.83.

## [1.2.14] - 2026-07-24

### Security

- Updated `amazonlinux:2023-minimal` base image digest to mitigate:
  - `python3`, `python-unversioned-command`, `python3-libs`:
    - [CVE-2026-0864](https://nvd.nist.gov/vuln/detail/CVE-2026-0864)
    - [CVE-2026-3276](https://nvd.nist.gov/vuln/detail/CVE-2026-3276)
    - [CVE-2026-9669](https://nvd.nist.gov/vuln/detail/CVE-2026-9669)
    - [CVE-2026-11940](https://nvd.nist.gov/vuln/detail/CVE-2026-11940)
    - [CVE-2026-11972](https://nvd.nist.gov/vuln/detail/CVE-2026-11972)
  - `krb5-libs`:
    - [CVE-2026-11850](https://nvd.nist.gov/vuln/detail/CVE-2026-11850)
  - `libacl`:
    - [CVE-2026-54369](https://nvd.nist.gov/vuln/detail/CVE-2026-54369)
    - [CVE-2026-54370](https://nvd.nist.gov/vuln/detail/CVE-2026-54370)
  - `glib2`:
    - [CVE-2026-58010](https://nvd.nist.gov/vuln/detail/CVE-2026-58010)
    - [CVE-2026-58011](https://nvd.nist.gov/vuln/detail/CVE-2026-58011)
    - [CVE-2026-58012](https://nvd.nist.gov/vuln/detail/CVE-2026-58012)
    - [CVE-2026-58013](https://nvd.nist.gov/vuln/detail/CVE-2026-58013)
    - [CVE-2026-58014](https://nvd.nist.gov/vuln/detail/CVE-2026-58014)
    - [CVE-2026-58015](https://nvd.nist.gov/vuln/detail/CVE-2026-58015)
    - [CVE-2026-58016](https://nvd.nist.gov/vuln/detail/CVE-2026-58016)
- Upgraded `aws-cdk-lib` to v2.262.0 to mitigate:
  - [CVE-2026-13760](https://nvd.nist.gov/vuln/detail/CVE-2026-13760) — OS Command Injection in NodejsFunction Docker Bundling
  - [CVE-2026-45149](https://nvd.nist.gov/vuln/detail/CVE-2026-45149) — DoS due to excessive memory allocation when expanding large numeric ranges (`brace-expansion`)
  - [CVE-2026-13149](https://nvd.nist.gov/vuln/detail/CVE-2026-13149) — DoS due to exponential-time complexity (`brace-expansion`)
- Upgraded `fast-uri` to mitigate:
  - [CVE-2026-13676](https://nvd.nist.gov/vuln/detail/CVE-2026-13676) — host confusion via failed IDN canonicalization
  - [CVE-2026-16221](https://nvd.nist.gov/vuln/detail/CVE-2026-16221) — host confusion via literal backslash authority delimiter
- Upgraded `immutable` to mitigate:
  - [CVE-2026-59879](https://nvd.nist.gov/vuln/detail/CVE-2026-59879) — `List` 32-bit trie overflow → unrecoverable DoS
  - [CVE-2026-59880](https://nvd.nist.gov/vuln/detail/CVE-2026-59880) — Hash-collision algorithmic complexity DoS in `Map`/`Set`
- Upgraded `js-yaml` to mitigate:
  - [CVE-2026-59869](https://nvd.nist.gov/vuln/detail/CVE-2026-59869) — DoS via crafted YAML documents
- Upgraded `body-parser` to mitigate:
  - [CVE-2026-12590](https://nvd.nist.gov/vuln/detail/CVE-2026-12590) — denial of service when invalid `limit` value silently disables size enforcement
- Upgraded `esbuild` to mitigate:
  - [GHSA-g7r4-m6w7-qqqr](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) — arbitrary file read when running dev server on Windows

## [1.2.13] - 2026-07-14

### Security

- Updated amazonlinux base image digest to mitigate:
  - `sqlite-libs`:
    - [CVE-2026-11822](https://nvd.nist.gov/vuln/detail/CVE-2026-11822)
    - [CVE-2026-11824](https://nvd.nist.gov/vuln/detail/CVE-2026-11824)
  - `expat`:
    - [CVE-2026-56132](https://nvd.nist.gov/vuln/detail/CVE-2026-56132)
    - [CVE-2026-56403](https://nvd.nist.gov/vuln/detail/CVE-2026-56403)
    - [CVE-2026-56406](https://nvd.nist.gov/vuln/detail/CVE-2026-56406)
    - [CVE-2026-56407](https://nvd.nist.gov/vuln/detail/CVE-2026-56407)
  - `libblkid`, `libmount`, `libuuid`, `util-linux-core`:
    - [CVE-2026-53615](https://nvd.nist.gov/vuln/detail/CVE-2026-53615)
  - `libxml2`:
    - [CVE-2026-6653](https://nvd.nist.gov/vuln/detail/CVE-2026-6653)
  - `python3`, `python-unversioned-command`:
    - [CVE-2026-8328](https://nvd.nist.gov/vuln/detail/CVE-2026-8328)
    - [CVE-2026-3446](https://nvd.nist.gov/vuln/detail/CVE-2026-3446)
    - [CVE-2026-7210](https://nvd.nist.gov/vuln/detail/CVE-2026-7210)
- Upgraded `aws-nuke` to v3.65.0 to mitigate:
  - [CVE-2026-39822](https://nvd.nist.gov/vuln/detail/CVE-2026-39822) (go/stdlib)
  - [CVE-2026-42505](https://nvd.nist.gov/vuln/detail/CVE-2026-42505) (go/stdlib)
- Upgraded `js-yaml` to mitigate [CVE-2026-53550](https://nvd.nist.gov/vuln/detail/CVE-2026-53550)

## [1.2.12] - 2026-06-26

### Security

- Updated amazonlinux base image digest to mitigate:
  - [CVE-2026-42504](https://nvd.nist.gov/vuln/detail/CVE-2026-42504) (golang)
  - [CVE-2026-49839](https://nvd.nist.gov/vuln/detail/CVE-2026-49839) (jq)
  - `openssl-libs`, `openssl-fips-provider-latest`:
    - [CVE-2026-34181](https://nvd.nist.gov/vuln/detail/CVE-2026-34181)
    - [CVE-2026-34182](https://nvd.nist.gov/vuln/detail/CVE-2026-34182)
    - [CVE-2026-34183](https://nvd.nist.gov/vuln/detail/CVE-2026-34183)
    - [CVE-2026-42768](https://nvd.nist.gov/vuln/detail/CVE-2026-42768)
    - [CVE-2026-45445](https://nvd.nist.gov/vuln/detail/CVE-2026-45445)
    - [CVE-2026-45447](https://nvd.nist.gov/vuln/detail/CVE-2026-45447)
  - [CVE-2026-8643](https://nvd.nist.gov/vuln/detail/CVE-2026-8643) (python3-pip, python3-pip-wheel)
- Added `form-data` override and upgraded `vite` to mitigate:
  - [CVE-2026-12143](https://nvd.nist.gov/vuln/detail/CVE-2026-12143) (form-data)
  - [CVE-2026-53571](https://nvd.nist.gov/vuln/detail/CVE-2026-53571) (vite)

## [1.2.11] - 2026-06-15

### Fixed

- BudgetProgressBar rendered an incorrect fill width; replaced the custom progress bar with the Cloudscape `ProgressBar` component ([#147](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/147))

### Security

- Upgraded `react-router` and `react-router-dom` to mitigate [CVE-2026-40181](https://nvd.nist.gov/vuln/detail/CVE-2026-40181)
- Updated amazonlinux base image digest to mitigate:
  - `jq`:
    - [CVE-2026-32316](https://nvd.nist.gov/vuln/detail/CVE-2026-32316)
    - [CVE-2026-33947](https://nvd.nist.gov/vuln/detail/CVE-2026-33947)
    - [CVE-2026-33948](https://nvd.nist.gov/vuln/detail/CVE-2026-33948)
    - [CVE-2026-39956](https://nvd.nist.gov/vuln/detail/CVE-2026-39956)
    - [CVE-2026-39979](https://nvd.nist.gov/vuln/detail/CVE-2026-39979)
    - [CVE-2026-40164](https://nvd.nist.gov/vuln/detail/CVE-2026-40164)
    - [CVE-2026-43894](https://nvd.nist.gov/vuln/detail/CVE-2026-43894)
    - [CVE-2026-43896](https://nvd.nist.gov/vuln/detail/CVE-2026-43896)
  - `libsolv`:
    - [CVE-2026-48863](https://nvd.nist.gov/vuln/detail/CVE-2026-48863)
    - [CVE-2026-48864](https://nvd.nist.gov/vuln/detail/CVE-2026-48864)
    - [CVE-2026-9149](https://nvd.nist.gov/vuln/detail/CVE-2026-9149)
    - [CVE-2026-9150](https://nvd.nist.gov/vuln/detail/CVE-2026-9150)
  - `perl-HTTP-Tiny`: [CVE-2026-7010](https://nvd.nist.gov/vuln/detail/CVE-2026-7010)
  - `perl` (and related modules): [CVE-2026-8376](https://nvd.nist.gov/vuln/detail/CVE-2026-8376)
  - `python3`, `python3-libs`, `python-unversioned-command`: [CVE-2026-6019](https://nvd.nist.gov/vuln/detail/CVE-2026-6019)

## [1.2.10] - 2026-05-28

### Security

- Upgraded `js-cookie` to mitigate [CVE-2026-46625](https://github.com/advisories/GHSA-qjx8-664m-686j)
- Upgraded `uuid` to mitigate [CVE-2026-41907](https://nvd.nist.gov/vuln/detail/CVE-2026-41907)
- Updated amazonlinux base image digest

## [1.2.9] - 2026-05-14

### Security

- Upgraded `fast-uri` to mitigate
  - [CVE-2026-6321](https://nvd.nist.gov/vuln/detail/CVE-2026-6321)
  - [CVE-2026-6322](https://nvd.nist.gov/vuln/detail/CVE-2026-6322)

## [1.2.8] - 2026-05-08

### Fixed

- Allow lease termination and freeze when user is deleted from IDC

### Security

- Updated amazonlinux base image digest to mitigate:
  - [CVE-2026-4046](https://nvd.nist.gov/vuln/detail/CVE-2026-4046) (glibc, glibc-common, glibc-minimal-langpack)
  - [CVE-2026-4786](https://nvd.nist.gov/vuln/detail/CVE-2026-4786) (python3, python3-libs, python-unversioned-command)
  - [CVE-2026-6100](https://nvd.nist.gov/vuln/detail/CVE-2026-6100) (python3, python3-libs, python-unversioned-command)

## [1.2.7] - 2026-04-27

### Security

- Upgraded `@xmldom/xmldom` to mitigate:
  - [CVE-2026-41672](https://github.com/advisories/GHSA-j759-j44w-7fr8)
  - [CVE-2026-41673](https://github.com/advisories/GHSA-2v35-w6hq-6mfw)
  - [CVE-2026-41674](https://github.com/advisories/GHSA-f6ww-3ggp-fr8h)
  - [CVE-2026-41675](https://github.com/advisories/GHSA-x6wf-f3px-wcqx)
- Upgraded `fast-xml-parser` to mitigate [CVE-2026-41650](https://github.com/advisories/GHSA-gh4j-gqv2-49f6)

## [1.2.6] - 2026-04-17

### Security

- Upgraded `libnghttp2` to mitigate [CVE-2026-27135](https://nvd.nist.gov/vuln/detail/CVE-2026-27135)
- Upgraded `openssl-fips-provider-latest` to mitigate:
  - [CVE-2026-28387](https://nvd.nist.gov/vuln/detail/CVE-2026-28387)
  - [CVE-2026-31790](https://nvd.nist.gov/vuln/detail/CVE-2026-31790)
- Upgraded `openssl-libs` to mitigate:
  - [CVE-2026-28387](https://nvd.nist.gov/vuln/detail/CVE-2026-28387)
  - [CVE-2026-31790](https://nvd.nist.gov/vuln/detail/CVE-2026-31790)
- Upgraded `python-unversioned-command` to mitigate [CVE-2026-4519](https://nvd.nist.gov/vuln/detail/CVE-2026-4519)
- Upgraded `python3` to mitigate [CVE-2026-4519](https://nvd.nist.gov/vuln/detail/CVE-2026-4519)
- Upgraded `python3-libs` to mitigate [CVE-2026-4519](https://nvd.nist.gov/vuln/detail/CVE-2026-4519)

## [1.2.5] - 2026-04-10

### Security

- Upgraded `vite` to mitigate:
  - [CVE-2026-39364](https://nvd.nist.gov/vuln/detail/CVE-2026-39364)
  - [CVE-2026-39363](https://nvd.nist.gov/vuln/detail/CVE-2026-39363)
  - [CVE-2026-39365](https://nvd.nist.gov/vuln/detail/CVE-2026-39365)
- Updated amazonlinux base image digest

## [1.2.4] - 2026-04-02

### Security

- Upgraded `aws-nuke` to mitigate:
  - [CVE-2026-25679](https://nvd.nist.gov/vuln/detail/CVE-2026-25679)
  - [CVE-2026-27137](https://nvd.nist.gov/vuln/detail/CVE-2026-27137)
- Upgraded `path-to-regexp` to mitigate:
  - [CVE-2026-4867](https://nvd.nist.gov/vuln/detail/CVE-2026-4867)
  - [CVE-2026-4926](https://nvd.nist.gov/vuln/detail/CVE-2026-4926)
- Upgraded `lodash` to mitigate [CVE-2026-4800](https://nvd.nist.gov/vuln/detail/CVE-2026-4800)

## [1.2.3] - 2026-03-26

### Security

- Upgraded `flatted` to mitigate [CVE-2026-33228](https://nvd.nist.gov/vuln/detail/CVE-2026-33228)
- Upgraded `fast-xml-parser` to mitigate [CVE-2026-33349](https://nvd.nist.gov/vuln/detail/CVE-2026-33349)

## [1.2.2] - 2026-03-19

### Security

- Upgraded `flatted` to mitigate [CVE-2026-32141](https://nvd.nist.gov/vuln/detail/CVE-2026-32141)
- Updated `fast-xml-parser` to address [CVE-2026-26278](https://github.com/advisories/GHSA-jmr7-xgp7-cmfj)

## [1.2.1] - 2026-03-05

### Security

- Upgraded `aws-nuke` to mitigate [CVE-2025-68121](https://nvd.nist.gov/vuln/detail/CVE-2025-68121)
- Upgraded `minimatch` to mitigate:
  - [CVE-2026-27903](https://nvd.nist.gov/vuln/detail/CVE-2026-27903)
  - [CVE-2026-27904](https://nvd.nist.gov/vuln/detail/CVE-2026-27904)
- Upgraded `serialize-javascript` to mitigate [GHSA-5c6j-r48x-rmvq](https://github.com/advisories/GHSA-5c6j-r48x-rmvq)
- Upgraded `fast-xml-parser` to mitigate [CVE-2026-27942](https://nvd.nist.gov/vuln/detail/CVE-2026-27942)

## [1.2.0] - 2026-02-25

### Added

- Blueprint management for registering, configuring, and tracking CloudFormation StackSets as reusable infrastructure templates ([#34](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/34))
  - Configurable deployment strategies with region targeting, concurrency controls, and failure tolerance
  - Automated blueprint deployment to sandbox accounts during lease provisioning, orchestrated through AWS Step Functions
  - `Provisioning` and `ProvisioningFailed` lease statuses to track blueprint deployment progress during lease approval
  - Deployment history per blueprint with health metrics (successful deployments, deployment history, last deployment time)
  - Blueprint management UI with registration wizard, detail view, deployment history visualization, and editing for basic details and deployment configuration
  - Blueprint association on lease templates, allowing administrators to attach or detach blueprints during template creation or update
- Dedicated detail and edit pages for leases and lease templates covering duration, budget, cost report, and blueprint settings
- Version update alert in the navigation bar when a newer version of the solution is available ([#45](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/45))
- AWS WAF logging to Amazon CloudWatch Logs and alarm on blocked requests
- Validation that the `InnovationSandbox-<namespace>-SandboxAccountRole` role exists in a sandbox account before starting cleanup, reducing unnecessary cleanup attempts

### Fixed

- Sorting on date and status columns in frontend tables by adding dedicated sorting comparators
- Cross-stack reference issue where updates to the account pool stack were not reflected in the compute stack due to deploy-time resolution

### Changed

- Lease approval workflow now supports two paths: immediate access (no blueprint) or deferred access after blueprint deployment completes
- Miscellaneous UX improvements to the frontend application

### Security

- Added JWT signature verification at Lambda middleware layer to prevent authentication bypass when API Gateway is bypassed ([#93](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/93))
- Upgraded `fast-xml-parser` to mitigate:
  - [CVE-2026-25896](https://nvd.nist.gov/vuln/detail/CVE-2026-25896)
  - [CVE-2026-26278](https://nvd.nist.gov/vuln/detail/CVE-2026-26278)
- Upgraded `ajv` to mitigate [CVE-2025-69873](https://nvd.nist.gov/vuln/detail/CVE-2025-69873)
- Upgraded `qs` to mitigate [CVE-2026-2391](https://nvd.nist.gov/vuln/detail/CVE-2026-2391)

## [1.1.8] - 2026-02-04

### Security

- Upgraded `aws-nuke` to mitigate:
  - [CVE-2025-61726](https://nvd.nist.gov/vuln/detail/CVE-2025-61726)
  - [CVE-2025-8732](https://nvd.nist.gov/vuln/detail/CVE-2025-8732)
  - [CVE-2025-61728](https://nvd.nist.gov/vuln/detail/CVE-2025-61728)
  - [CVE-2025-61730](https://nvd.nist.gov/vuln/detail/CVE-2025-61730)
- Upgraded `fast-xml-parser` to mitigate [CVE-2026-25128](https://nvd.nist.gov/vuln/detail/CVE-2026-25128)
- Upgraded `lodash` to mitigate [CVE-2025-13465](https://nvd.nist.gov/vuln/detail/CVE-2025-13465)

## [1.1.7] - 2026-01-20

### Fixed

- Upgraded `aws-nuke` to v3.63.2 to resolve discovery short-circuit behavior when encountering SCP-protected log groups

## [1.1.6] - 2026-01-12

### Security

- Upgraded `@remix-run/router` to mitigate [CVE-2026-22029](https://nvd.nist.gov/vuln/detail/CVE-2026-22029)
- Upgraded `glib2` to mitigate [CVE-2025-14087](https://nvd.nist.gov/vuln/detail/CVE-2025-14087)
- Upgraded `libcap` to mitigate:
  - [CVE-2025-61727](https://nvd.nist.gov/vuln/detail/CVE-2025-61727)
  - [CVE-2025-61729](https://nvd.nist.gov/vuln/detail/CVE-2025-61729)
- Upgraded `python3` to mitigate:
  - [CVE-2025-12084](https://nvd.nist.gov/vuln/detail/CVE-2025-12084)
  - [CVE-2025-13837](https://nvd.nist.gov/vuln/detail/CVE-2025-13837)
- Upgraded `python3-libs` to mitigate:
  - [CVE-2025-12084](https://nvd.nist.gov/vuln/detail/CVE-2025-12084)
  - [CVE-2025-13837](https://nvd.nist.gov/vuln/detail/CVE-2025-13837)
- Upgraded `python-unversioned-command` to mitigate:
  - [CVE-2025-12084](https://nvd.nist.gov/vuln/detail/CVE-2025-12084)
  - [CVE-2025-13837](https://nvd.nist.gov/vuln/detail/CVE-2025-13837)

## [1.1.5] - 2026-01-05

### Security

- Upgraded `qs` to mitigate [CVE-2025-15284](https://nvd.nist.gov/vuln/detail/CVE-2025-15284)

## [1.1.4] - 2025-12-16

### Security

- Upgraded `aws-nuke` to mitigate:
  - [CVE-2025-61729](https://nvd.nist.gov/vuln/detail/CVE-2025-61729)
  - [CVE-2025-61727](https://nvd.nist.gov/vuln/detail/CVE-2025-61727)

## [1.1.3] - 2025-12-10

### Security

- Upgraded `jws` to mitigate [CVE-2025-65945](https://nvd.nist.gov/vuln/detail/CVE-2025-65945)
- Upgraded `mdast-util-to-hast` to mitigate [CVE-2025-66400](https://nvd.nist.gov/vuln/detail/CVE-2025-66400)
- Upgraded `curl-minimal` to mitigate [CVE-2025-11563](https://explore.alas.aws.amazon.com/CVE-2025-11563.html)
- Upgraded `libcurl-minimal` to mitigate [CVE-2025-11563](https://explore.alas.aws.amazon.com/CVE-2025-11563.html)
- Upgraded `glib2` to mitigate [CVE-2025-13601](https://nvd.nist.gov/vuln/detail/CVE-2025-13601)
- Upgraded `python-unversioned-command` to mitigate [CVE-2025-6075](https://nvd.nist.gov/vuln/detail/CVE-2025-6075)
- Upgraded `python3-libs` to mitigate [CVE-2025-6075](https://nvd.nist.gov/vuln/detail/CVE-2025-6075)
- Upgraded `python3` to mitigate [CVE-2025-6075](https://nvd.nist.gov/vuln/detail/CVE-2025-6075)

## [1.1.2] - 2025-11-20

### Security

- Upgraded `js-yaml` to mitigate [CVE-2025-64718](https://nvd.nist.gov/vuln/detail/CVE-2025-64718)
- Upgraded `glob` to mitigate [CVE-2025-64756](https://nvd.nist.gov/vuln/detail/CVE-2025-64756)

## [1.1.1] - 2025-11-14

### Fixed

- Issue preventing cost report group from being set when `requireCostGroup` is set to `true` in AppConfig

### Security

- Upgraded `libcap` to mitigate:
  - [CVE-2025-58188](https://nvd.nist.gov/vuln/detail/CVE-2025-58188)
  - [CVE-2025-58185](https://nvd.nist.gov/vuln/detail/CVE-2025-58185)
  - [CVE-2025-58186](https://nvd.nist.gov/vuln/detail/CVE-2025-58186)
  - [CVE-2025-61723](https://nvd.nist.gov/vuln/detail/CVE-2025-61723)
  - [CVE-2025-61725](https://nvd.nist.gov/vuln/detail/CVE-2025-61725)

## [1.1.0] - 2025-10-29

### Added

- Lease unfreezing capability allowing users to reinstate frozen leases ([#42](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/42))
- Cost reporting groups feature for tracking and reporting costs by organizational groups ([#43](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/43))
- Lease assignment functionality allowing administrators and managers to assign leases to other users ([#44](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/44))
- Prioritization of accounts that have been used less recently when selecting an account to use in a lease
- Visibility configuration to set lease templates as PUBLIC or PRIVATE - PUBLIC templates are visible to all users, while PRIVATE templates are only accessible to Admin and Manager roles, enabling administrators to create restricted templates for specific use cases

### Fixed

- IP allow list configuration issues ([#35](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/35)) (@maniryu)
- Filtered out Credit and Refund entries from cost explorer queries for more accurate reporting ([#36](https://github.com/aws-solutions/innovation-sandbox-on-aws/pull/47)) (@RuidiH)
- Permission issue preventing deployment of IDC stack in delegated admin account
- Execution does not exist bug in account cleaner step function

### Security

- Upgraded `aws-nuke` to mitigate:
  - [CVE-2025-47906](https://nvd.nist.gov/vuln/detail/CVE-2025-47906)
  - [CVE-2025-47907](https://nvd.nist.gov/vuln/detail/CVE-2025-47907)
- Upgraded `vite` to mitigate [CVE-2025-62522](https://nvd.nist.gov/vuln/detail/CVE-2025-62522)
- Upgraded `python3-pip` to mitigate [CVE-2025-8869](https://nvd.nist.gov/vuln/detail/CVE-2025-8869)
- Upgraded `python3-pip-wheel` to mitigate [CVE-2025-8869](https://nvd.nist.gov/vuln/detail/CVE-2025-8869)
- Upgraded `openssl-libs` to mitigate:
  - [CVE-2025-9230](https://nvd.nist.gov/vuln/detail/CVE-2025-9230)
  - [CVE-2025-9231](https://nvd.nist.gov/vuln/detail/CVE-2025-9231)
- Upgraded `openssl-fips-provider-latest` to mitigate:
  - [CVE-2025-9230](https://nvd.nist.gov/vuln/detail/CVE-2025-9230)
  - [CVE-2025-9231](https://nvd.nist.gov/vuln/detail/CVE-2025-9231)
- Upgraded `brace-expansion` to mitigate [CVE-2025-5889](https://nvd.nist.gov/vuln/detail/CVE-2025-5889)

## [1.0.5] - 2025-10-09

### Fixed

- Disabled WAF SizeRestrictions_QUERYSTRING rule blocking legitimate AWS Organizations pagination tokens on GET /accounts/unregistered endpoint when handling large numbers of accounts (>20)

### Security

- Upgraded `expat` to mitigate [CVE-2025-59375](https://nvd.nist.gov/vuln/detail/CVE-2025-59375)

## [1.0.4] - 2025-08-22

### Added

- Conditional deployment of CloudFront access logs to support regions that don't support standard logging (legacy)
- Missing AppConfig Lambda layer extension ARN for eu-central-2 region

### Fixed

- Deployment failures in regions that don't support CloudFront standard access logging (legacy)

## [1.0.3] - 2025-07-25

### Security

- Upgraded `form-data` to mitigate [CVE-2025-7783](https://nvd.nist.gov/vuln/detail/CVE-2025-7783)
- Upgraded `@node-saml/passport-saml` to mitigate [CVE-2025-54369](https://nvd.nist.gov/vuln/detail/CVE-2025-54369)

### Removed

- Removed unused dependency `axios`

## [1.0.2] - 2025-06-25

### Fixed

- Cross account SSM GetParameter sdk call targeting incorrect accountId ([#9](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/9))

## [1.0.1] - 2025-06-19

### Added

- Optional CloudFormation parameters to the IDC stack for mapping user groups from external identity providers ([#2](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/2))

### Fixed

- High latency on APIs that consume the idc service layer code (idc-service.ts) due to dynamic lookup of user groups and permission sets ([#3](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/3))
- IDC Configuration custom resource failing deployment due to large number of groups and permission sets causing timeout ([#6](https://github.com/aws-solutions/innovation-sandbox-on-aws/issues/6))

### Security

- Upgraded `aws-nuke` to mitigate:
  - [CVE-2025-22874](https://nvd.nist.gov/vuln/detail/cve-2025-22874)
  - [CVE-2025-0913](https://nvd.nist.gov/vuln/detail/cve-2025-0913)
  - [CVE-2025-4673](https://nvd.nist.gov/vuln/detail/cve-2025-4673)
- Upgraded `brace-expansion` to mitigate [CVE-2025-5889](https://nvd.nist.gov/vuln/detail/CVE-2025-5889)

## [1.0.0] - 2025-05-22

### Added

- All files, initial version
