#!/usr/bin/env python3
"""Hand-rolled controls ratchet — a shrink-only baseline for native `<button>`,
`<input>`, `<select>` and `<textarea>` elements that carry their own skin in
`className`, in the UI and the crawler wizards (#2016).

A button, a field, a checkbox or a radio is built from the shared set in
`app/ui/src/components/ui/` — `<Button>`, `<Checkbox>`, `<Radio>`, `<Select>` /
`<Field>` — or, when the call site needs a ref or ARIA props those do not take,
from their class recipes `buttonClass()` / `inputClass()`. A native element
styled by hand forks the recipe again, so the next design change has to find
every copy. The ESLint rule `local/no-handrolled-controls` guards new and
already-clean files under `app/ui/src/`; this ratchet is what covers EXISTING
debt, and it is the only enforcement for `tools/crawlers/**`, which lies outside
app/ui's ESLint base path.

Everything this shares with the raw-palette gate is IMPORTED from its sibling
`ratchet.py` rather than copied: the scan roots and scope rules, the comment
stripper and string walker, the raw-palette / arbitrary-value matchers (a raw
tier is a skin too), and the whole baseline mechanism (`load_baseline`,
`merge_baseline`, `evaluate`, `scan_with`). What is new here is the JSX element
walker and the skin matcher, mirrored from the ESLint rule.

Two folders are out of scope here as well as in the rule, because they ARE the
recipe: `app/ui/src/components/ui/` (Button, Modal, Checkbox, Radio render the
native elements themselves) and `app/ui/src/components/inputs/` (Select,
Combobox are the shared native select and input). That list is the one thing
this gate keeps a second copy of — a Python gate cannot read eslint.config.js —
so test_controls_ratchet.py fails CI when the two disagree.

Baseline semantics are the palette gate's, exactly:

  measured > baseline  -> fail, naming the file (new hand-rolled controls)
  measured < baseline  -> fail as stale; lower the baseline in the same PR
  measured = baseline  -> pass
  measured 0           -> the file leaves the baseline, and for app/ui the lint
                          rule takes over automatically

The ESLint rule is JS and this is a pinned Python gate, so neither can import
the other's matcher. `control-cases.json` next to this file is the shared
fixture both sides are tested against, so a divergence fails CI naming it — see
tools/palette/test_controls_ratchet.py and
app/ui/eslint-rules/no-handrolled-controls.test.js.

CI: this belongs in the `static-gates` job of the PR pipeline, next to the
raw-palette ratchet (its pytest suite first, then the gate, the way that step
does). The exact step is in docs/contributing/style-guide.md § The controls gate
— the build that added this gate could not edit .github/, so a maintainer
commits it to the PR branch before merge.

Usage:
  python tools/palette/controls_ratchet.py                      # check (CI)
  python tools/palette/controls_ratchet.py --update             # lower the baseline after a cleanup
  python tools/palette/controls_ratchet.py --update --allow-increase   # reviewed increase only
"""
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
BASELINE = os.path.join(REPO, ".ci", "ui-controls-baseline.json")
FIXTURE = os.path.join(HERE, "control-cases.json")
INDEX_CSS = os.path.join(REPO, "app", "ui", "src", "index.css")
UPDATE_CMD = "python tools/palette/controls_ratchet.py --update"


def _load_palette_ratchet():
    """The sibling raw-palette ratchet, loaded under a unique module name.

    Five tools/ directories each hold a `ratchet.py`, so a sys.path import is
    ambiguous; this is the same spec_from_file_location pattern its own tests use.
    """
    spec = importlib.util.spec_from_file_location("palette_ratchet", os.path.join(HERE, "ratchet.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


palette = _load_palette_ratchet()

# ── The skin matcher (mirrored in app/ui/eslint-rules/no-handrolled-controls.js) ──

CONTROL_ELEMENTS = ("button", "input", "select", "textarea")

# The `<input type>` values left out in v1: no shared component covers them, so
# flagging one would point at nothing (D5'). `checkbox` and `radio` are
# deliberately NOT here — they have <Checkbox> / <Radio>.
EXEMPT_INPUT_TYPES = ("range", "file", "color")

# Padding — part of every size step of the button and input recipes. Margin is
# the documented layout-only extra and is NOT a skin.
PADDING_PREFIXES = ("p", "px", "py", "pt", "pr", "pb", "pl", "ps", "pe")

# Tailwind's own steps, on top of the ones index.css declares.
BUILTIN_FONT_SIZES = (
    "xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl",
)
BUILTIN_SHADOWS = ("2xs", "xs", "sm", "md", "lg", "xl", "2xl", "inner", "none")

# The `@theme` blocks of index.css, which declare the token vocabulary. The JS
# side derives these through the shared parser (app/ui/src/utils/cssTokens.js);
# a pinned Python gate cannot import it, so this reads the NAMES only, and the
# shared fixture is the guard that the two sides agree (D14).
_THEME_BLOCK_RE = re.compile(r"@theme[^{]*\{")


def theme_token_names(css, prefix):
    """The names declared under one `@theme` prefix, with the prefix removed."""
    names = []
    for match in _THEME_BLOCK_RE.finditer(css):
        body = _brace_body(css, match.end() - 1)
        for name in re.findall(rf"({re.escape(prefix)}[\w-]+)\s*:", body):
            bare = name[len(prefix):]
            # `--text-sm--line-height` is a step's line height, not a step.
            if "--" not in bare and bare not in names:
                names.append(bare)
    return names


def _brace_body(text, open_index):
    """The text between the brace at `open_index` and its match."""
    depth = 0
    for i in range(open_index, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return text[open_index + 1:i]
    return text[open_index + 1:]


def _read_css(path=INDEX_CSS):
    with open(path, encoding="utf-8") as f:
        return f.read()


def _with_builtins(declared, builtins):
    return list(declared) + [s for s in builtins if s not in declared]


_CSS = _read_css()
COLOUR_TOKENS = theme_token_names(_CSS, "--color-")
FONT_SIZE_STEPS = _with_builtins(theme_token_names(_CSS, "--text-"), BUILTIN_FONT_SIZES)
SHADOW_STEPS = _with_builtins(theme_token_names(_CSS, "--shadow-"), BUILTIN_SHADOWS)

# Longest-first, so an alternation never stops at a shorter prefix that is itself
# a prefix of the right one (`px` before `p`, `text-muted` before `text`).
_alternation = palette.alternation
_OPACITY = r"(?:/(?:\d{1,3}|\[[^\]]*\]))?"

# A colour utility whose value is a declared design token: bg-primary,
# text-text-muted, border-t-border, accent-primary, bg-info/10.
TOKEN_PAINT_RE = re.compile(
    rf"^(?:{_alternation(palette.COLOUR_PREFIXES)})(?:-(?:{_alternation(palette.SIDES)}))?"
    rf"-(?:{_alternation(COLOUR_TOKENS)}){_OPACITY}$"
)
FONT_SIZE_RE = re.compile(rf"^text-(?:{_alternation(FONT_SIZE_STEPS)})$")
SHADOW_RE = re.compile(rf"^shadow(?:-(?:{_alternation(SHADOW_STEPS)}))?$")
PADDING_RE = re.compile(rf"^(?:{_alternation(PADDING_PREFIXES)})-(?:\[[^\]]*\]|[\w./]+)$")
ROUNDED_RE = re.compile(r"^rounded(?:-(?:\[[^\]]*\]|[\w-]+))?$")
FONT_RE = re.compile(r"^font-[a-z]+$")
BORDER_WIDTH_RE = re.compile(rf"^(?:border|ring)(?:-(?:{_alternation(palette.SIDES)}))?(?:-\d+)?$")

_SKIN_MATCHERS = (TOKEN_PAINT_RE, FONT_SIZE_RE, PADDING_RE, ROUNDED_RE, SHADOW_RE,
                  FONT_RE, BORDER_WIDTH_RE)


def is_skin_utility(utility):
    """Whether one class token (variants and `!` already stripped) paints or sizes."""
    return any(matcher.match(utility) for matcher in _SKIN_MATCHERS)


def skin_classes(text):
    """The classes in a class string that make it a SKIN, as written, in order.

    Empty means the string is layout-only — margin, width, flex, gap, alignment,
    `truncate`, `outline-none` — or empty.
    """
    raw = set(palette.find_violations(text))
    return [t for t in text.split()
            if t in raw or is_skin_utility(palette.base_utility(t))]


def control_route(element, type_value=None):
    """Which shared route a native element belongs to, or None when it is not one
    of the controls in scope ('button' | 'field' | 'checkbox' | 'radio')."""
    if element not in CONTROL_ELEMENTS:
        return None
    if element != "input":
        return "button" if element == "button" else "field"
    if type_value in ("checkbox", "radio"):
        return type_value
    return None if type_value in EXEMPT_INPUT_TYPES else "field"


# ── The JSX walker ───────────────────────────────────────────────────────────
#
# Regex alone is ruled out: an arrow function or a comparison in a prop
# (`onClick={() => a > b}`) contains the `>` that would end the tag. This walks
# the source the way strip_comments does, tracking strings and brace / paren /
# bracket nesting to the real closing `>`.

_OPENING_RE = re.compile(rf"<({'|'.join(CONTROL_ELEMENTS)})(?=[\s/>])")


def _tag_end(src, i):
    """The index of the `>` that closes the opening tag starting at `i`."""
    depth = 0
    while i < len(src):
        char = src[i]
        if char in "\"'`":
            i, _ = palette.copy_string(src, i)
            continue
        if char in "{([":
            depth += 1
        elif char in "})]":
            depth -= 1
        elif char == ">" and depth == 0:
            return i
        i += 1
    return len(src)


def _brace_value(text, open_index):
    """(index just past the `{…}` at `open_index`, the text inside it), with
    strings honoured so a brace in a class string cannot close it early."""
    depth, i = 0, open_index
    while i < len(text):
        char = text[i]
        if char in "\"'`":
            i, _ = palette.copy_string(text, i)
            continue
        if char in "{([":
            depth += 1
        elif char in "})]":
            depth -= 1
            if depth == 0:
                return i + 1, text[open_index + 1:i]
        i += 1
    return len(text), text[open_index + 1:]


def _literal_body(literal):
    """A copied string literal without its quotes (an unterminated one has none
    to drop at the end — copy_string stops at the newline)."""
    closed = len(literal) > 1 and literal[-1] == literal[0]
    return literal[1:-1] if closed else literal[1:]


def _static_strings(expr):
    """Every statically known string in a JSX expression, in source order.

    A string inside parentheses is an argument of a call (`buttonClass('sm')`,
    `clsx('px-2')`) and contributes nothing, which is what makes the sanctioned
    escape route pass. A template literal contributes its static parts, and its
    `${…}` bodies are walked the same way — the AST side follows conditional,
    logical and `+` expressions for exactly that reason.
    """
    out, depth, i = [], 0, 0
    while i < len(expr):
        char = expr[i]
        if char in "\"'`":
            quote = char
            i, literal = palette.copy_string(expr, i)
            if depth:
                continue
            body = _literal_body(literal)
            if quote != "`":
                out.append(body)
                continue
            out.append(palette.TEMPLATE_EXPR_RE.sub(" ", body))
            for inner in palette.TEMPLATE_EXPR_RE.findall(body):
                out.extend(_static_strings(inner))
            continue
        if char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        i += 1
    return out


# `className` / `type` written as an attribute, not as the tail of another name
# (`data-type=`) — the lookbehind is what keeps those apart.
_ATTR_RE = re.compile(r"(?<![\w$-])(className|type)\s*=\s*")


def _attributes(tag):
    """{name: [static strings]} for the className / type attributes written on
    THIS tag. An attribute of a nested element inside a prop expression
    (`icon={<svg className="…" />}`) sits at brace depth > 0 and is not it.
    """
    out, depth, i = {}, 0, 0
    while i < len(tag):
        char = tag[i]
        if char in "\"'`":
            i, _ = palette.copy_string(tag, i)
            continue
        if char in "{([":
            depth, i = depth + 1, i + 1
            continue
        if char in "})]":
            depth, i = depth - 1, i + 1
            continue
        match = _ATTR_RE.match(tag, i) if depth == 0 else None
        if not match:
            i += 1
            continue
        i, value = _attribute_value(tag, match.end())
        out.setdefault(match.group(1), value)
    return out


def _attribute_value(tag, start):
    """(index just past the value at `start`, its statically known strings)."""
    if start >= len(tag):
        return start, []
    if tag[start] in "\"'`":
        end, literal = palette.copy_string(tag, start)
        return end, _static_strings(literal)
    if tag[start] == "{":
        end, body = _brace_value(tag, start)
        return end, _static_strings(body)
    return start, []


def find_controls(src):
    """Every hand-rolled control in one file's source, in source order.

    [{'element', 'route', 'skin'}] — the shape tools/palette/control-cases.json
    describes and the ESLint rule reports.
    """
    code = palette.strip_comments(src)
    found = []
    for match in _OPENING_RE.finditer(code):
        element = match.group(1)
        attributes = _attributes(code[match.end():_tag_end(code, match.end())])
        type_parts = attributes.get("type") or []
        route = control_route(element, type_parts[0] if len(type_parts) == 1 else None)
        if not route or "className" not in attributes:
            continue
        skin = skin_classes(" ".join(attributes["className"]))
        if skin:
            found.append({"element": element, "route": route, "skin": skin})
    return found


def scan_source(src):
    """Every hand-rolled control in one file's source, as the ratchet counts them."""
    return [f"<{c['element']}> {' '.join(c['skin'])}" for c in find_controls(src)]


# The folders that ARE the shared recipe, so a skinned native control in them is
# the point rather than a fork: components/ui/ renders the elements itself, and
# components/inputs/ (Select, Combobox) is the shared recipe for a native select
# or input. Same two entries as CONTROLS_ALLOWLIST in app/ui/eslint.config.js —
# a Python gate cannot read that config, so test_controls_ratchet.py is the
# guard that the two lists stay in step.
ALLOWLIST = ("app/ui/src/components/ui/", "app/ui/src/components/inputs/")


def in_scope(path):
    """True for a file this ratchet counts: the palette gate's scope, minus the
    folders that hold the shared recipe."""
    return palette.in_scope(path) and not path.startswith(ALLOWLIST)


def scan(repo=REPO):
    """{path: [one entry per flagged control]} for every in-scope file with any."""
    return palette.scan_with(scan_source, in_scope, repo)


# ── Baseline ─────────────────────────────────────────────────────────────────

NOUN = "hand-rolled control(s)"
FIX = ("Build them from @ui/components/ui/ (<Button>, <Checkbox>, <Radio>, <Select> / <Field>) "
       "or apply buttonClass() / inputClass() to the native element.")

_COMMENT = (
    "Hand-rolled controls ratchet baseline (#2016): native <button>/<input>/<select>/"
    "<textarea> elements carrying their own skin in className, per file, under app/ui/src/ "
    "and tools/crawlers/. EXACT match - a file that grows fails, and a file that shrinks "
    "must lower its entry here in the same PR (python tools/palette/controls_ratchet.py "
    "--update). A file at 0 leaves the list, and local/no-handrolled-controls then enforces "
    "it (for app/ui; the crawler wizards are outside ESLint's base path, so this ratchet is "
    "their only gate). See the tool header."
)


def write_baseline(files, path=BASELINE):
    """The baseline on disk: one section, sorted, with its own comment."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"_comment": _COMMENT, "files": dict(sorted(files.items()))}, f, indent=2)
        f.write("\n")


def load_baseline(path=BASELINE):
    """The committed counts. Reuses the palette ratchet's reader — same section key."""
    return palette.load_baseline(path)


def evaluate(counts, baseline, details=None):
    """The palette gate's exact-match semantics, with this gate's wording."""
    return palette.evaluate(counts, baseline, details, NOUN, FIX, UPDATE_CMD)


def run_update(counts, baseline_path, allow_increase):
    """Re-baseline in the improving direction and report what was held back."""
    merged, shrunk, dropped, held = palette.merge_baseline(
        counts, load_baseline(baseline_path), allow_increase=allow_increase)
    write_baseline(merged, baseline_path)
    print(f"Wrote baseline: {len(merged)} file(s) with hand-rolled controls "
          f"({shrunk} lowered, {dropped} dropped, {len(held)} not worsened).")
    for path, old, measured in held:
        was = f"baselined at {old}" if old is not None else "not baselined"
        verb = "kept" if old is not None else "did NOT add"
        print(f"  {verb} {path} ({was}; measured {measured}) - "
              f"re-run with --allow-increase to accept it")


def main():
    args = palette.parse_args(__doc__.splitlines()[0], BASELINE)

    details = scan()
    counts = {p: len(hits) for p, hits in details.items()}

    if args.update:
        run_update(counts, args.baseline, args.allow_increase)
        return 0

    baseline = load_baseline(args.baseline)
    fails = evaluate(counts, baseline, details)
    print(f"[controls] {sum(counts.values())} hand-rolled control(s) across {len(counts)} "
          f"file(s) ({len(baseline)} baselined).")
    if fails:
        print(f"Controls ratchet FAILED: {len(fails)} file(s). Build the control from the shared "
              f"set in app/ui/src/components/ui/ (see docs/contributing/style-guide.md); after a "
              f"cleanup, lower the baseline with: {UPDATE_CMD}")
        for msg in fails:
            print(f"::error file={msg.split(':', 1)[0]}::Controls ratchet: {msg}")
        return 1
    print("Controls ratchet OK - no file gained a hand-rolled button, field, checkbox or radio.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
