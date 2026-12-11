"""Trusted workflow bridge: prepare an immutable request, report actual proof only."""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path

from .config import APP_REPOSITORY, load_settings
from .handoff import unseal
from .harness import Worker, manifest_digest
from .models import Alert


def request_for(publication, repository):
    proof = publication.get("verification")
    return {"source": "crashlytics", "repository": repository, "baseSha": publication["base_sha"], "headSha": publication["head_sha"],
            "manifest": proof["manifest"] if proof else [], "regression_tests": proof["regression_tests"] if proof else []}


def read_proof(path, request):
    regression_classes = {test["className"] for test in request.get("regression_tests", [])}
    expected_checks = {"base-fail-fixed-pass:" + name for name in regression_classes}
    exclusions = {"original-apk-avd-replay", "full-android-build"}
    fallback = {"state": "unverified", "baseSha": request["baseSha"], "headSha": request["headSha"],
                "manifestSha256": manifest_digest(request["manifest"]), "passedChecks": [],
                "unverifiedChecks": sorted(exclusions | {"independent-verifier"}),
                "reason": "Trusted verifier did not produce a bound proof"}
    if not path.is_file() or path.stat().st_size > 128 * 1024:
        return fallback
    try:
        value = json.loads(path.read_text())
        if (not isinstance(value, dict) or value.get("state") not in {"passed", "failed", "unverified"}
                or any(value.get(key) != fallback[key] for key in ("baseSha", "headSha", "manifestSha256"))
                or not isinstance(value.get("unverifiedChecks"), list)
                or any(not isinstance(check, str) or len(check) > 200 for check in value["unverifiedChecks"])
                or not isinstance(value.get("passedChecks"), list)
                or any(not isinstance(check, str) or not re.fullmatch(r"[A-Za-z0-9_$.:/ -]{1,160}", check) for check in value["passedChecks"])
                or not exclusions.issubset(value["unverifiedChecks"])
                or exclusions.intersection(value["passedChecks"])
                or (value["state"] == "passed" and (not expected_checks
                    or not expected_checks.issubset(value["passedChecks"])
                    or not any(check.startswith("preserved-behavior:")
                        and check.removeprefix("preserved-behavior:") not in regression_classes
                        and re.fullmatch(r"[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+", check.removeprefix("preserved-behavior:"))
                        for check in value["passedChecks"])
                    or "relevant-static-build" not in value["passedChecks"]))):
            return fallback
        return value
    except (ValueError, OSError):
        return fallback


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("prepare", "report"))
    parser.add_argument("--publication", type=Path, required=True)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    alert = Alert.from_input(os.environ["CRASHLYTICS_ALERT"])
    settings = load_settings()
    envelope = unseal(args.publication, purpose="publication")
    if envelope.get("alert_identity") != alert.identity:
        raise ValueError("Publication belongs to another alert")
    publication = envelope["publication"]
    request = request_for(publication, APP_REPOSITORY)
    if args.mode == "prepare":
        args.input.write_text(json.dumps(request, separators=(",", ":")))
        if os.environ.get("GITHUB_OUTPUT"):
            with Path(os.environ["GITHUB_OUTPUT"]).open("a") as stream:
                for key, value in (("repository", request["repository"]), ("base", request["baseSha"]), ("head", request["headSha"])):
                    if not re.fullmatch(r"[A-Za-z0-9_./-]+", value):
                        raise ValueError("Invalid immutable verification descriptor")
                    stream.write(f"{key}={value}\n")
        return 0
    proof = read_proof(args.output, request)
    args.output.write_text(json.dumps(proof, separators=(",", ":")))
    if publication.get("verification"):
        Worker(alert, settings).verification(proof)
    print("Independent verification: " + proof["state"])
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as stream:
            stream.write("## Independent post-publication verification\n\n" + proof["state"] + "\n")
    return 1 if proof["state"] == "failed" else 0


if __name__ == "__main__":
    raise SystemExit(main())
