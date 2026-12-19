#!/usr/bin/env bash
# 2026-10-11: chainward is Flux-managed (homelab-k3s apps/chainward). Image rollouts and migrations now run through
# CI -> bump -> Flux (chart pre-upgrade hook). Do NOT use this script to roll images: drift detection reverts it.
# --migrate-only still works for an emergency out-of-band migration.
set -euo pipefail

# deploy.sh — ChainWard deploy orchestrator
#
# Single entry point for all production deploys. Prevents drift between
# main, GHCR images, and K8s by handling migrations and rollout atomically.
#
# Usage:
#   ./deploy/deploy.sh                          # deploy current HEAD
#   ./deploy/deploy.sh --tag abc1234            # deploy specific tag
#   ./deploy/deploy.sh --migrate-only           # apply pending migrations only
#   ./deploy/deploy.sh --skip-migrate           # skip migrations, just roll out
#   ./deploy/deploy.sh --dry-run                # preview without executing
#   ./deploy/deploy.sh --dry-run --tag abc1234  # preview specific tag

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

NAMESPACE="chainward"
REGISTRY="ghcr.io/saltxd"
ALL_SERVICES=(api web indexer acp-decoder)

# Parse args
TAG=""
MIGRATE_ONLY=false
SKIP_MIGRATE=false
DRY_RUN=false
ONLY=""
APPLY_CHART=false

while [[ $# -gt 0 ]]; do
  case $1 in
    --tag) TAG="$2"; shift 2 ;;
    --migrate-only) MIGRATE_ONLY=true; shift ;;
    --skip-migrate) SKIP_MIGRATE=true; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    --only) ONLY="$2"; shift 2 ;;
    --apply-chart) APPLY_CHART=true; shift ;;
    -h|--help)
      echo "Usage: deploy.sh [--tag SHA] [--migrate-only] [--skip-migrate] [--only api,web,...] [--apply-chart] [--dry-run]"
      echo ""
      echo "Options:"
      echo "  --tag SHA        Image tag to deploy (default: git short SHA of HEAD)"
      echo "  --migrate-only   Run migrations without rolling out images"
      echo "  --skip-migrate   Skip migrations, just roll out images"
      echo "  --only LIST      Comma-separated services to deploy (default: api,web,indexer,acp-decoder)"
      echo "  --apply-chart    Reconcile non-image chart resources (CronJobs, ConfigMaps,"
      echo "                   Services, Ingress, PrometheusRules) after image rollout."
      echo "                   Skips Deployments/StatefulSets/Secrets/Jobs to avoid stomping"
      echo "                   on the image rollout or one-time install resources."
      echo "  --dry-run        Print what would happen without executing"
      echo "  -h, --help       Show this help"
      exit 0
      ;;
    *) echo "Unknown arg: $1. Use --help for usage." >&2; exit 1 ;;
  esac
done

# 2026-10-11: chainward is a Flux HelmRelease (homelab-k3s apps/chainward). Image rollouts happen by pushing to main
# (CI bumps the HelmRelease); rollback = revert that bump commit in homelab-k3s. Flux drift detection reverts any
# `kubectl set image` or chart apply from here within minutes, so those paths are disabled.
if ! $MIGRATE_ONLY && ! $DRY_RUN; then
  echo "deploy.sh no longer rolls images: push to main (CI -> bump -> Flux), or revert the bump commit in" >&2
  echo "saltxd/homelab-k3s apps/chainward/helmrelease.yaml to roll back. Allowed here: --migrate-only, --dry-run." >&2
  exit 1
fi

# Resolve services to operate on
if [ -n "$ONLY" ]; then
  IFS=',' read -r -a SERVICES <<< "$ONLY"
  for svc in "${SERVICES[@]}"; do
    if [[ ! " ${ALL_SERVICES[*]} " =~ \ $svc\  ]]; then
      echo "Unknown service: $svc. Valid: ${ALL_SERVICES[*]}" >&2
      exit 1
    fi
  done
else
  SERVICES=("${ALL_SERVICES[@]}")
fi

# Default tag to current short SHA
if [ -z "$TAG" ]; then
  TAG=$(cd "$REPO_ROOT" && git rev-parse --short HEAD)
fi

echo "=== ChainWard Deploy ==="
echo "Tag:       $TAG"
echo "Namespace: $NAMESPACE"
echo "Time:      $(date -u '+%Y-%m-%d %H:%M:%S UTC')"
echo ""

# ─── Step 1: Wait for images to appear in GHCR ──────────────────────────────

POLL_INTERVAL=15   # seconds between checks
POLL_TIMEOUT=600   # 10 minutes max wait

if ! $MIGRATE_ONLY; then
  echo "--- Waiting for GHCR images ---"

  if $DRY_RUN; then
    for svc in "${SERVICES[@]}"; do
      echo "  [dry-run] Would wait for $REGISTRY/chainward-$svc:$TAG"
    done
    echo ""
  else
    ELAPSED=0
    PENDING=("${SERVICES[@]}")

    while [[ ${#PENDING[@]} -gt 0 ]]; do
      STILL_MISSING=()
      for svc in "${PENDING[@]}"; do
        IMAGE="$REGISTRY/chainward-$svc:$TAG"
        if docker manifest inspect "$IMAGE" &>/dev/null 2>&1; then
          echo "  OK  $IMAGE"
        else
          STILL_MISSING+=("$svc")
        fi
      done

      PENDING=("${STILL_MISSING[@]+"${STILL_MISSING[@]}"}")

      if [[ ${#PENDING[@]} -eq 0 ]]; then
        break
      fi

      if [[ $ELAPSED -ge $POLL_TIMEOUT ]]; then
        echo "" >&2
        echo "FATAL: Timed out after ${POLL_TIMEOUT}s waiting for images:" >&2
        for svc in "${PENDING[@]}"; do
          echo "  MISSING  $REGISTRY/chainward-$svc:$TAG" >&2
        done
        echo "" >&2
        echo "CI may have failed. Check https://github.com/saltxd/chainward/actions" >&2
        exit 1
      fi

      printf "  ...waiting for %s (%ds / %ds)\n" "${PENDING[*]}" "$ELAPSED" "$POLL_TIMEOUT"
      sleep "$POLL_INTERVAL"
      ELAPSED=$((ELAPSED + POLL_INTERVAL))
    done

    echo "  All images verified."
    echo ""
  fi
fi

# ─── Step 2: Run migrations ──────────────────────────────────────────────────

if ! $SKIP_MIGRATE; then
  echo "--- Running migrations ---"

  if $DRY_RUN; then
    echo "  [dry-run] Would create/update ConfigMap: chainward-base-schema"
    echo "  [dry-run] Would create/update ConfigMap: chainward-migrations"
    echo "  [dry-run] Would create/update ConfigMap: migration-runner"
    echo "  [dry-run] Would delete Job: chainward-migrate (if exists)"
    echo "  [dry-run] Would apply Job: chainward-migrate"
    echo "  [dry-run] Would wait for Job completion (5min timeout)"
  else
    # A parked copy of the release on another cluster has no database to migrate: refuse it before
    # creating anything there.
    ready="$(kubectl -n "$NAMESPACE" get deployment api -o 'jsonpath={.status.readyReplicas}' 2>/dev/null || true)"
    if [[ ! "$ready" =~ ^[1-9][0-9]*$ ]]; then
      echo "No ready api pod in namespace $NAMESPACE of the cluster kubectl points at: wrong cluster? Set KUBECONFIG and re-run." >&2
      exit 1
    fi

    # Create ConfigMaps from actual migration files
    echo "  Creating ConfigMap: chainward-base-schema"
    kubectl -n "$NAMESPACE" create configmap chainward-base-schema \
      --from-file="$SCRIPT_DIR/base-schema/" \
      --dry-run=client -o yaml | kubectl apply -f -

    echo "  Creating ConfigMap: chainward-migrations"
    kubectl -n "$NAMESPACE" create configmap chainward-migrations \
      --from-file="$REPO_ROOT/packages/db/src/migrations/" \
      --dry-run=client -o yaml | kubectl apply -f -

    echo "  Creating ConfigMap: migration-runner"
    kubectl -n "$NAMESPACE" create configmap migration-runner \
      --from-file=run-migrations.sh="$SCRIPT_DIR/run-migrations.sh" \
      --dry-run=client -o yaml | kubectl apply -f -

    # Delete old migration job if it exists
    echo "  Cleaning up old migration job..."
    kubectl -n "$NAMESPACE" delete job chainward-migrate --ignore-not-found

    # Apply migration job
    echo "  Starting migration job..."
    kubectl apply -f "$SCRIPT_DIR/migration-job.yaml"

    # Wait for completion (5 min timeout)
    echo "  Waiting for migration job to complete (timeout: 5m)..."
    if kubectl -n "$NAMESPACE" wait --for=condition=complete job/chainward-migrate --timeout=300s; then
      echo ""
      echo "  --- Migration logs ---"
      kubectl -n "$NAMESPACE" logs job/chainward-migrate
      echo "  --- End migration logs ---"
      echo ""
      echo "  Migrations complete."
    else
      echo ""
      echo "  --- Migration logs (FAILURE) ---"
      kubectl -n "$NAMESPACE" logs job/chainward-migrate >&2
      echo "  --- End migration logs ---"
      echo ""
      echo "FATAL: Migration job failed or timed out!" >&2
      echo "Fix the migration issue before proceeding. The app deployments were NOT changed." >&2
      exit 1
    fi
  fi
  echo ""
fi

if $MIGRATE_ONLY; then
  echo "=== Migration-only run complete ==="
  exit 0
fi

# ─── Step 3: Roll out deployments ────────────────────────────────────────────

echo "--- Rolling out deployments ---"
for svc in "${SERVICES[@]}"; do
  IMAGE="$REGISTRY/chainward-$svc:$TAG"
  if $DRY_RUN; then
    echo "  [dry-run] kubectl -n $NAMESPACE set image deployment/$svc $svc=$IMAGE"
  else
    if ! kubectl -n "$NAMESPACE" get "deployment/$svc" &>/dev/null; then
      echo "  SKIP $svc (deployment not found — acpDecoder.enabled may be false)"
      continue
    fi
    kubectl -n "$NAMESPACE" set image "deployment/$svc" "$svc=$IMAGE"
    echo "  UPDATED  $svc -> $IMAGE"
  fi
done
echo ""

# ─── Step 4: Wait for rollouts ───────────────────────────────────────────────

if ! $DRY_RUN; then
  echo "--- Waiting for rollouts ---"
  for svc in "${SERVICES[@]}"; do
    if ! kubectl -n "$NAMESPACE" get "deployment/$svc" &>/dev/null; then
      echo "  SKIP $svc (deployment not found)"
      continue
    fi
    if kubectl -n "$NAMESPACE" rollout status "deployment/$svc" --timeout=120s; then
      echo "  OK  $svc"
    else
      echo "  WARN  $svc rollout not ready after 2m — check manually" >&2
    fi
  done
  echo ""
fi

# ─── Step 5: Reconcile non-image chart resources ────────────────────────────
#
# deploy.sh's main loop only does `kubectl set image` on Deployments — so any
# template change in the Helm chart that isn't a Deployment (CronJobs,
# ConfigMaps, Services, Ingress, PrometheusRules, etc.) sits in git unmerged
# to the cluster until someone runs helm upgrade manually. That's how the
# chainward-prober drift bug on 2026-05-15 happened: the SQL fix was in git
# for weeks but the deployed CronJob still had `FROM agents` (table doesn't
# exist) and a try-or-suppress wrapper that hid the error.
#
# --apply-chart reconciles those resources by rendering the chart and applying
# everything EXCEPT workloads (Deployment/StatefulSet — owned by the image
# rollout above) and Secrets/Jobs (managed manually / one-time install).

if $APPLY_CHART; then
  echo "--- Reconciling chart (non-image resources) ---"
  if ! command -v yq >/dev/null 2>&1; then
    echo "  FATAL: yq not found on \$PATH (required for chart reconcile)." >&2
    exit 1
  fi

  CHART_DIR="$REPO_ROOT/deploy/helm/chainward"
  RENDER_FILTER='select(.kind != "Deployment" and .kind != "StatefulSet" and .kind != "Secret" and .kind != "Job")'

  if $DRY_RUN; then
    echo "  [dry-run] Would render $CHART_DIR and apply non-workload resources:"
    helm template chainward "$CHART_DIR" -n "$NAMESPACE" \
      | yq "$RENDER_FILTER" \
      | yq '.kind + " " + .metadata.name' \
      | sed 's/^/    /'
  else
    helm template chainward "$CHART_DIR" -n "$NAMESPACE" \
      | yq "$RENDER_FILTER" \
      | kubectl apply -f -
  fi
  echo ""
fi

# ─── Step 6: Verify health ───────────────────────────────────────────────────

if ! $DRY_RUN; then
  echo "--- Health checks (waiting 5s for settle) ---"
  sleep 5

  # External health checks
  if curl -sf "https://api.chainward.ai/api/health" -o /dev/null 2>&1; then
    echo "  OK  api.chainward.ai/api/health"
  else
    echo "  WARN  api.chainward.ai/api/health unreachable"
  fi

  if curl -sf "https://chainward.ai/api/observatory" -o /dev/null 2>&1; then
    echo "  OK  chainward.ai/api/observatory"
  else
    echo "  WARN  chainward.ai/api/observatory unreachable"
  fi

  # Sign-in the way real users do: an EOA and an undeployed Coinbase Smart
  # Wallet (ERC-6492), tampered messages refused, a registered agent gets its
  # history backfilled. Smart-wallet login and the backfill were broken for
  # months without anything noticing; this keeps both honest after every api
  # or indexer rollout. SKIP_LOGIN_SMOKE=1 to skip.
  if [[ " ${SERVICES[*]} " == *" api "* || " ${SERVICES[*]} " == *" indexer "* ]] && [[ -z "${SKIP_LOGIN_SMOKE:-}" ]]; then
    echo ""
    echo "--- Login smoke (apps/api/scripts/login-smoke.mts) ---"
    if (cd "$REPO_ROOT/apps/api" && npx tsx scripts/login-smoke.mts 2>&1 | grep -v -i deprecation | sed 's/^/  /'); then
      :
    else
      echo "  FAIL  login smoke failed: sign-in is broken for real users. Fix before leaving this deploy."
      exit 1
    fi
  fi

  # Show current image versions
  echo ""
  echo "--- Current images ---"
  kubectl -n "$NAMESPACE" get deploy "${SERVICES[@]}" \
    -o custom-columns="DEPLOYMENT:.metadata.name,IMAGE:.spec.template.spec.containers[0].image,READY:.status.readyReplicas"
fi

echo ""
echo "=== Deploy complete: $TAG ==="
