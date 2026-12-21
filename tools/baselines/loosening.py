#!/usr/bin/env python3
"""Flag a PR that loosens a shrink-only baseline (#2017).

Every ratchet under `.ci/` can be loosened on purpose (`--update --allow-increase`
and friends), and a code owner reviews every PR, so a loosening is reviewed in
principle. In practice a one-line baseline bump inside a 30-file diff is easy to
miss, and for the palette baseline it is also silent in a second way:
`app/ui/eslint.config.js` derives the `local/no-raw-palette` ignores from it, so
a file added back there is exempted from the lint rule too.

This compares each baseline with the PR's base and reports what got looser, as a
warning annotation and as a line in the job summary, e.g.

    ⚠ palette baseline loosened: app/ui/src/components/Foo.jsx 0 → 3

A cleanup that tightens a baseline (lower a ceiling, drop a grandfathered entry,
raise a coverage floor) reports nothing. Warn-only: it never fails the build.

One helper for every baseline, not one per ratchet. What "looser" means is the
one thing that differs, so each baseline declares it once, in BASELINES:

  ceiling  the numbers are maxima (violations, lengths, complexity, counts):
           a number that rises, or a new entry, is a loosening. A grandfather
           LIST is a ceiling too: a new member is a loosening.
  floor    the numbers are minima (coverage): a number that falls, or an
           entry that disappears while its file still exists, is a loosening.
           (Deleting a source file takes its floor with it; that is not one.)

Keys starting with `_` are comments, and strings or booleans are settings
rather than measurements, so neither is compared. A baseline under `.ci/` that
is in neither BASELINES nor NOT_BASELINES fails test_loosening.py, so a new
ratchet cannot land without saying which way it is allowed to move.

Usage (CI passes the PR's base commit):

    python3 tools/baselines/loosening.py --base <sha>
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))

CEILING = "ceiling"
FLOOR = "floor"

# path (from the repo root) → (what a reviewer calls it, which way is looser)
BASELINES = {
    ".ci/ui-palette-baseline.json": ("palette baseline", CEILING),
    ".ci/ui-controls-baseline.json": ("controls baseline", CEILING),
    ".ci/filesize-baseline.json": ("file-length baseline", CEILING),
    ".ci/complexity-baseline.json": ("cyclomatic complexity baseline", CEILING),
    ".ci/cognitive-baseline.json": ("cognitive complexity baseline", CEILING),
    ".ci/psscriptanalyzer-baseline.json": ("PSScriptAnalyzer baseline", CEILING),
    ".ci/docs-links-baseline.json": ("docs broken-links baseline", CEILING),
    ".ci/docs-jargon-baseline.json": ("docs jargon baseline", CEILING),
    ".ci/js-mutation-scope-baseline.json": ("JS mutation-scope grandfather list", CEILING),
    ".ci/psmutant-scope-baseline.json": ("PowerShell mutation-scope grandfather list", CEILING),
    ".ci/coverage-baseline.json": ("coverage floor", FLOOR),
}

# Files under .ci/ that are not ratchets, with the reason.
NOT_BASELINES = {
    ".ci/migration-hashes.json": "content hashes of applied migrations, not a measurement",
    ".ci/pester-weights.json": "test-shard balancing weights",
    ".ci/powershell-modules.json": "pinned tool versions",
    ".ci/psmutant.config.json": "mutation-run settings",
}

# Top-level sections that only group entries; leaving them out of a reported
# path reads as "app/ui/src/X.jsx" rather than "files › app/ui/src/X.jsx".
_GROUPING = {"files", "pages", "grandfathered"}


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def flatten(doc, path=()):
    """Every measurement in a baseline, as {path tuple: number}.

    A list of numbers (per-unit values, as the complexity baselines keep) is
    compared largest first, so a unit added to a file is a new entry; a list of
    strings is a set of members, each present with the value 1.
    """
    if isinstance(doc, dict):
        return _flatten_dict(doc, path)
    if isinstance(doc, list):
        return _flatten_list(doc, path)
    return {path: doc} if _is_number(doc) else {}


def _flatten_dict(doc, path):
    out = {}
    for key, value in doc.items():
        if not str(key).startswith("_"):
            out.update(flatten(value, path + (str(key),)))
    return out


def _flatten_list(doc, path):
    if any(isinstance(v, (dict, list)) for v in doc):
        raise ValueError(f"{'/'.join(path)}: nested containers in a list are not comparable")
    numbers = sorted((v for v in doc if _is_number(v)), reverse=True)
    out = {path + (f"#{i + 1}",): value for i, value in enumerate(numbers)}
    out.update({path + (value,): 1 for value in doc if isinstance(value, str)})
    return out


def _fmt(value):
    if value is None:
        return "—"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _raised_ceilings(before, after):
    """Entries whose number rose, or that are new with a number above zero."""
    return [(key, before.get(key, 0), new) for key, new in after.items()
            if new > before.get(key, 0)]


def _lowered_floors(before, after, still_exists):
    """Entries whose number fell, or that vanished while their file is still there."""
    found = []
    for key, old in before.items():
        new = after.get(key)
        dropped = new is None and still_exists(key[-1])
        if dropped or (new is not None and new < old):
            found.append((key, old, new))
    return found


def loosenings(base, head, direction, still_exists=lambda name: True):
    """[(path tuple, old, new)] for every entry that got looser, in path order.

    `still_exists(name)` says whether the thing an entry is about (its last path
    part, a repo-relative file for every baseline here) is still in the tree; a
    floor that disappears with its file is not a loosening.
    """
    before, after = flatten(base), flatten(head)
    if direction == CEILING:
        found = _raised_ceilings(before, after)
    elif direction == FLOOR:
        found = _lowered_floors(before, after, still_exists)
    else:
        raise ValueError(f"unknown direction {direction!r}")
    return sorted(found, key=lambda f: f[0])


def describe(key):
    parts = list(key)
    if len(parts) > 1 and parts[0] in _GROUPING:
        parts = parts[1:]
    return " › ".join(parts)


def _escape(text):
    # GitHub workflow-command data escaping.
    return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def report_lines(path, label, found):
    """(annotation lines, summary lines) for one baseline's loosenings."""
    annotations, summary = [], []
    for key, old, new in found:
        what = f"{describe(key)} {_fmt(old)} → {_fmt(new)}"
        annotations.append(
            f"::warning file={path},title={_escape(label)} loosened::{_escape(what)}")
        summary.append(f"- ⚠ {label} loosened: `{describe(key)}` {_fmt(old)} → {_fmt(new)}")
    return annotations, summary


def _read_head(path):
    full = os.path.join(REPO, path)
    if not os.path.exists(full):
        return {}
    with open(full, encoding="utf-8") as f:
        return json.load(f)


def _read_base(path, base):
    """The baseline as committed at `base`; None when it did not exist yet."""
    out = subprocess.run(["git", "show", f"{base}:{path}"], cwd=REPO,
                         capture_output=True, text=True, encoding="utf-8")
    if out.returncode != 0:
        if "exists on disk, but not in" in out.stderr or "does not exist in" in out.stderr:
            return None
        raise RuntimeError(f"git show {base}:{path} failed: {out.stderr.strip()}")
    return json.loads(out.stdout)


def unclassified(repo=REPO):
    """`.ci/*.json` files that are in neither BASELINES nor NOT_BASELINES."""
    ci = os.path.join(repo, ".ci")
    names = sorted(f".ci/{n}" for n in os.listdir(ci) if n.endswith(".json"))
    return [n for n in names if n not in BASELINES and n not in NOT_BASELINES]


def _check(path, label, direction, base):
    """Annotations and summary lines for one baseline. A baseline the base
    commit does not have yet is new: its entries are where the ratchet starts,
    not a relaxation, so it gets one notice rather than a warning per entry."""
    before, after = _read_base(path, base), _read_head(path)
    if before is None:
        if not after:
            return [], []
        return [f"::notice file={path},title={_escape(label)} added"
                f"::{_escape(path)} is a new baseline; its entries are the starting point"], []
    found = loosenings(before, after, direction,
                       still_exists=lambda name: os.path.exists(os.path.join(REPO, name)))
    return report_lines(path, label, found)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base", required=True, help="the PR's base commit")
    args = parser.parse_args(argv)

    all_annotations, all_summary = [], []
    for path, (label, direction) in BASELINES.items():
        annotations, summary = _check(path, label, direction, args.base)
        all_annotations += annotations
        all_summary += summary

    for line in all_annotations:
        print(line)
    summary_file = os.environ.get("GITHUB_STEP_SUMMARY")
    if all_summary:
        heading = (f"### ⚠ This PR loosens {len(all_summary)} baseline entr"
                   f"{'y' if len(all_summary) == 1 else 'ies'}\n\n"
                   "A shrink-only guard was relaxed. Check it is deliberate:\n\n")
        text = heading + "\n".join(all_summary) + "\n"
        print(text)
    else:
        text = "No shrink-only baseline was loosened.\n"
        print(text, end="")
    if summary_file:
        with open(summary_file, "a", encoding="utf-8") as f:
            f.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
