"""Unit tests for the hand-rolled controls ratchet (#2016).

Run: python -m pytest tools/palette/test_controls_ratchet.py
 (or: python tools/palette/test_controls_ratchet.py, which runs the same set)

Three blocks: the JSX walker (the riskiest piece — regex alone cannot find the
end of a tag), the skin matcher, and the baseline semantics this gate inherits
from the raw-palette ratchet.

The last block is the cross-language parity guard: the ESLint rule
app/ui/eslint-rules/no-handrolled-controls.js re-implements these matchers in JS
(it reads the AST where this walks the text), so both sides run the shared
fixture tools/palette/control-cases.json. A matcher that drifts fails here and
in app/ui/eslint-rules/no-handrolled-controls.test.js, naming that fixture.
"""
import importlib.util
import json
import os

# Load the ratchet under a UNIQUE module name — five tools/ directories hold a
# `ratchet.py`, so a sys.path import is ambiguous. Same pattern as test_ratchet.py.
_HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location(
    "controls_ratchet", os.path.join(_HERE, "controls_ratchet.py"))
ratchet = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ratchet)


# ── The skin matcher ─────────────────────────────────────────────────────────

def test_the_token_vocabulary_is_derived_from_index_css():
    # Without this the token-paint matcher would match nothing and every
    # "this is a skin" assertion below could pass for the wrong reason.
    assert "primary" in ratchet.COLOUR_TOKENS
    assert "text-muted" in ratchet.COLOUR_TOKENS
    assert "border" in ratchet.COLOUR_TOKENS
    assert len(ratchet.COLOUR_TOKENS) > 50
    assert "2xs" in ratchet.FONT_SIZE_STEPS and "sm" in ratchet.FONT_SIZE_STEPS
    assert "glow" in ratchet.SHADOW_STEPS and "lg" in ratchet.SHADOW_STEPS


def test_each_kind_of_skin_counts_on_its_own():
    assert ratchet.skin_classes("bg-primary") == ["bg-primary"]
    assert ratchet.skin_classes("text-text-muted") == ["text-text-muted"]
    assert ratchet.skin_classes("accent-primary") == ["accent-primary"]
    assert ratchet.skin_classes("text-2xs") == ["text-2xs"]
    assert ratchet.skin_classes("px-2 py-0.5 p-px") == ["px-2", "py-0.5", "p-px"]
    assert ratchet.skin_classes("rounded rounded-full") == ["rounded", "rounded-full"]
    assert ratchet.skin_classes("shadow shadow-sm") == ["shadow", "shadow-sm"]
    assert ratchet.skin_classes("font-medium font-mono") == ["font-medium", "font-mono"]
    assert ratchet.skin_classes("border border-t-2 ring-2") == ["border", "border-t-2", "ring-2"]


def test_a_raw_palette_class_and_an_arbitrary_value_are_skins_through_the_shared_matcher():
    assert ratchet.skin_classes("bg-blue-600 text-[11px] p-[3px]") == [
        "bg-blue-600", "text-[11px]", "p-[3px]"]


def test_layout_only_classes_are_not_skins():
    # The issue's stated disappointment: a rule that flags these teaches people
    # to silence it.
    assert ratchet.skin_classes(
        "ml-2 mt-1 w-full max-w-xs h-8 flex items-center justify-between gap-2 "
        "text-left truncate outline-none overflow-hidden shrink-0 sr-only") == []
    assert ratchet.skin_classes("grid-cols-[auto_1fr] w-[320px] max-h-[40vh] z-[60]") == []
    assert ratchet.skin_classes("") == []


def test_a_utility_that_merely_starts_with_a_skin_prefix_is_not_one():
    assert ratchet.skin_classes(
        "placeholder-shown pointer-events-none place-items-center ringtone fontastic") == []


def test_each_element_is_routed_at_the_shared_component_that_replaces_it():
    assert ratchet.control_route("button") == "button"
    assert ratchet.control_route("select") == "field"
    assert ratchet.control_route("textarea") == "field"
    assert ratchet.control_route("input") == "field"
    assert ratchet.control_route("input", "search") == "field"
    assert ratchet.control_route("input", "checkbox") == "checkbox"
    assert ratchet.control_route("input", "radio") == "radio"
    for exempt in ratchet.EXEMPT_INPUT_TYPES:
        assert ratchet.control_route("input", exempt) is None
    assert ratchet.control_route("div") is None


# ── The JSX walker ───────────────────────────────────────────────────────────

def test_a_comparison_or_arrow_in_a_prop_does_not_end_the_tag_early():
    # Regex alone is ruled out by exactly this: the `>` of `=>` and of `a > b`.
    src = 'const b = <button onClick={() => n > 2 && go()} className="px-3">Go</button>;\n'
    assert ratchet.find_controls(src) == [
        {"element": "button", "route": "button", "skin": ["px-3"]}]


def test_a_nested_element_inside_a_prop_is_not_this_tag_s_classname():
    src = 'const b = <button icon={<svg className="text-danger" />} className="flex">Go</button>;\n'
    assert ratchet.find_controls(src) == []


def test_a_multiline_tag_is_walked_to_its_real_end():
    src = (
        "const f = (\n"
        "  <input\n"
        "    type=\"search\"\n"
        "    onChange={e => set(e.target.value)}\n"
        "    className=\"w-64 rounded border-border px-2\"\n"
        "  />\n"
        ");\n"
    )
    assert ratchet.find_controls(src) == [
        {"element": "input", "route": "field",
         "skin": ["rounded", "border-border", "px-2"]}]


def test_a_control_in_a_comment_does_not_count():
    src = (
        '// Replaces <button className="bg-blue-600 px-3">Go</button>.\n'
        '/* and <input className="rounded border p-2" /> */\n'
        "export const B = <button className={buttonClass()}>Go</button>;\n"
    )
    assert ratchet.find_controls(src) == []


def test_a_recipe_call_contributes_no_static_class():
    for call in ("buttonClass('secondary', 'sm')", "inputClass('md', 'w-64')",
                 "clsx('bg-primary px-3', on && 'ring-2')", "styles.button"):
        src = f"const b = <button className={{{call}}}>Go</button>;\n"
        assert ratchet.find_controls(src) == [], call


def test_a_class_string_in_a_template_or_a_conditional_counts():
    assert ratchet.find_controls(
        "const b = <button className={`${extra} px-3 bg-primary`}>Go</button>;\n") == [
        {"element": "button", "route": "button", "skin": ["px-3", "bg-primary"]}]
    assert ratchet.find_controls(
        "const b = <button className={on ? 'bg-primary' : 'text-text-muted'}>Go</button>;\n") == [
        {"element": "button", "route": "button", "skin": ["bg-primary", "text-text-muted"]}]


def test_a_brace_inside_a_class_string_does_not_close_the_attribute():
    src = "const b = <button className={on ? 'px-3' : '}'}>Go</button>;\nconst x = 1;\n"
    assert ratchet.find_controls(src) == [
        {"element": "button", "route": "button", "skin": ["px-3"]}]


def test_only_native_lowercase_elements_count():
    src = ('const a = <Button className="bg-primary px-3">Go</Button>;\n'
           'const b = <MyInput className="rounded border px-2" />;\n'
           'const c = <ButtonGroup className="p-2" />;\n')
    assert ratchet.find_controls(src) == []


def test_every_control_in_a_file_is_found_in_source_order():
    src = ('const row = <div className="flex gap-2">'
           '<button className="px-2">A</button>'
           '<button className="flex">B</button>'
           '<textarea className="p-1" /></div>;\n')
    assert ratchet.find_controls(src) == [
        {"element": "button", "route": "button", "skin": ["px-2"]},
        {"element": "textarea", "route": "field", "skin": ["p-1"]},
    ]


def test_the_counted_entry_names_the_element_and_its_skin():
    src = 'const b = <button className="bg-primary px-3">Go</button>;\n'
    assert ratchet.scan_source(src) == ["<button> bg-primary px-3"]


# ── Scope: inherited from the raw-palette ratchet, both trees in ──────────────

def test_the_scope_is_the_palette_gate_s_scope_minus_the_shared_recipe():
    assert ratchet.in_scope("app/ui/src/components/UsersPage.jsx")
    assert ratchet.in_scope("tools/crawlers/entra-id/ConfigWizard.jsx")
    assert not ratchet.in_scope("app/api/src/server.js")
    assert not ratchet.in_scope("app/ui/src/components/ui/Button.mount.test.jsx")
    # The two folders that ARE the recipe: Button/Modal/Checkbox render the
    # native elements, Select/Combobox are the shared native select and input.
    assert not ratchet.in_scope("app/ui/src/components/ui/Button.jsx")
    assert not ratchet.in_scope("app/ui/src/components/ui/Checkbox.jsx")
    assert not ratchet.in_scope("app/ui/src/components/inputs/Select.jsx")


def test_the_allowlist_is_the_same_one_the_eslint_rule_uses():
    """The one copy this gate cannot derive: a Python gate cannot read
    eslint.config.js. This is the guard that fails CI when the two disagree."""
    config = os.path.join(
        os.path.dirname(os.path.dirname(_HERE)), "app", "ui", "eslint.config.js")
    with open(config, encoding="utf-8") as f:
        text = f.read()
    block = text.split("const CONTROLS_ALLOWLIST = [")[1].split("]")[0]
    globs = sorted(line.strip().strip("',") for line in block.strip().splitlines())
    assert globs == sorted(p[len("app/ui/"):] + "**" for p in ratchet.ALLOWLIST), (
        "app/ui/eslint.config.js CONTROLS_ALLOWLIST and controls_ratchet.ALLOWLIST "
        f"disagree: {globs}")


def test_the_scan_actually_reaches_both_trees():
    """Without this, a scope regression would measure nothing and the gate —
    plus every assertion against the committed baseline — would pass vacuously."""
    paths = ratchet.palette.tracked_source()
    assert sum(1 for p in paths if p.startswith("app/ui/src/")) > 100
    assert sum(1 for p in paths if p.startswith("tools/crawlers/")) > 10


def test_the_committed_baseline_matches_the_tree_exactly():
    details = ratchet.scan()
    counts = {p: len(hits) for p, hits in details.items()}
    assert counts, "the scan must measure something — this tree has existing controls"
    assert ratchet.evaluate(counts, ratchet.load_baseline(), details) == []


def test_the_baseline_covers_the_crawler_wizards_eslint_cannot_reach():
    baseline = ratchet.load_baseline()
    assert sum(1 for p in baseline if p.startswith("tools/crawlers/")) > 0
    assert sum(1 for p in baseline if p.startswith("app/ui/src/")) > 10


# ── Baseline semantics (the palette gate's, with this gate's wording) ─────────

def test_a_file_that_grew_fails_naming_it():
    fails = ratchet.evaluate({"app/ui/src/components/Foo.jsx": 3},
                             {"app/ui/src/components/Foo.jsx": 2})
    assert len(fails) == 1
    assert fails[0].startswith("app/ui/src/components/Foo.jsx:")
    assert "grew past its baseline (2)" in fails[0]
    assert "hand-rolled control(s)" in fails[0]
    assert "<Button>" in fails[0]


def test_a_new_file_with_a_hand_rolled_control_fails_without_a_baseline_entry():
    fails = ratchet.evaluate({"app/ui/src/components/New.jsx": 1}, {},
                             details={"app/ui/src/components/New.jsx": ["<button> bg-primary px-3"]})
    assert len(fails) == 1
    assert "is not in the baseline" in fails[0]
    assert "bg-primary" in fails[0]


def test_a_cleanup_that_does_not_lower_its_entry_fails_as_stale():
    fails = ratchet.evaluate({"a.jsx": 1}, {"a.jsx": 4})
    assert len(fails) == 1
    assert "the baseline is stale" in fails[0]
    assert "controls_ratchet.py --update" in fails[0]


def test_a_file_cleaned_to_zero_leaves_the_baseline():
    assert len(ratchet.evaluate({}, {"a.jsx": 2})) == 1
    assert ratchet.evaluate({}, {}) == []


def test_an_exact_match_passes():
    assert ratchet.evaluate({"a.jsx": 7}, {"a.jsx": 7}) == []


def test_update_only_improves_unless_an_increase_is_asked_for():
    merged, shrunk, dropped, held = ratchet.palette.merge_baseline({"a.jsx": 3}, {"a.jsx": 5})
    assert merged == {"a.jsx": 3} and (shrunk, dropped, held) == (1, 0, [])
    merged, _, _, held = ratchet.palette.merge_baseline({"a.jsx": 9}, {"a.jsx": 5})
    assert merged == {"a.jsx": 5} and held == [("a.jsx", 5, 9)]
    merged, _, _, held = ratchet.palette.merge_baseline({"new.jsx": 2}, {}, allow_increase=True)
    assert merged == {"new.jsx": 2} and held == []


def test_a_written_baseline_round_trips_and_is_sorted(tmp_path):
    path = str(tmp_path / "baseline.json")
    ratchet.write_baseline({"b.jsx": 2, "a.jsx": 1}, path)
    assert ratchet.load_baseline(path) == {"a.jsx": 1, "b.jsx": 2}
    with open(path, encoding="utf-8") as f:
        on_disk = json.load(f)
    assert list(on_disk["files"]) == ["a.jsx", "b.jsx"]
    assert "#2016" in on_disk["_comment"]
    assert ratchet.load_baseline(str(tmp_path / "absent.json")) == {}


# ── Cross-language matcher parity ────────────────────────────────────────────

def _fixture_cases():
    with open(ratchet.FIXTURE, encoding="utf-8") as f:
        cases = json.load(f)["cases"]
    assert len(cases) > 10, "the shared fixture lost its cases"
    assert any(c["flagged"] for c in cases) and any(not c["flagged"] for c in cases)
    routes = {f["route"] for c in cases for f in c["flagged"]}
    assert routes == {"button", "field", "checkbox", "radio"}
    return cases


def test_the_walker_agrees_with_the_shared_fixture():
    for case in _fixture_cases():
        got = ratchet.find_controls(case["input"])
        assert got == case["flagged"], (
            f"tools/palette/control-cases.json and the Python walker disagree on "
            f"\"{case['input']}\" ({case['why']}): {got} != {case['flagged']}")


if __name__ == "__main__":
    import pathlib
    import tempfile

    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    with tempfile.TemporaryDirectory() as tmp:
        for t in tests:
            # Stand in for pytest's tmp_path fixture so a bare `python … test`
            # run covers the same set CI does.
            t(pathlib.Path(tmp)) if "tmp_path" in t.__code__.co_varnames else t()
            print(f"ok  {t.__name__}")
    print(f"\n{len(tests)} passed")
