"""Unit tests for the raw-palette ratchet (#1895).

Run: python -m pytest tools/palette/test_ratchet.py   (or: python tools/palette/test_ratchet.py)

The last block is the cross-language parity guard (P5): the ESLint rule
app/ui/eslint-rules/no-raw-palette.js re-implements these matchers in JS, so
both sides run the shared fixture tools/palette/matcher-cases.json. A matcher
that drifts fails here and in app/ui/eslint-rules/no-raw-palette.test.js,
naming that fixture.
"""
import importlib.util
import json
import os

# Load the sibling ratchet under a UNIQUE module name. Five tools/ directories each hold a
# `ratchet.py`, so `sys.path.insert(...)` + `from ratchet import ...` is ambiguous to anything
# that cannot model sys.path at runtime. Same pattern as tools/filesize + tools/complexity.
_HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("palette_ratchet", os.path.join(_HERE, "ratchet.py"))
ratchet = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ratchet)


# ── evaluate(): the pinned exact-match semantics ─────────────────────────────

def test_a_file_that_grew_fails_naming_it():
    fails = ratchet.evaluate({"tools/crawlers/ldap/ConfigWizard.jsx": 13},
                             {"tools/crawlers/ldap/ConfigWizard.jsx": 12})
    assert len(fails) == 1
    assert fails[0].startswith("tools/crawlers/ldap/ConfigWizard.jsx:")
    assert "grew past its baseline (12)" in fails[0]


def test_a_new_file_with_violations_fails_even_without_a_baseline_entry():
    fails = ratchet.evaluate({"app/ui/src/components/New.jsx": 1}, {})
    assert len(fails) == 1
    assert "is not in the baseline" in fails[0]


def test_a_file_that_shrank_fails_as_stale_and_says_how_to_fix_it():
    fails = ratchet.evaluate({"app/ui/src/components/Old.jsx": 4},
                             {"app/ui/src/components/Old.jsx": 5})
    assert len(fails) == 1
    assert "the baseline is stale" in fails[0]
    assert "--update" in fails[0]


def test_a_file_cleaned_to_zero_is_stale_until_the_baseline_drops_it():
    # Measured 0 means the file is absent from `counts` entirely.
    fails = ratchet.evaluate({}, {"app/ui/src/components/Old.jsx": 5})
    assert len(fails) == 1 and "the baseline is stale" in fails[0]
    # ...and passes once the entry is gone.
    assert ratchet.evaluate({}, {}) == []


def test_an_exact_match_passes():
    assert ratchet.evaluate({"a.jsx": 7}, {"a.jsx": 7}) == []


def test_a_clean_file_needs_no_entry_and_passes():
    assert ratchet.evaluate({"a.jsx": 7}, {"a.jsx": 7, "clean.jsx": 0}) == []


def test_the_message_names_a_few_of_the_offending_classes():
    fails = ratchet.evaluate({"a.jsx": 2}, {},
                             details={"a.jsx": ["bg-blue-600", "text-[11px]"]})
    assert "bg-blue-600" in fails[0] and "text-[11px]" in fails[0]


# ── merge_baseline(): --update only ever improves ────────────────────────────

def test_update_lowers_an_entry_that_shrank():
    merged, shrunk, dropped, held = ratchet.merge_baseline({"a.jsx": 3}, {"a.jsx": 5})
    assert merged == {"a.jsx": 3}
    assert (shrunk, dropped, held) == (1, 0, [])


def test_update_drops_a_file_that_reached_zero():
    merged, shrunk, dropped, held = ratchet.merge_baseline({}, {"a.jsx": 5})
    assert merged == {} and (shrunk, dropped, held) == (0, 1, [])


def test_update_refuses_to_raise_an_entry():
    merged, _, _, held = ratchet.merge_baseline({"a.jsx": 9}, {"a.jsx": 5})
    assert merged == {"a.jsx": 5}
    assert held == [("a.jsx", 5, 9)]


def test_update_refuses_to_grandfather_a_new_file():
    merged, _, _, held = ratchet.merge_baseline({"new.jsx": 2}, {})
    assert merged == {} and held == [("new.jsx", None, 2)]


def test_update_takes_the_gain_and_holds_the_ground_in_one_run():
    merged, shrunk, _, held = ratchet.merge_baseline(
        {"shrank.jsx": 3, "grew.jsx": 9}, {"shrank.jsx": 5, "grew.jsx": 5})
    assert merged == {"shrank.jsx": 3, "grew.jsx": 5}
    assert shrunk == 1 and held == [("grew.jsx", 5, 9)]


def test_update_allows_an_explicit_reviewed_increase():
    merged, _, _, held = ratchet.merge_baseline(
        {"a.jsx": 9, "new.jsx": 2}, {"a.jsx": 5}, allow_increase=True)
    assert merged == {"a.jsx": 9, "new.jsx": 2} and held == []


def test_a_written_baseline_round_trips(tmp_path):
    path = str(tmp_path / "baseline.json")
    ratchet.write_baseline({"b.jsx": 2, "a.jsx": 1}, path)
    assert ratchet.load_baseline(path) == {"a.jsx": 1, "b.jsx": 2}
    # Sorted on disk, so two PRs touching different files do not reorder the file.
    with open(path, encoding="utf-8") as f:
        on_disk = json.load(f)
    assert list(on_disk["files"]) == ["a.jsx", "b.jsx"]
    assert ratchet.load_baseline(str(tmp_path / "absent.json")) == {}


# ── Scope: both trees in, tests and fixtures out ─────────────────────────────

def test_both_scan_roots_are_in_scope():
    assert ratchet.in_scope("app/ui/src/components/UsersPage.jsx")
    assert ratchet.in_scope("tools/crawlers/ldap/ConfigWizard.jsx")
    assert ratchet.in_scope("tools/crawlers/omada/wizardLogic.js")


def test_everything_outside_the_two_trees_is_out_of_scope():
    assert not ratchet.in_scope("app/api/src/server.js")
    assert not ratchet.in_scope("app/ui/eslint-rules/no-raw-palette.js")
    assert not ratchet.in_scope("app/ui/src/index.css")
    assert not ratchet.in_scope("docs/contributing/style-guide.md")


def test_tests_and_fixtures_are_excluded():
    for path in (
        "app/ui/src/components/UsersPage.test.jsx",
        "app/ui/src/components/ui/Button.mount.test.jsx",
        "app/ui/src/__tests__/designTokens.guard.test.js",
        "app/ui/src/test-utils/renderWithProviders.jsx",
        "app/ui/e2e/designTokens.js",
        "tools/crawlers/ldap/ConfigWizard.test.jsx",
        "tools/crawlers/csv/wizardTestKit.js",
        "tools/crawlers/entra-id/fixtures/users.js",
        "app/ui/src/components/__mocks__/thing.js",
    ):
        assert not ratchet.in_scope(path), path


# ── Reading a source file ────────────────────────────────────────────────────

def test_a_palette_name_in_a_comment_does_not_count():
    src = (
        "// Replaces bg-white dark:bg-gray-800 border-gray-200.\n"
        "/* and p-[3px] text-[11px] in a block comment */\n"
        "export const CARD = 'bg-surface border-border';\n"
    )
    assert ratchet.scan_source(src) == []


def test_a_trailing_comment_does_not_count_but_the_code_before_it_does():
    src = "export const CLS = 'bg-blue-600';  // was bg-indigo-600\n"
    assert ratchet.scan_source(src) == ["bg-blue-600"]


def test_a_double_slash_inside_a_string_is_not_a_comment():
    src = "export const A = 'https://x.test/docs'; export const B = 'bg-red-500';\n"
    assert ratchet.scan_source(src) == ["bg-red-500"]


def test_an_escaped_quote_keeps_the_string_together():
    src = r"""export const A = 'it\'s bg-red-500'; export const B = 'bg-blue-600';""" + "\n"
    assert ratchet.scan_source(src) == ["bg-red-500", "bg-blue-600"]


def test_a_long_run_of_escapes_does_not_blow_up_the_string_scan():
    # The string-literal pattern's two alternatives must stay disjoint (an escape
    # pair starts with a backslash, a plain character never does). When they
    # overlapped, an unterminated quote followed by many escapes had
    # exponentially many parses and this call never returned.
    src = 'const c = "' + "\\a" * 64 + "\nexport const B = 'bg-blue-600';\n"
    assert ratchet.scan_source(src) == ["bg-blue-600"]


def test_a_class_string_inside_a_template_interpolation_counts():
    # The shape that an earlier string-scan missed entirely: the classes sit in
    # string literals inside ${…}, not in the template's static parts.
    src = (
        "const cls = `mt-3 text-sm ${ok ? 'text-green-700 dark:text-green-400'"
        " : 'text-red-700 dark:text-red-400'}`;\n"
    )
    assert ratchet.scan_source(src) == [
        "text-green-700", "dark:text-green-400", "text-red-700", "dark:text-red-400",
    ]


def test_a_template_static_part_counts_once_and_only_once():
    assert ratchet.scan_source("const c = `${base} bg-gray-800`;\n") == ["bg-gray-800"]
    assert ratchet.scan_source("const c = `${'bg-gray-800'}`;\n") == ["bg-gray-800"]


def test_a_style_map_counts_every_entry():
    src = (
        "export const TIERS = {\n"
        "  high: 'bg-red-50 text-red-700',\n"
        "  low: 'bg-green-50 text-green-700',\n"
        "};\n"
    )
    assert len(ratchet.scan_source(src)) == 4


def test_arbitrary_values_and_palette_classes_are_counted_together():
    src = "const C = 'bg-gray-800 text-[11px] p-[3px] w-[320px]';\n"
    assert ratchet.scan_source(src) == ["bg-gray-800", "text-[11px]", "p-[3px]"]


def test_a_clean_file_scores_zero():
    src = "export const CARD = 'bg-surface border border-border rounded-lg p-3 text-sm';\n"
    assert ratchet.scan_source(src) == []


# ── The real tree ────────────────────────────────────────────────────────────

def test_the_scan_actually_reaches_both_trees():
    """Without this, an in_scope/glob regression would silently measure nothing
    and every later assertion — including the gate itself — would pass vacuously."""
    paths = ratchet.tracked_source()
    assert sum(1 for p in paths if p.startswith("app/ui/src/")) > 100
    assert sum(1 for p in paths if p.startswith("tools/crawlers/")) > 10


# ── The hex-colour matcher (#1905) ───────────────────────────────────────────

def test_a_hex_colour_literal_in_a_value_is_counted():
    src = "const C = { color: '#fff', bg: '#65a30d' };\nexport const S = \"#1A2E05\";\n"
    assert ratchet.scan_hex_source(src) == ["#fff", "#65a30d", "#1A2E05"]


def test_all_four_hex_lengths_count_and_nothing_else_does():
    assert ratchet.find_hex_colours("'#abc' '#abcd' '#aabbcc' '#aabbccdd'") == [
        "#abc", "#abcd", "#aabbcc", "#aabbccdd"]
    # Too short, too long, not hex at all, and an issue reference.
    assert ratchet.find_hex_colours("#ab #aabbc #aabbccd #xyzxyz") == []


def test_an_issue_reference_in_a_comment_is_not_a_colour():
    # Both halves matter: a `#1905` would match `#rgba` if comments counted, and
    # every migrated file now carries one.
    src = "// Tokens live in index.css (#1905) — see #1893\nexport const A = 'bg-surface';\n"
    assert ratchet.scan_hex_source(src) == []


def test_an_issue_reference_inside_a_string_still_does_not_look_like_a_colour():
    # `#1202` is four hex-ish digits, but the next character is a digit too, so
    # the length guard rejects it; `#1202` alone would be a #rgba colour.
    assert ratchet.find_hex_colours("'see #12021 for why'") == []
    assert ratchet.find_hex_colours("'#1202'") == ["#1202"]


def test_a_tokenised_component_scores_zero():
    src = "stroke={tokens['--viz-brain-edge']} fill={tokens[C.nodeDim]}\n"
    assert ratchet.scan_hex_source(src) == []


def test_the_hex_scope_is_all_of_app_ui_src_the_palette_reader_included():
    assert ratchet.hex_in_scope("app/ui/src/components/EntityGraph.jsx")
    # The reader parses index.css; a hex literal there would be a second copy.
    assert ratchet.hex_in_scope("app/ui/src/utils/themeTokens.js")
    # The crawler wizards are in the palette scan but hold no hex.
    assert not ratchet.hex_in_scope("tools/crawlers/entra-id/ConfigWizard.jsx")
    # Test fixtures pass hex as DATA (a tag colour fed to tagPillStyle).
    assert not ratchet.hex_in_scope("app/ui/src/utils/colors.test.js")


def test_the_hex_baseline_is_zero_so_any_literal_fails_naming_the_file():
    fails = ratchet.evaluate({"app/ui/src/components/X.jsx": 1}, {},
                             {"app/ui/src/components/X.jsx": ["#65a30d"]},
                             ratchet.HEX_NOUN, ratchet.HEX_FIX)
    assert len(fails) == 1
    assert "app/ui/src/components/X.jsx" in fails[0]
    assert "hex colour literal(s)" in fails[0]
    assert "is not in the baseline" in fails[0]
    assert "#65a30d" in fails[0]
    assert "themeTokens.js" in fails[0]


def test_the_two_measures_keep_separate_baseline_sections(tmp_path):
    path = str(tmp_path / "baseline.json")
    ratchet.write_baseline({"a.jsx": 2}, path, {"b.jsx": 1})
    assert ratchet.load_baseline(path) == {"a.jsx": 2}
    assert ratchet.load_hex_baseline(path) == {"b.jsx": 1}
    # An older baseline with no hex section reads as "nothing grandfathered".
    ratchet.write_baseline({"a.jsx": 2}, path)
    assert ratchet.load_hex_baseline(path) == {}


def test_the_committed_hex_baseline_is_empty():
    """The acceptance criterion of #1905, asserted against the committed file."""
    assert ratchet.load_hex_baseline() == {}


def test_the_hex_scan_reaches_the_real_tree_and_finds_nothing():
    found = ratchet.scan_hex()
    assert sum(1 for p in ratchet.tracked_source() if ratchet.hex_in_scope(p)) > 100
    assert found == {}, f"hex colour literals are back in: {sorted(found)}"


# ── Cross-language matcher parity (P5) ───────────────────────────────────────

def _fixture_cases():
    with open(ratchet.FIXTURE, encoding="utf-8") as f:
        cases = json.load(f)["cases"]
    assert len(cases) > 10, "the shared fixture lost its cases"
    assert any(c["palette"] for c in cases) and any(c["arbitrary"] for c in cases)
    return cases


def test_the_matchers_agree_with_the_shared_fixture():
    for case in _fixture_cases():
        got_palette = ratchet.find_raw_palette_classes(case["input"])
        got_arbitrary = ratchet.find_arbitrary_values(case["input"])
        assert got_palette == case["palette"], (
            f"tools/palette/matcher-cases.json and the Python matcher disagree on the palette "
            f"classes in \"{case['input']}\" ({case['why']}): {got_palette} != {case['palette']}")
        assert got_arbitrary == case["arbitrary"], (
            f"tools/palette/matcher-cases.json and the Python matcher disagree on the arbitrary "
            f"values in \"{case['input']}\" ({case['why']}): {got_arbitrary} != {case['arbitrary']}")


def test_every_hue_and_tier_is_matched():
    assert len(ratchet.PALETTE_HUES) == 22
    for hue in ratchet.PALETTE_HUES:
        for shade in ratchet.PALETTE_SHADES:
            assert ratchet.find_raw_palette_classes(f"bg-{hue}-{shade}") == [f"bg-{hue}-{shade}"]


def test_base_utility_strips_variants_the_important_marker_and_a_negative_sign():
    assert ratchet.base_utility("dark:hover:bg-blue-600") == "bg-blue-600"
    assert ratchet.base_utility("!bg-red-500") == "bg-red-500"
    assert ratchet.base_utility("-mt-[1px]") == "mt-[1px]"
    assert ratchet.base_utility("bg-blue-600") == "bg-blue-600"


if __name__ == "__main__":
    import pathlib
    import tempfile

    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    with tempfile.TemporaryDirectory() as tmp:
        for t in tests:
            # Stand in for pytest's tmp_path fixture so a bare `python ratchet
            # test` run covers the same set CI does.
            t(pathlib.Path(tmp)) if "tmp_path" in t.__code__.co_varnames else t()
            print(f"ok  {t.__name__}")
    print(f"\n{len(tests)} passed")
