import copy
import hashlib
import hmac
import json

import pytest

from crashfix import handoff, runner
from crashfix.harness import HarnessError, Worker, manifest_digest
from crashfix.verification import read_proof, request_for
from test_runner import ALERT, SETTINGS, GitHub, Logging, Model, PARENT, RUN
from test_publish import HEAD, TEST, proposal


REGRESSION_CLASS = "CounterTest"
BASELINE_CLASS = "example.CounterExistingTest"
EXCLUDED_CHECKS = ["original-apk-avd-replay", "full-android-build"]


class Response:
    def __init__(self, value, status=200):
        self.value = value
        self.status_code = status
        self.content = json.dumps(value).encode()

    def json(self):
        if isinstance(self.value, str):
            raise ValueError("malformed secret response")
        return self.value


class Session:
    def __init__(self, value=None, status=200):
        self.value, self.status, self.calls = value, status, []

    def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        return Response(self.value, self.status)


@pytest.fixture
def delegated(monkeypatch):
    monkeypatch.setenv("HARNESS_RUN_ID", "wf-" + "a" * 64)
    monkeypatch.setenv("HARNESS_WORKER_ORIGIN", "https://trusted.example")
    monkeypatch.setenv("HARNESS_CALLBACK_SECRET", "private-callback-secret")
    monkeypatch.setenv("GITHUB_RUN_ID", "123")
    monkeypatch.setenv("GITHUB_RUN_ATTEMPT", "1")
    monkeypatch.setenv("GITHUB_SHA", "f" * 40)
    monkeypatch.setenv("CRASHLYTICS_GITHUB_APP_PRIVATE_KEY", "test-encryption-key")


def receipt(phase, status="recorded"):
    return {"version": 1, "status": status, "runId": "wf-" + "a" * 64, "phase": phase}


def test_callback_binds_exact_method_path_body_run_and_phase(delegated, monkeypatch):
    monkeypatch.setattr("crashfix.harness.time.time", lambda: 123456)
    session = Session(receipt("failure"))
    worker = Worker(ALERT, SETTINGS, session=session)
    worker.request("POST", "failure", {"code": "analysis-failed"})
    method, url, sent = session.calls[0]
    path = "/workflow/runs/" + worker.run_id + "/failure"
    assert method == "POST" and url == "https://trusted.example" + path
    expected = hmac.new(b"private-callback-secret", b"123456.POST." + path.encode() + b"." + sent["data"], hashlib.sha256).hexdigest()
    assert sent["headers"]["X-Koin-Signature"] == expected
    body = json.loads(sent["data"])
    assert body["identity"] == f"crashlytics/kap-chat/{ALERT.app_id}/issue"
    assert body["githubRunId"] == "123" and body["githubHeadSha"] == "f" * 40
    assert body["githubRunAttempt"] == 1 and "secret" not in body
    assert sent["allow_redirects"] is False


@pytest.mark.parametrize("response,status", [
    ({"error": "private data"}, 200), (receipt("publication"), 200),
    (dict(receipt("failure"), runId="wf-other"), 200),
    (dict(receipt("failure"), status="error"), 200), ("malformed", 200),
    (receipt("failure"), 302), (receipt("failure"), 401), (receipt("failure"), 503),
])
def test_callback_errors_never_look_recorded_or_retry(delegated, response, status):
    session = Session(response, status)
    with pytest.raises(HarnessError) as error:
        Worker(ALERT, SETTINGS, session=session).request("POST", "failure", {"code": "analysis-failed"})
    assert "private data" not in str(error.value)
    assert len(session.calls) == 1


def test_evidence_receipt_contains_real_occurrence_not_delivery_and_no_plaintext(delegated, tmp_path):
    bundle = runner.collect(ALERT, SETTINGS, github=GitHub(), logging_session=Logging())
    artifact = tmp_path / "evidence.enc"
    handoff.seal(bundle, artifact, purpose="evidence")
    session = Session(receipt("evidence"))
    Worker(ALERT, SETTINGS, session=session).record_evidence(bundle, artifact)
    body = json.loads(session.calls[0][2]["data"])
    assert body["nativeEventId"] == "occurrence" and body["nativeEventId"] != ALERT.alert_id
    assert body["evidenceSha256"] == hashlib.sha256(artifact.read_bytes()).hexdigest()
    assert body["sourceSha"] is None
    assert "breadcrumbs" not in body and "event" not in body
    assert b"occurrence" not in artifact.read_bytes()


@pytest.mark.parametrize("kind", ["fatal", "nonfatal", "anr", "regression", "velocity"])
def test_native_dispatch_kinds_and_json_remain_compatible(kind):
    value = json.loads(ALERT.to_json())
    value["kind"] = kind
    alert = type(ALERT).from_input(value)
    bundle = runner.collect(alert, SETTINGS, github=GitHub(), logging_session=Logging())
    assert bundle["event"]["eventId"] == "occurrence"
    assert json.loads(alert.to_json()) == value


def test_legacy_checkpoint_reports_unbound_without_inventing_manifest(delegated):
    session = Session(receipt("failure"))
    Worker(ALERT, SETTINGS, session=session).publication({"verification": None})
    body = json.loads(session.calls[0][2]["data"])
    assert body["code"] == "legacy-publication-unbound" and "manifestSha256" not in body


def test_independent_request_comes_from_immutable_published_manifest(monkeypatch):
    monkeypatch.setenv("CRASHLYTICS_OPENAI_API_KEY", "isolated-model-key")
    result = runner.run(ALERT, SETTINGS, github=GitHub(), logging_session=Logging(), model_session=Model(), run_url=RUN)
    request = request_for(result, GitHub.repository)
    assert request["source"] == "crashlytics" and request["baseSha"] == PARENT and request["headSha"] == HEAD
    assert request["regression_tests"][0]["className"] == REGRESSION_CLASS
    assert {entry["path"]: entry["sha256"] for entry in request["manifest"]} == {
        item["path"]: hashlib.sha256(item["content"].encode()).hexdigest() for item in proposal()["files"]}


@pytest.mark.parametrize("invalid", ["missing", "wrong-head", "wrong-manifest", "empty-pass", "missing-coverage"])
def test_independent_missing_or_mismatched_proof_is_truthful_and_nonblocking(tmp_path, invalid):
    request = {"source": "crashlytics", "baseSha": PARENT, "headSha": HEAD, "manifest": [{"path": TEST, "sha256": "a" * 64}],
               "regression_tests": [{"path": TEST, "className": REGRESSION_CLASS, "behavior": "Disposed state"}]}
    path = tmp_path / "proof.json"
    proof = {"state": "passed", "baseSha": PARENT, "headSha": HEAD,
             "manifestSha256": manifest_digest(request["manifest"]),
             "passedChecks": ["base-fail-fixed-pass:" + REGRESSION_CLASS, "preserved-behavior:" + BASELINE_CLASS, "relevant-static-build"],
             "unverifiedChecks": EXCLUDED_CHECKS}
    if invalid == "wrong-head": proof["headSha"] = "e" * 40
    if invalid == "wrong-manifest": proof["manifestSha256"] = "b" * 64
    if invalid == "empty-pass": proof["passedChecks"] = []
    if invalid == "missing-coverage": proof.pop("unverifiedChecks")
    if invalid != "missing": path.write_text(json.dumps(proof))
    result = read_proof(path, request)
    assert result["state"] == "unverified" and result["passedChecks"] == []
    assert result["headSha"] == HEAD


def test_failed_independent_check_is_recorded_after_actual_publication(monkeypatch, delegated, tmp_path):
    monkeypatch.setenv("CRASHLYTICS_OPENAI_API_KEY", "isolated-model-key")
    github = GitHub()
    result = runner.run(ALERT, SETTINGS, github=github, logging_session=Logging(), model_session=Model(), run_url=RUN)
    before = copy.deepcopy(github.prs)
    session = Session(receipt("verification"))
    proof = {"state": "failed", "baseSha": PARENT, "headSha": HEAD,
             "manifestSha256": manifest_digest(result["verification"]["manifest"]),
             "passedChecks": [], "unverifiedChecks": EXCLUDED_CHECKS + ["regression"]}
    Worker(ALERT, SETTINGS, session=session).verification(proof)
    assert github.prs == before and github.prs["develop"]["state"] == "open"
    assert json.loads(session.calls[0][2]["data"])["status"] == "failed"


def test_old_checkpoint_without_verifier_metadata_resumes_read_only(monkeypatch):
    monkeypatch.setenv("CRASHLYTICS_OPENAI_API_KEY", "isolated-model-key")
    github, model = GitHub(), Model()
    first = runner.run(ALERT, SETTINGS, github=github, logging_session=Logging(), model_session=model, run_url=RUN)
    old_metadata = json.loads(github.note_content)
    old_metadata.pop("verification")
    github.note_content = json.dumps(old_metadata)
    old_note, old_prs = github.note_content, copy.deepcopy(github.prs)
    monkeypatch.setenv("GITHUB_RUN_ATTEMPT", "2")
    resumed = runner.run(ALERT, SETTINGS, github=github, model_session=model, run_url=RUN)
    assert resumed["head_sha"] == first["head_sha"] and resumed["verification"] is None
    assert github.note_content == old_note and github.prs == old_prs
    assert len(model.requests) == 1
    assert not any("/comments" in path for _, path, _ in github.calls)


def test_scoped_independent_proof_preserves_excluded_checks_without_claiming_them(tmp_path):
    request = {"source": "crashlytics", "baseSha": PARENT, "headSha": HEAD, "manifest": [{"path": TEST, "sha256": "a" * 64}],
               "regression_tests": [{"path": TEST, "className": REGRESSION_CLASS, "behavior": "Disposed state"}]}
    proof = {"state": "passed", "baseSha": PARENT, "headSha": HEAD,
             "manifestSha256": manifest_digest(request["manifest"]),
             "passedChecks": ["base-fail-fixed-pass:" + REGRESSION_CLASS, "preserved-behavior:" + BASELINE_CLASS, "relevant-static-build"],
             "unverifiedChecks": EXCLUDED_CHECKS}
    path = tmp_path / "proof.json"
    path.write_text(json.dumps(proof))
    assert read_proof(path, request) == proof
    proof["passedChecks"] = ["success"]
    path.write_text(json.dumps(proof))
    assert read_proof(path, request)["state"] == "unverified"


def test_kotlin_escaped_package_is_preserved_in_independent_junit_selector(monkeypatch):
    monkeypatch.setenv("CRASHLYTICS_OPENAI_API_KEY", "isolated-model-key")
    value = proposal()
    value["files"][1]["content"] = "package `in`.koreatech.koin\n" + value["files"][1]["content"]
    result = runner.run(ALERT, SETTINGS, github=GitHub(), logging_session=Logging(),
                        model_session=Model(value), run_url=RUN)
    assert result["verification"]["regression_tests"][0]["className"] == "in.koreatech.koin.CounterTest"


def test_rerun_callback_keeps_native_source_and_run_binding(delegated, monkeypatch):
    monkeypatch.setenv("GITHUB_RUN_ATTEMPT", "2")
    session = Session(receipt("failure", "duplicate"))
    worker = Worker(ALERT, SETTINGS, session=session)
    worker.request("POST", "failure", {"code": "analysis-failed", "identity": "forged"})
    sent = session.calls[0][2]
    assert json.loads(sent["data"])["identity"] == f"crashlytics/kap-chat/{ALERT.app_id}/issue"
    assert json.loads(sent["data"])["githubRunAttempt"] == 2
    assert sent["headers"]["X-Koin-GitHub-Run-Attempt"] == "2"


@pytest.mark.parametrize("state,exit_code", [("failed", 1), ("unverified", 0)])
def test_workflow_reporting_keeps_published_prs_and_records_real_verifier_outcome(
        monkeypatch, delegated, tmp_path, state, exit_code):
    from crashfix import verification
    monkeypatch.setenv("CRASHLYTICS_OPENAI_API_KEY", "isolated-model-key")
    monkeypatch.setenv("CRASHLYTICS_ALERT", ALERT.to_json())
    monkeypatch.setattr(verification, "load_settings", lambda: SETTINGS)
    github = GitHub()
    published = runner.run(ALERT, SETTINGS, github=github, logging_session=Logging(), model_session=Model(), run_url=RUN)
    immutable_prs = copy.deepcopy(github.prs)
    artifact, request_path, proof_path = (tmp_path / name for name in ("publication.enc", "input.json", "proof.json"))
    handoff.seal({"alert_identity": ALERT.identity, "publication": published}, artifact, purpose="publication")
    request = request_for(published, github.repository)
    if state == "failed":
        proof_path.write_text(json.dumps({"state": "failed", "baseSha": PARENT, "headSha": HEAD,
            "manifestSha256": manifest_digest(request["manifest"]), "passedChecks": [],
            "unverifiedChecks": EXCLUDED_CHECKS + ["regression"]}))
    recorded = []
    monkeypatch.setattr(Worker, "verification", lambda self, value: recorded.append(value))
    monkeypatch.setattr("sys.argv", ["verification", "report",
        "--publication", str(artifact), "--input", str(request_path), "--output", str(proof_path)])
    assert verification.main() == exit_code
    assert recorded[0]["state"] == state
    assert json.loads(proof_path.read_text())["state"] == state
    assert github.prs == immutable_prs and github.prs["develop"]["state"] == "open"


@pytest.mark.parametrize("missing", ["regression", "baseline", "build", "excluded-check", "excluded-passed"])
def test_passed_verifier_proof_requires_real_base_fix_baseline_and_build_checks(tmp_path, missing):
    request = {"source": "crashlytics", "baseSha": PARENT, "headSha": HEAD,
               "manifest": [{"path": TEST, "sha256": "a" * 64}],
               "regression_tests": [{"path": TEST, "className": REGRESSION_CLASS, "behavior": "Updated state"}]}
    checks = ["base-fail-fixed-pass:" + REGRESSION_CLASS, "preserved-behavior:" + BASELINE_CLASS, "relevant-static-build"]
    excluded = list(EXCLUDED_CHECKS)
    if missing == "regression":
        checks.remove("base-fail-fixed-pass:" + REGRESSION_CLASS)
    elif missing == "baseline":
        checks[1] = "preserved-behavior:" + REGRESSION_CLASS
    elif missing == "build":
        checks.remove("relevant-static-build")
    elif missing == "excluded-check":
        excluded.remove("original-apk-avd-replay")
    else:
        checks.append("original-apk-avd-replay")
    path = tmp_path / "proof.json"
    path.write_text(json.dumps({"state": "passed", "baseSha": PARENT, "headSha": HEAD,
        "manifestSha256": manifest_digest(request["manifest"]), "passedChecks": checks, "unverifiedChecks": excluded}))
    assert read_proof(path, request)["state"] == "unverified"


def test_android_verifier_request_uses_trusted_source_binding(monkeypatch):
    monkeypatch.setenv("CRASHLYTICS_OPENAI_API_KEY", "isolated-model-key")
    class ProductionGitHub(GitHub):
        repository = "BCSDLab/KOIN_ANDROID"
    github = ProductionGitHub()
    published = runner.run(ALERT, SETTINGS, github=github, logging_session=Logging(),
                           model_session=Model(), run_url=RUN)
    request = request_for(published, github.repository)
    assert request["source"] == "crashlytics" and request["repository"] == github.repository
    assert request["regression_tests"][0]["className"] == REGRESSION_CLASS
