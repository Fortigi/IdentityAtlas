"""Tests for tools/baselines/loosening.py (#2017)."""
import importlib.util
import json
import os
import subprocess

import pytest

_HERE = os.path.dirname(os.path.abspath(__file__))
# Loaded by path, like tools/palette + tools/filesize, so the module name is unambiguous.
_spec = importlib.util.spec_from_file_location("baseline_loosening", os.path.join(_HERE, "loosening.py"))
lo = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(lo)

CEILING, FLOOR = lo.CEILING, lo.FLOOR


def found(base, head, direction=CEILING, **kw):
    return [(lo.describe(k), old, new) for k, old, new in lo.loosenings(base, head, direction, **kw)]


# ─── ceiling baselines ──────────────────────────────────────────────────────

def test_a_raised_entry_is_a_loosening():
    assert found({"files": {"a.jsx": 2}}, {"files": {"a.jsx": 5}}) == [("a.jsx", 2, 5)]


def test_a_file_added_back_is_a_loosening_from_zero():
    # The palette case the issue leads with: a file put back into the list.
    assert found({"files": {}}, {"files": {"app/ui/src/Foo.jsx": 3}}) == [("app/ui/src/Foo.jsx", 0, 3)]


def test_cleanups_report_nothing():
    base = {"files": {"a.jsx": 5, "b.jsx": 2}, "hexFiles": {"c.js": 1}}
    head = {"files": {"a.jsx": 3}, "hexFiles": {}}
    assert found(base, head) == []


def test_an_unchanged_baseline_reports_nothing():
    doc = {"_comment": "x", "ceiling": 1000, "files": {"a.ps1": 1200}}
    assert found(doc, doc) == []


def test_a_raised_scalar_ceiling_is_a_loosening():
    # filesize keeps a global ceiling; complexity keeps per-language thresholds.
    assert found({"ceiling": 1000, "files": {}}, {"ceiling": 1200, "files": {}}) == [("ceiling", 1000, 1200)]
    assert found({"thresholds": {"js": 15}}, {"thresholds": {"js": 20}}) == [("thresholds › js", 15, 20)]


def test_a_new_section_counts_like_any_other_entry():
    assert found({"files": {}}, {"files": {}, "hexFiles": {"x.js": 2}}) == [("hexFiles › x.js", 0, 2)]


def test_a_new_entry_at_zero_is_not_a_loosening():
    assert found({"files": {}}, {"files": {"a.jsx": 0}}) == []


def test_comments_and_settings_are_not_compared():
    base = {"_comment": "old words", "metric": "cyclomatic", "files": {}}
    head = {"_comment": "new words", "_hexComment": "more", "metric": "cognitive", "files": {}}
    assert found(base, head) == []


def test_nested_counts_are_compared_per_leaf():
    # docs-jargon and psscriptanalyzer nest a count per page / rule / name.
    base = {"files": {"x.ps1": {"PSAvoid": {"Foo": 1}}}}
    head = {"files": {"x.ps1": {"PSAvoid": {"Foo": 1, "Bar": 2}}}}
    assert found(base, head) == [("x.ps1 › PSAvoid › Bar", 0, 2)]


def test_per_unit_lists_compare_largest_first():
    # complexity keeps one number per over-threshold unit in a file.
    assert found({"files": {"a.jsx": [28]}}, {"files": {"a.jsx": [28]}}) == []
    assert found({"files": {"a.jsx": [28]}}, {"files": {"a.jsx": [17, 28]}}) == [("a.jsx › #2", 0, 17)]
    assert found({"files": {"a.jsx": [28, 22]}}, {"files": {"a.jsx": [28, 25]}}) == [("a.jsx › #2", 22, 25)]
    assert found({"files": {"a.jsx": [28, 22]}}, {"files": {"a.jsx": [26]}}) == []


def test_a_grandfather_list_that_gains_a_member_is_a_loosening():
    base = {"grandfathered": ["a.js", "b.js"]}
    assert found(base, {"grandfathered": ["a.js", "b.js", "c.js"]}) == [("c.js", 0, 1)]
    assert found(base, {"grandfathered": ["b.js"]}) == []


def test_a_list_holding_containers_is_refused_rather_than_misread():
    with pytest.raises(ValueError, match="nested containers"):
        lo.flatten({"files": [{"a": 1}]})


# ─── floor baselines ────────────────────────────────────────────────────────

def test_a_lowered_floor_is_a_loosening():
    assert found({"files": {"a.js": 90}}, {"files": {"a.js": 80}}, FLOOR) == [("a.js", 90, 80)]


def test_a_raised_or_new_floor_reports_nothing():
    assert found({"files": {"a.js": 80}}, {"files": {"a.js": 95, "b.js": 70}}, FLOOR) == []


def test_a_dropped_floor_is_a_loosening_while_its_file_exists():
    base, head = {"files": {"a.js": 90}}, {"files": {}}
    assert found(base, head, FLOOR, still_exists=lambda name: True) == [("a.js", 90, None)]
    # Deleting the source file takes its floor with it; that is not one.
    assert found(base, head, FLOOR, still_exists=lambda name: False) == []


def test_an_unknown_direction_is_refused():
    with pytest.raises(ValueError, match="unknown direction"):
        lo.loosenings({}, {}, "sideways")


# ─── reporting ──────────────────────────────────────────────────────────────

def test_report_names_the_file_and_old_to_new():
    found_ = lo.loosenings({"files": {}}, {"files": {"app/ui/src/components/Foo.jsx": 3}}, CEILING)
    annotations, summary = lo.report_lines(".ci/ui-palette-baseline.json", "palette baseline", found_)
    assert annotations == ["::warning file=.ci/ui-palette-baseline.json,title=palette baseline loosened::"
                           "app/ui/src/components/Foo.jsx 0 → 3"]
    assert summary == ["- ⚠ palette baseline loosened: `app/ui/src/components/Foo.jsx` 0 → 3"]


def test_report_shows_a_dropped_floor_as_a_dash():
    found_ = lo.loosenings({"files": {"a.js": 90}}, {"files": {}}, FLOOR)
    _, summary = lo.report_lines(".ci/coverage-baseline.json", "coverage floor", found_)
    assert summary == ["- ⚠ coverage floor loosened: `a.js` 90 → —"]


def test_annotation_data_is_escaped():
    found_ = [(("files", "100%\nfile"), 0, 1)]
    annotations, _ = lo.report_lines(".ci/x.json", "x", found_)
    assert annotations == ["::warning file=.ci/x.json,title=x loosened::100%25%0Afile 0 → 1"]


# ─── the declared list ──────────────────────────────────────────────────────

def test_every_ci_json_is_classified():
    # A new ratchet must say which way it may move before it lands.
    assert lo.unclassified() == []


def test_every_declared_baseline_exists_and_flattens():
    for path, (label, direction) in lo.BASELINES.items():
        assert os.path.exists(os.path.join(lo.REPO, path)), path
        assert direction in (CEILING, FLOOR), path
        assert label, path
        with open(os.path.join(lo.REPO, path), encoding="utf-8") as f:
            lo.flatten(json.load(f))   # must not raise


def test_unclassified_names_a_new_ci_file(tmp_path):
    ci = tmp_path / ".ci"
    ci.mkdir()
    for name in [*lo.BASELINES, *lo.NOT_BASELINES]:
        (tmp_path / name).write_text("{}")
    (ci / "new-ratchet-baseline.json").write_text("{}")
    assert lo.unclassified(str(tmp_path)) == [".ci/new-ratchet-baseline.json"]


# ─── end to end, against a throwaway repo ───────────────────────────────────

def _git(repo, *args):
    subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True)


def test_main_reports_against_the_base_commit(tmp_path, monkeypatch, capsys):
    repo = tmp_path
    (repo / ".ci").mkdir()
    (repo / "app.js").write_text("x")
    for path in [*lo.BASELINES, *lo.NOT_BASELINES]:
        (repo / path).write_text(json.dumps({"files": {}}))
    (repo / ".ci/coverage-baseline.json").write_text(json.dumps({"files": {"app.js": 90}}))
    _git(repo, "init", "-q")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base")
    base = subprocess.run(["git", "rev-parse", "HEAD"], cwd=repo, capture_output=True,
                          text=True, check=True).stdout.strip()

    (repo / ".ci/ui-palette-baseline.json").write_text(json.dumps({"files": {"Foo.jsx": 3}}))
    (repo / ".ci/coverage-baseline.json").write_text(json.dumps({"files": {"app.js": 85}}))
    summary = tmp_path / "summary.md"
    monkeypatch.setattr(lo, "REPO", str(repo))
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))

    assert lo.main(["--base", base]) == 0
    out = capsys.readouterr().out
    assert "::warning file=.ci/ui-palette-baseline.json,title=palette baseline loosened::Foo.jsx 0 → 3" in out
    assert "::warning file=.ci/coverage-baseline.json,title=coverage floor loosened::app.js 90 → 85" in out
    text = summary.read_text(encoding="utf-8")
    assert "This PR loosens 2 baseline entries" in text
    assert "- ⚠ palette baseline loosened: `Foo.jsx` 0 → 3" in text


def test_main_is_quiet_when_nothing_loosened(tmp_path, monkeypatch, capsys):
    repo = tmp_path
    (repo / ".ci").mkdir()
    for path in [*lo.BASELINES, *lo.NOT_BASELINES]:
        (repo / path).write_text(json.dumps({"files": {"a.jsx": 2}}))
    _git(repo, "init", "-q")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base")
    (repo / ".ci/ui-palette-baseline.json").write_text(json.dumps({"files": {}}))
    monkeypatch.setattr(lo, "REPO", str(repo))
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)

    assert lo.main(["--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "::warning" not in out
    assert "No shrink-only baseline was loosened." in out


def test_a_baseline_missing_at_the_base_reads_as_none(tmp_path, monkeypatch):
    repo = tmp_path
    (repo / ".ci").mkdir()
    (repo / "x").write_text("x")
    _git(repo, "init", "-q")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base")
    monkeypatch.setattr(lo, "REPO", str(repo))
    assert lo._read_base(".ci/ui-palette-baseline.json", "HEAD") is None
    with pytest.raises(RuntimeError, match="git show"):
        lo._read_base(".ci/ui-palette-baseline.json", "no-such-ref")


def test_a_new_baseline_gets_one_notice_not_a_warning_per_entry(tmp_path, monkeypatch, capsys):
    repo = tmp_path
    (repo / ".ci").mkdir()
    (repo / "x").write_text("x")
    _git(repo, "init", "-q")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base")
    (repo / ".ci/ui-palette-baseline.json").write_text(json.dumps({"files": {"A.jsx": 3, "B.jsx": 1}}))
    monkeypatch.setattr(lo, "REPO", str(repo))
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)

    assert lo.main(["--base", "HEAD"]) == 0
    out = capsys.readouterr().out
    assert "::warning" not in out
    assert out.count("::notice file=.ci/ui-palette-baseline.json,title=palette baseline added::") == 1
    assert "No shrink-only baseline was loosened." in out
