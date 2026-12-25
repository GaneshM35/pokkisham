"""Fictional data only. No original files or user folders are searched."""

import contextlib
import csv
import io
import json
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
import zipfile

import sanitize as s

MAP = json.loads(Path(__file__).with_name("example-map.json").read_text())
PRIVATE = "EXAMPLE_PRIVATE_987654"
CSV = (
    s.HEADER + "\n" + PRIVATE + ",INE222Z01231,2018-01-01,NSE,EQ,EQ,buy,false,"
    "81.000000,8765.123456,432123456,1111222233334444,2018-01-01T09:00:00\n"
).encode()


def fake_package(change=None):
    # Independently authored minimal XLSX input with shared strings, formulas,
    # hidden content and foreign parts. No embedded code or real links.
    sheets = f"""<workbook xmlns="{s.MAIN}" xmlns:r="{s.DOC}"><sheets>
    <sheet name="{PRIVATE}" sheetId="1" r:id="a"/>
    <sheet name="Secret" state="veryHidden" sheetId="2" r:id="b"/>
    </sheets></workbook>"""
    links = f"""<Relationships xmlns="{s.REL}">
    <Relationship Id="a" Type="{s.DOC}/worksheet" Target="worksheets/sheet1.xml"/>
    <Relationship Id="b" Type="{s.DOC}/worksheet" Target="worksheets/sheet2.xml"/>
    <Relationship Id="other" TargetMode="External" Target="https://example.invalid/{PRIVATE}"/>
    </Relationships>"""
    fields = [
        "Sample account",
        "Example date",
        "Order reference",
        "Execution reference",
        "Example price",
    ]
    shared = "".join(f"<si><t>{x}</t></si>" for x in fields + [PRIVATE])
    header = "".join(
        f'<c r="{letter}3" t="s"><v>{i}</v></c>' for i, letter in enumerate("ABCDE")
    )
    sheet = f"""<worksheet xmlns="{s.MAIN}"><sheetData>
    <row r="1"><c r="A1" t="s"><v>5</v></c></row>
    <row r="3">{header}</row>
    <row r="4"><c r="A4" t="inlineStr"><is><t>{PRIVATE}</t></is></c>
    <c r="E4"><f>1+2</f><v>8765.123456</v></c></row>
    <row r="5" hidden="1"><c r="B5" t="s"><v>5</v></c></row>
    </sheetData></worksheet>"""
    parts = {
        "[Content_Types].xml": f'<Types xmlns="{s.CONTENT}"><Override PartName="/xl/workbook.xml" ContentType="{s.WORKBOOK_TYPE}"/></Types>',
        "xl/workbook.xml": sheets,
        "xl/_rels/workbook.xml.rels": links,
        "xl/worksheets/sheet1.xml": sheet,
        "xl/worksheets/sheet2.xml": sheet,
        "xl/sharedStrings.xml": f'<sst xmlns="{s.MAIN}">{shared}</sst>',
        "xl/vbaProject.bin": PRIVATE,
        "xl/comments1.xml": PRIVATE,
        "xl/embeddings/item.bin": PRIVATE,
        "xl/externalLinks/externalLink1.xml": PRIVATE,
        "docProps/core.xml": PRIVATE,
    }
    if change:
        change(parts)
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as book:
        book.comment = PRIVATE.encode()
        for name, content in parts.items():
            book.writestr(name, content)
    return output.getvalue()


class Tests(unittest.TestCase):
    def test_csv_relationships_and_no_values_copied(self):
        result = s.csv_template(CSV)
        self.assertNotIn(PRIVATE.encode(), result)
        self.assertIn(PRIVATE.encode(), CSV)
        for token in (b"8765.123456", b"2018-01-01", b"1111222233334444", b"81.000000"):
            self.assertNotIn(token, result)
        self.assertTrue(result.startswith((s.HEADER + "\n").encode()))
        a, b, c = list(csv.DictReader(io.StringIO(result.decode())))
        self.assertEqual(a["order_id"], b["order_id"])
        self.assertNotEqual(a["trade_id"], b["trade_id"])
        self.assertNotEqual(b["order_id"], c["order_id"])
        self.assertEqual(len(c["order_id"]), 19)
        for r in (a, b, c):
            self.assertRegex(r["price"], r"^\d+\.\d{6}$")
            self.assertRegex(r["quantity"], r"^\d+\.000000$")
            self.assertEqual(r["trade_date"], r["order_execution_time"][:10])

    def test_csv_rejects_drift_and_bad_records(self):
        for bad in [
            CSV.replace(b"isin", b"customer"),
            CSV + b"\n",
            CSV[:-1],
            CSV + b"bad\n",
            CSV.replace(b"symbol", b'"symbol"'),
            CSV.replace(b"buy", b"\x00"),
            b"%PDF-1",
        ]:
            with self.assertRaises(s.Review):
                s.csv_template(bad)

    def test_reconstructed_package_allowlist(self):
        original = fake_package()
        output = s.xlsx_template(original, MAP)
        with zipfile.ZipFile(io.BytesIO(output)) as book:
            self.assertFalse(book.comment)
            self.assertEqual(
                set(book.namelist()),
                {
                    "[Content_Types].xml",
                    "_rels/.rels",
                    "xl/workbook.xml",
                    "xl/styles.xml",
                    "xl/_rels/workbook.xml.rels",
                    "xl/worksheets/sheet1.xml",
                },
            )
            for path in book.namelist():
                text = book.read(path)
                ET.fromstring(text)
                for forbidden in (
                    PRIVATE.encode(),
                    b"8765.123456",
                    b"1+2",
                    b"<f>",
                    b"External",
                    b"hidden",
                    b"example.invalid",
                ):
                    self.assertNotIn(forbidden, text)
            self.assertIn(b"Template 1", book.read("xl/workbook.xml"))
            root = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
            header, a, b, c = root.find(f"{{{s.MAIN}}}sheetData")
            self.assertEqual(header.get("r"), "3")
            self.assertEqual(
                [cell[0][0].text for cell in header], [p[0] for p in MAP[0]["columns"]]
            )
            self.assertEqual(a[2][0][0].text, b[2][0][0].text)
            self.assertNotEqual(a[3][0][0].text, b[3][0][0].text)
            self.assertEqual(len(c[2][0][0].text), 19)
            self.assertEqual(a[1].get("s"), "2")
            self.assertEqual(a[4].get("s"), "1")
        # Output can be opened again using the inline-string path.
        s.xlsx_template(output, MAP)

    def test_review_required(self):
        for headings in [
            [],
            [["Unknown", "text"]],
            [["=FORMULA", "integer"]],
            [["Safe", "auto"]],
            [["Name", "text"], ["Name", "text"]],
        ]:
            with self.assertRaises(s.Review):
                s.xlsx_template(
                    fake_package(), [{"header_row": 3, "columns": headings}]
                )
        with self.assertRaises(s.Review):
            s.xlsx_template(fake_package(), MAP + MAP)
        with self.assertRaises(s.Review):
            s.xlsx_template(fake_package(), None)

    def test_untrusted_structures(self):
        sheet = "xl/worksheets/sheet1.xml"
        for change in [
            lambda p: p.update({"../file": PRIVATE}),
            lambda p: p.update(
                {
                    "xl/_rels/workbook.xml.rels": p[
                        "xl/_rels/workbook.xml.rels"
                    ].replace('Id="a"', 'Id="a" TargetMode="External"')
                }
            ),
            lambda p: p.update(
                {sheet: p[sheet].replace('<row r="3">', '<row hidden="1" r="3">')}
            ),
            lambda p: p.update(
                {sheet: p[sheet].replace("<v>0</v>", "<f>1</f><v>0</v>")}
            ),
            lambda p: p.update({sheet: p[sheet].replace('r="E4"', 'r="F4"')}),
            lambda p: p.update({sheet: "<!DOCTYPE worksheet>" + p[sheet]}),
            lambda p: p.update({"xl/irrelevant": "x" * 500000}),
        ]:
            with self.assertRaises(s.Review):
                s.xlsx_template(fake_package(change), MAP)

    def test_only_explicit_files_and_non_overwrite(self):
        # Deliberately leave fictional test output in a private OS temporary folder.
        folder = Path(tempfile.mkdtemp(prefix="fictional-sanitizer-", dir="/tmp"))
        fake_repo = folder / "simulated-worktree"
        (fake_repo / ".git").mkdir(parents=True)
        mapping = folder / "map.json"
        mapping.write_text(json.dumps(MAP))
        for suffix, original, plan in [
            ("csv", CSV, None),
            ("xlsx", fake_package(), mapping),
        ]:
            source = folder / ("original." + suffix)
            source.write_bytes(original)
            before = source.stat().st_mtime_ns
            output = folder / ("fictional-template." + suffix)
            s.reconstruct(source, folder, plan)
            rebuilt = output.read_bytes()
            self.assertEqual(stat.S_IMODE(output.stat().st_mode), 0o600)
            with self.assertRaises(FileExistsError):
                s.reconstruct(source, folder, plan)
            self.assertEqual(output.read_bytes(), rebuilt)
            self.assertEqual(source.read_bytes(), original)
            self.assertEqual(source.stat().st_mtime_ns, before)
            with self.assertRaises(s.Review):
                s.reconstruct(source, fake_repo, plan)
        for ext in ("pdf", "xml", "xls", "xlsm", "bin"):
            with self.assertRaises(s.Review):
                s.reconstruct(folder / ("fake." + ext), folder)
        self.assertEqual(len(list(folder.iterdir())), 6)
        self.assertEqual(list(fake_repo.iterdir()), [fake_repo / ".git"])

    def test_wizard_selection_confirmation_and_replay(self):
        def change(parts):
            key = "xl/workbook.xml"
            parts[key] = parts[key].replace(
                "</sheets>", '<sheet name="Other" sheetId="3" r:id="c"/></sheets>'
            )
            key = "xl/_rels/workbook.xml.rels"
            parts[key] = parts[key].replace(
                "</Relationships>",
                f'<Relationship Id="c" Type="{s.DOC}/worksheet" Target="worksheets/sheet3.xml"/></Relationships>',
            )
            parts["xl/worksheets/sheet3.xml"] = parts["xl/worksheets/sheet1.xml"]
            parts["xl/worksheets/sheet1.xml"] = "unselected"
            key = "xl/sharedStrings.xml"
            parts[key] = (
                parts[key]
                .replace("Sample account", PRIVATE)
                .replace("Example price", "Other&#10;Label")
            )

        original = fake_package(change)
        folder = Path(tempfile.mkdtemp(dir="/tmp"))
        source = folder / "source.xlsx"
        source.write_bytes(original)
        answers = iter(["2", "3", "", "date", "KEEP", "y", "KEEP", "y", "", "REVIEWED"])
        log = io.StringIO()
        with contextlib.redirect_stdout(log):
            s.reconstruct(source, folder, ask=lambda _: next(answers))
        self.assertIn("2 'Other'", log.getvalue())
        self.assertIn("Suggested role: order_id", log.getvalue())
        self.assertIn("Other\\nLabel", log.getvalue())
        self.assertNotIn("Secret", log.getvalue())
        self.assertEqual(original, source.read_bytes())
        mapping = folder / "reviewed-map.json"
        self.assertEqual(stat.S_IMODE(mapping.stat().st_mode), 0o600)
        self.assertNotIn(PRIVATE, mapping.read_text())
        plan = json.loads(mapping.read_text())
        self.assertEqual(
            plan["sheets"],
            [
                {
                    "sheet": 2,
                    "width": 5,
                    "header_row": 3,
                    "positions": [2, 3],
                    "columns": [
                        ["Example date", "date"],
                        ["Order reference", "order_id"],
                    ],
                }
            ],
        )
        replay = folder / "again"
        replay.mkdir()
        s.reconstruct(source, replay, mapping)
        for where in (folder, replay):
            with zipfile.ZipFile(where / "fictional-template.xlsx") as book:
                content = b"".join(book.read(name) for name in book.namelist())
                self.assertIn(b"Order reference", content)
                for marker in (
                    PRIVATE.encode(),
                    b"Execution reference",
                    b"Other",
                    b"Secret",
                    b"Template 2",
                ):
                    self.assertNotIn(marker, content)
        for key, value in [
            ("positions", [0, 3]),
            ("positions", [3, 2]),
            ("positions", [2, 2]),
            ("positions", [2, 4]),
            ("sheet", True),
            ("width", 4),
        ]:
            altered = json.loads(mapping.read_text())
            altered["sheets"][0][key] = value
            with self.assertRaises(s.Review):
                s.xlsx_template(original, altered)

    def test_wizard_cancel_and_collisions(self):
        folder = Path(tempfile.mkdtemp(dir="/tmp"))
        source = folder / "source.xlsx"
        source.write_bytes(fake_package())
        for responses in [
            [""],
            ["2"],
            ["1", "101"],
            ["1", "3", "", "", "", "", ""],
            ["1", "3", "y", "KEEP", "", "", "", "", "no"],
        ]:
            with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(s.Review):
                s.reconstruct(source, folder, ask=lambda _: responses.pop(0))
            self.assertEqual(list(folder.iterdir()), [source])
        for name in ("reviewed-map.json", "fictional-template.xlsx"):
            dest = folder / name.replace(".", "_")
            dest.mkdir()
            (dest / name).write_bytes(b"existing")
            with self.assertRaises(FileExistsError):
                s.reconstruct(source, dest, ask=lambda _: self.fail())
            self.assertEqual(list(dest.iterdir()), [dest / name])
            self.assertEqual((dest / name).read_bytes(), b"existing")

    def test_wizard_terminal(self):
        folder = Path(tempfile.mkdtemp(dir="/tmp"))
        source = folder / "source.xlsx"
        source.write_bytes(fake_package())
        for tty in (False, True):
            log = io.StringIO()
            with (
                patch.object(s.sys, "argv", ["sanitize.py"]),
                patch.object(s.sys.stdin, "isatty", return_value=True),
                patch.object(s.sys.stderr, "isatty", return_value=True),
                patch.object(log, "isatty", return_value=tty),
                patch.object(s.sys, "addaudithook"),
                patch.object(s, "getpass", side_effect=[str(source), str(folder)]),
                patch(
                    "builtins.input",
                    side_effect=["", "1", "3", "y", "KEEP", "", "", "", "", "REVIEWED"],
                ),
                contextlib.redirect_stdout(log),
            ):
                self.assertEqual(s.main(), 0 if tty else 1)
            if tty:
                self.assertIn("Privacy checklist", log.getvalue())
            else:
                self.assertNotIn(PRIVATE, log.getvalue())
                self.assertEqual(list(folder.iterdir()), [source])

    def test_errors_are_redacted(self):
        log = io.StringIO()
        with (
            patch.object(s.sys, "argv", ["sanitize.py"]),
            patch.object(s.sys.stdin, "isatty", return_value=True),
            patch.object(s.sys, "addaudithook"),
            patch.object(s, "getpass", side_effect=[PRIVATE + ".csv", PRIVATE]),
            patch.object(s, "reconstruct", side_effect=ValueError(PRIVATE)),
            contextlib.redirect_stdout(log),
        ):
            self.assertEqual(s.main(), 1)
        self.assertNotIn(PRIVATE, log.getvalue())

    def test_offline_policy(self):
        for event in (
            "socket.connect",
            "socket.getaddrinfo",
            "subprocess.Popen",
            "os.system",
        ):
            with self.assertRaises(s.Review):
                s.offline_guard(event, ())


if __name__ == "__main__":
    unittest.main()
