#!/usr/bin/env python3
"""Raw-palette ratchet — a shrink-only baseline for raw Tailwind palette classes
and one-off arbitrary values in the UI and the crawler wizards (#1895), plus a
zero baseline for hex colour literals (#1905).

Colours and sizes come from the design tokens in `app/ui/src/index.css`, not
from a palette tier (`bg-blue-600`, `dark:text-gray-400`, `bg-white`) or an
arbitrary value (`text-[11px]`, `p-[3px]`, `bg-[#333]`) written into a class
string. The ESLint rule `local/no-raw-palette` guards new and already-clean
files under `app/ui/`; this ratchet is what covers EXISTING debt, and it is the
only enforcement for `tools/crawlers/**`, which lies outside app/ui's ESLint
base path.

The THIRD measure, added by #1905, is the hex colour literal — a colour written
into a value rather than a class (`stroke="#65a30d"`, `{ color: '#fff' }`).
Its baseline (`hexFiles`) is EMPTY: slice 6 moved every one of them into the
`--viz-*` block of index.css, so a new one fails CI naming the file. It is
measured over `app/ui/src/**` only and has no ESLint half — see the matcher's
own note below.

Modelled on tools/filesize/ratchet.py, but with the STRICTER exact-match
semantics the issue pins — the baseline cannot go stale:

  measured > baseline  -> fail, naming the file (new violations)
  measured < baseline  -> fail as stale; lower the baseline in the same PR
  measured = baseline  -> pass
  measured 0           -> the file leaves the baseline entirely

`--update` only ever shrinks an entry or drops a file that reached 0. Raising an
entry, or grandfathering a file that did not have one, needs
`--update --allow-increase` and prints every file it accepted.

The ESLint rule re-implements the two matchers below in JS (a pinned Python gate
cannot import JS, and a JS rule cannot import Python). `matcher-cases.json` next
to this file is the shared fixture both sides are tested against, so a matcher
that drifts fails CI naming that fixture — see tools/palette/test_ratchet.py and
app/ui/eslint-rules/no-raw-palette.test.js.

Usage:
  python tools/palette/ratchet.py                        # check (CI)
  python tools/palette/ratchet.py --update               # lower the baseline after a cleanup
  python tools/palette/ratchet.py --update --allow-increase   # reviewed increase only
"""
import argparse
import json
import os
import re
import subprocess
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASELINE = os.path.join(REPO, ".ci", "ui-palette-baseline.json")
FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "matcher-cases.json")

# Both trees, per D4: the crawler wizards are the whole reason this exists in
# Python next to the ESLint rule.
SCAN_ROOTS = ("app/ui/src/", "tools/crawlers/")
EXTS = (".js", ".jsx")

# Tests and fixtures are out of scope: a palette name in a test string, a lint
# fixture or a mount-test assertion is not styling. Matched on path segments and
# on the file name.
EXCLUDE_SEGMENTS = ("__tests__", "__mocks__", "e2e", "fixtures", "test-utils")
EXCLUDE_NAME_PARTS = (".test.", "fixture", "testkit")

# ── The matchers (mirrored in app/ui/eslint-rules/no-raw-palette.js) ──────────

# The 22 default Tailwind hue names, and the tiers each is published in.
PALETTE_HUES = (
    "slate", "gray", "zinc", "neutral", "stone", "red", "orange", "amber", "yellow",
    "lime", "green", "emerald", "teal", "cyan", "sky", "blue", "indigo", "violet",
    "purple", "fuchsia", "pink", "rose",
)
PALETTE_SHADES = ("50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950")

# Utility prefixes that carry a colour, and those that carry spacing. `text-` is
# in the colour set and also covers the font-size arbitrary values (text-[11px]).
COLOUR_PREFIXES = (
    "bg", "text", "border", "ring", "divide", "placeholder", "from", "via", "to",
    "fill", "stroke", "outline", "decoration", "shadow", "accent", "caret",
)
SPACING_PREFIXES = (
    "p", "px", "py", "pt", "pr", "pb", "pl", "ps", "pe",
    "m", "mx", "my", "mt", "mr", "mb", "ml", "ms", "me",
    "gap", "gap-x", "gap-y", "space-x", "space-y",
)
# Side / position segments a colour utility may carry before the hue
# (border-t-gray-200, ring-offset-gray-100).
SIDES = ("x", "y", "t", "r", "b", "l", "s", "e", "offset")


def alternation(names):
    """Longest-first, so an alternation never stops at a shorter prefix that is
    itself a prefix of the right one (`space-x` before `space`, `px` before `p`)."""
    return "|".join(sorted(names, key=lambda n: (-len(n), n)))


# An optional `/opacity` tail: bg-blue-600/50, bg-gray-50/[0.06].
_OPACITY = r"(?:/(?:\d{1,3}|\[[^\]]*\]))?"

PALETTE_RE = re.compile(
    rf"^(?:{alternation(COLOUR_PREFIXES)})(?:-(?:{alternation(SIDES)}))?"
    rf"-(?:(?:{alternation(PALETTE_HUES)})-(?:{alternation(PALETTE_SHADES)})|white|black)"
    rf"{_OPACITY}$"
)
ARBITRARY_RE = re.compile(
    rf"^(?:{alternation(COLOUR_PREFIXES + SPACING_PREFIXES)})-\[[^\]]*\]{_OPACITY}$"
)


def base_utility(token):
    """The bare utility a class token applies: variant prefixes (`dark:hover:`),
    the `!` important marker and a leading `-` (a negative scale value) removed."""
    bracket = token.find("[")
    head, tail = (token, "") if bracket == -1 else (token[:bracket], token[bracket:])
    colon = head.rfind(":")
    return (head[colon + 1:] + tail).lstrip("!-")


def find_raw_palette_classes(text):
    """The raw palette classes in a class string, as written (variants included)."""
    return [t for t in text.split() if PALETTE_RE.match(base_utility(t))]


def find_arbitrary_values(text):
    """The colour / font-size / spacing arbitrary values in a class string."""
    return [t for t in text.split() if ARBITRARY_RE.match(base_utility(t))]


def find_violations(text):
    """Both kinds at once — what this ratchet counts."""
    return find_raw_palette_classes(text) + find_arbitrary_values(text)


# ── The hex-colour matcher (#1905) ───────────────────────────────────────────
#
# The third way a colour bypasses the tokens: a literal hex written into a
# value rather than a class — `stroke="#65a30d"`, `{ color: '#fff' }`, a chart
# series, a palette array. The tokens cannot reach those, so a recolour in
# index.css silently misses them; slice 6 moved all of them into the `--viz-*`
# block and this is what keeps them there. Baseline 0: no file in scope may
# hold one.
#
# Python-side only, unlike the two matchers above. The ESLint rule is exempt in
# exactly the files that most need this (`utils/colors.js` and the style maps
# are allowlisted — holding colour is their job) and it lints the test tree,
# where a hex is legitimate fixture data. The ratchet's own scope is the right
# one, so it is the whole gate.

# `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, not followed by another word
# character — so `#1905` (an issue reference) and an id like `#abcdefg` do not
# count, while `#fff` and `#rrggbbaa` do.
HEX_COLOUR_RE = re.compile(
    r"#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9A-Za-z_-])"
)

# app/ui/src only (the crawler wizards hold no hex), with no exemption: the
# palette is declared in index.css (not a .js file, so out of scope) and the
# reader, utils/themeTokens.js, parses index.css rather than keeping a copy.
HEX_SCAN_ROOTS = ("app/ui/src/",)


def find_hex_colours(text):
    """The hex colour literals in a string, as written."""
    return HEX_COLOUR_RE.findall(text)


# ── Reading a source file ────────────────────────────────────────────────────

def _skip_comment(src, i):
    """(index just past the comment opening at `i`, the text that replaces it)."""
    if src.startswith("//", i):
        newline = src.find("\n", i)
        return (len(src) if newline == -1 else newline), ""
    end = src.find("*/", i + 2)
    return (len(src) if end == -1 else end + 2), " "


def copy_string(src, i):
    """(index just past the string literal opening at `i`, the literal verbatim).

    An unterminated `'` / `"` ends at the newline — JS forbids a raw newline in
    one — so a regex literal holding a quote character cannot swallow the rest
    of the file.
    """
    quote, end, n = src[i], i + 1, len(src)
    while end < n:
        char = src[end]
        if char == "\\":
            end += 2
        elif char == quote:
            end += 1
            break
        elif char == "\n" and quote != "`":
            break
        else:
            end += 1
    return end, src[i:end]


def strip_comments(src):
    """Drop `//` and `/* */` comments, leaving string literals intact.

    A palette name in a comment is documentation (every components/ui/ file
    names the recipe it replaces), so it must not count — but `//` inside a
    string is not a comment, which is why this walks the source rather than
    running a regex over it.
    """
    out, i, n = [], 0, len(src)
    while i < n:
        char = src[i]
        if char in "\"'`":
            i, text = copy_string(src, i)
        elif char == "/" and src.startswith(("//", "/*"), i):
            i, text = _skip_comment(src, i)
        else:
            i, text = i + 1, char
        out.append(text)
    return "".join(out)


# A quoted span, with escapes honoured. The two alternatives are disjoint — an
# escape pair starts with a backslash, a plain character never is one — so the
# body has exactly one parse and the match cannot backtrack exponentially on a
# long run of escapes.
STRING_RE = re.compile(r"""(['"`])((?:\\[\s\S]|(?!\1)[^\\])*?)\1""")
# A `${…}` interpolation, tolerating one level of nested braces (an object literal).
TEMPLATE_EXPR_RE = re.compile(r"\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}")


def _strings(src):
    """Yield each string-literal body in `src`, mirroring what the ESLint rule's
    Literal / TemplateElement visitors see.

    A template literal is split the way the AST splits it: its STATIC parts are
    one text run (a `'…'` between backticks is literal text there, not a nested
    string), and the literals inside each `${…}` are separate strings — which is
    where class strings most often hide:
    ``className={`mt-3 ${ok ? 'text-green-700' : 'text-red-700'}`}``.
    """
    for match in STRING_RE.finditer(src):
        quote, content = match.group(1), match.group(2)
        if quote != "`":
            yield content
            continue
        yield TEMPLATE_EXPR_RE.sub(" ", content)
        for expr in TEMPLATE_EXPR_RE.findall(content):
            yield from _strings(expr)


def class_strings(src):
    """The string-literal contents of a source file, comments removed. Only text
    in a class position counts, and in these files class text lives in strings:
    a `className` value, a class-string constant or a style map."""
    return list(_strings(strip_comments(src)))


def scan_source(src):
    """Every violation in one file's source, as written."""
    return [cls for s in class_strings(src) for cls in find_violations(s)]


def scan_hex_source(src):
    """Every hex colour literal in one file's source, as written."""
    return [hx for s in class_strings(src) for hx in find_hex_colours(s)]


# ── Walking the repo ─────────────────────────────────────────────────────────

def in_scope(path):
    """True for a tracked source file this ratchet counts."""
    if not path.endswith(EXTS) or not path.startswith(SCAN_ROOTS):
        return False
    segments = path.split("/")
    if any(seg in EXCLUDE_SEGMENTS for seg in segments[:-1]):
        return False
    name = segments[-1].lower()
    return not any(part in name for part in EXCLUDE_NAME_PARTS)


def hex_in_scope(path):
    """True for a tracked source file the hex check counts."""
    return in_scope(path) and path.startswith(HEX_SCAN_ROOTS)


def tracked_source(repo=REPO):
    out = subprocess.run(["git", "ls-files", "-z"], cwd=repo,
                         capture_output=True, text=True, check=True).stdout
    return [p for p in out.split("\0") if p and in_scope(p)]


def scan(repo=REPO):
    """{path: [violating classes]} for every in-scope file that has any."""
    return scan_with(scan_source, in_scope, repo)


def scan_hex(repo=REPO):
    """{path: [hex colour literals]} for every in-scope file that has any."""
    return scan_with(scan_hex_source, hex_in_scope, repo)


def scan_with(scanner, predicate, repo):
    """{path: [hits]} for every tracked file `predicate` accepts that `scanner`
    finds something in. Public because the controls ratchet (#2016) walks the
    same two trees with its own scanner rather than keeping a second walker."""
    found = {}
    for path in tracked_source(repo):
        if not predicate(path):
            continue
        with open(os.path.join(repo, path), encoding="utf-8") as f:
            hits = scanner(f.read())
        if hits:
            found[path] = hits
    return found


# ── Baseline ─────────────────────────────────────────────────────────────────

def _section(path, key):
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        return json.load(f).get(key, {})


def load_baseline(path=BASELINE):
    return _section(path, "files")


def load_hex_baseline(path=BASELINE):
    """The hex-colour section. Empty since #1905 — the migration took it to 0,
    so any hex literal in scope fails."""
    return _section(path, "hexFiles")


def write_baseline(files, path=BASELINE, hex_files=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({
            "_comment": ("Raw-palette ratchet baseline (#1895): raw Tailwind palette classes + "
                         "colour/font-size/spacing arbitrary values per file, under app/ui/src/ "
                         "and tools/crawlers/. EXACT match — a file that grows fails, and a file "
                         "that shrinks must lower its entry here in the same PR "
                         "(python tools/palette/ratchet.py --update). A file at 0 leaves the list, "
                         "and local/no-raw-palette then enforces it. See the tool header. "
                         "The list is EMPTY since #1906 migrated the last 316 classes onto the "
                         "design tokens, and app/ui/src/__tests__/paletteBaseline.guard.test.js "
                         "fails CI if an entry comes back: fix the file, do not grandfather it."),
            "_hexComment": ("Hex colour literals per file under app/ui/src/ (#1905), same exact-match "
                            "rule. Slice 6 took this to ZERO: the colours set in code live in the "
                            "--viz-* block of app/ui/src/index.css and are read through "
                            "utils/themeTokens.js, so a new hex literal in a component fails here "
                            "naming the file. Do not grandfather one back in."),
            "files": dict(sorted(files.items())),
            "hexFiles": dict(sorted((hex_files or {}).items())),
        }, f, indent=2)
        f.write("\n")


def merge_baseline(counts, baseline, allow_increase=False):
    """Fold a fresh measurement into the committed baseline, improving direction only.

    Returns (merged, shrunk, dropped, held) where `held` lists the
    (path, baselined, measured) the merge refused to worsen.
    """
    merged, shrunk, dropped, held = dict(baseline), 0, 0, []
    for path in sorted(set(counts) | set(baseline)):
        measured = counts.get(path, 0)
        old = baseline.get(path)
        if measured == (old or 0):
            continue
        if measured < (old or 0):
            if measured == 0:
                del merged[path]
                dropped += 1
            else:
                merged[path] = measured
                shrunk += 1
        elif allow_increase:
            merged[path] = measured
        else:
            held.append((path, old, measured))
    return merged, shrunk, dropped, held


# What each measure calls the thing it counts, and the fix it points at.
NOUN = "raw palette class(es) / arbitrary value(s)"
HEX_NOUN = "hex colour literal(s)"
FIX = "Paint from the design tokens in app/ui/src/index.css instead."
HEX_FIX = ("Declare the colour in the --viz-* block of app/ui/src/index.css and read it "
           "through utils/themeTokens.js (useThemeTokens) instead.")
UPDATE_CMD = "python tools/palette/ratchet.py --update"


def evaluate(counts, baseline, details=None, noun=NOUN, fix=FIX, update_cmd=UPDATE_CMD):
    """The list of violation messages (empty == pass), one per file.

    Stricter than the file-length ratchet on purpose: a count BELOW the baseline
    fails too, so the baseline cannot silently go stale behind a cleanup.

    `update_cmd` is the command the stale message tells the author to run, so
    the controls ratchet (#2016) can reuse this with its own entry point.
    """
    fails = []
    for path in sorted(set(counts) | set(baseline)):
        measured = counts.get(path, 0)
        base = baseline.get(path, 0)
        if measured == base:
            continue
        examples = ""
        if details and details.get(path):
            shown = sorted(set(details[path]))[:4]
            examples = " e.g. " + ", ".join(shown)
        if measured > base:
            what = (f"grew past its baseline ({base})" if path in baseline
                    else "is not in the baseline")
            fails.append(
                f"{path}: {measured} {noun} - {what}. {fix}{examples}")
        else:
            fails.append(
                f"{path}: {measured} {noun}, but the "
                f"baseline says {base} - the baseline is stale. Lower it in this PR: "
                f"{update_cmd}")
    return fails


def run_update(counts, baseline_path, allow_increase, hex_counts=None):
    """Re-baseline in the improving direction and report what was held back."""
    merged, shrunk, dropped, held = merge_baseline(
        counts, load_baseline(baseline_path), allow_increase=allow_increase)
    hex_merged, hex_shrunk, hex_dropped, hex_held = merge_baseline(
        hex_counts or {}, load_hex_baseline(baseline_path), allow_increase=allow_increase)
    write_baseline(merged, baseline_path, hex_merged)
    print(f"Wrote baseline: {len(merged)} file(s) with raw palette classes / arbitrary "
          f"values ({shrunk} lowered, {dropped} dropped, {len(held)} not worsened); "
          f"{len(hex_merged)} file(s) with hex colour literals "
          f"({hex_shrunk} lowered, {hex_dropped} dropped, {len(hex_held)} not worsened).")
    for path, old, measured in held + hex_held:
        was = f"baselined at {old}" if old is not None else "not baselined"
        verb = "kept" if old is not None else "did NOT add"
        print(f"  {verb} {path} ({was}; measured {measured}) - "
              f"re-run with --allow-increase to accept it")


def parse_args(description, default_baseline=BASELINE, argv=None):
    """The three flags every baseline of this shape takes, parsed once.

    Shared with tools/palette/controls_ratchet.py (#2016), which has the same
    `--update` / `--allow-increase` / `--baseline` contract.
    """
    ap = argparse.ArgumentParser(description=description)
    ap.add_argument("--update", action="store_true",
                    help="re-baseline: lower an entry that shrank and drop a file that reached 0. "
                         "Never raises an entry or grandfathers a new file.")
    ap.add_argument("--allow-increase", action="store_true",
                    help="with --update: also raise an entry / grandfather a new file, for an "
                         "intentional, reviewed increase. Each one is printed.")
    ap.add_argument("--baseline", default=default_baseline, metavar="PATH",
                    help=f"baseline file to read/write (default: {os.path.relpath(default_baseline, REPO)})")
    args = ap.parse_args(argv)
    if args.allow_increase and not args.update:
        ap.error("--allow-increase only means something with --update")
    return args


def main():
    args = parse_args(__doc__)

    details = scan()
    counts = {p: len(hits) for p, hits in details.items()}
    hex_details = scan_hex()
    hex_counts = {p: len(hits) for p, hits in hex_details.items()}

    if args.update:
        run_update(counts, args.baseline, args.allow_increase, hex_counts)
        return 0

    baseline = load_baseline(args.baseline)
    hex_baseline = load_hex_baseline(args.baseline)
    fails = (evaluate(counts, baseline, details)
             + evaluate(hex_counts, hex_baseline, hex_details, HEX_NOUN, HEX_FIX))
    total = sum(counts.values())
    print(f"[palette] {total} raw palette class(es) / arbitrary value(s) across "
          f"{len(counts)} file(s) ({len(baseline)} baselined), and "
          f"{sum(hex_counts.values())} hex colour literal(s) across {len(hex_counts)} file(s) "
          f"({len(hex_baseline)} baselined).")
    if fails:
        print(f"Raw-palette ratchet FAILED: {len(fails)} file(s). Use the design tokens in "
              f"app/ui/src/index.css (see docs/contributing/style-guide.md); after a cleanup, "
              f"lower the baseline with: python tools/palette/ratchet.py --update")
        for msg in fails:
            print(f"::error file={msg.split(':', 1)[0]}::Raw-palette ratchet: {msg}")
        return 1
    print("Raw-palette ratchet OK - no file gained a raw palette class, arbitrary value "
          "or hex colour literal.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
