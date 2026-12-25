"""Local, owner-operated template reconstruction. Standard library only."""

import csv
import datetime as dt
from getpass import getpass
import io
import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import xml.etree.ElementTree as ET
import zipfile

MAX_BYTES = 10 * 1024 * 1024
MAX_ROWS = 50000
HEADER = (
    "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,"
    "quantity,price,trade_id,order_id,order_execution_time"
)
CSV_ROLES = (
    "symbol isin date exchange segment series direction auction quantity price "
    "trade_id order_id timestamp"
).split()
ROLES = CSV_ROLES + ["account", "text", "amount", "integer", "date_cell"]
MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL = "http://schemas.openxmlformats.org/package/2006/relationships"
CONTENT = "http://schemas.openxmlformats.org/package/2006/content-types"


class Review(Exception):
    """Only constant, non-sensitive messages may reach the terminal."""


def require(ok, message="Unsupported structure. Review the layout locally."):
    if not ok:
        raise Review(message)


def fictional_rows():
    """A fixed scenario independent of all source data, including source row counts."""
    seed = secrets.randbelow(800000) + 100000
    day = dt.date(2032, 1, 1) + dt.timedelta(days=secrets.randbelow(200))
    for i in range(3):
        group = i // 2
        date = day + dt.timedelta(days=group)
        symbol = ("SYNALPHA", "SYNBETA")[group]
        # Lexical placeholders only, never registered instrument identifiers.
        isin = ("INE990Z01011", "INE991Z01012")[group]
        order = ("9900000000", "1900000000000")[group] + str(seed + group)
        yield dict(
            symbol=symbol,
            isin=isin,
            date=date.isoformat(),
            exchange=("NSE", "BSE")[group],
            segment="EQ",
            series=("EQ", "A")[group],
            direction="buy",
            auction="false",
            quantity=f"{i + 2}.000000",
            price=f"{100 + secrets.randbelow(800)}.{secrets.randbelow(1000000):06}",
            trade_id=str(seed + i),
            order_id=order,
            timestamp=date.isoformat() + ("T10:12:13", "T11:22:33")[group],
            account=f"DEMO{seed}",
            text=f"FICTIONAL {i + 1}",
            amount=f"{200 + secrets.randbelow(500)}.00",
            integer=str(i + 1),
            date_cell=str((date - dt.date(1899, 12, 30)).days),
        )


def csv_template(source):
    # Recognize only the reviewed, unquoted LF profile. Never transform source values.
    require(0 < len(source) <= MAX_BYTES and source.endswith(b"\n"))
    stream = io.BytesIO(source)
    require(
        stream.readline() == HEADER.encode() + b"\n",
        "Unknown CSV header. Stop for manual mapping review.",
    )
    count = 0
    for count, record in enumerate(stream, 1):
        require(count <= MAX_ROWS and len(record) <= 8193)
        require(re.fullmatch(rb"[ -!#-~]+\n", record) and record.count(b",") == 12)
        require(all(len(cell) <= 4096 for cell in record[:-1].split(b",")))
    require(count)
    target = io.StringIO()
    writer = csv.writer(target, lineterminator="\n")
    writer.writerow(HEADER.split(","))
    for r in fictional_rows():
        writer.writerow([r[k] for k in CSV_ROLES])
    return target.getvalue().encode("ascii")


def validate_map(layout):
    require(type(layout) is list and 1 <= len(layout) <= 16)
    for sheet in layout:
        require(type(sheet) is dict and set(sheet) == {"header_row", "columns"})
        require(type(sheet["header_row"]) is int and 1 <= sheet["header_row"] <= 100)
        columns = sheet["columns"]
        require(type(columns) is list and 1 <= len(columns) <= 128)
        names = set()
        for pair in columns:
            require(type(pair) is list and len(pair) == 2)
            heading, role = pair
            require(
                isinstance(heading, str)
                and re.fullmatch(r"[A-Za-z][A-Za-z0-9 _().%/₹&:+-]{0,79}", heading)
            )
            require(
                heading == heading.strip() and heading not in names and role in ROLES
            )
            names.add(heading)


def column(index):
    name = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        name = chr(65 + remainder) + name
    return name


def check_package(book):
    entries = book.infolist()
    require(0 < len(entries) <= 1000)
    require(sum(item.file_size for item in entries) <= 50 * 1024 * 1024)
    names = set()
    for item in entries:
        name = item.filename
        require(
            name not in names
            and not name.startswith("/")
            and "\\" not in name
            and ".." not in name.split("/")
            and not item.flag_bits & 1
        )
        require(item.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED))
        require(item.file_size <= 100 * max(item.compress_size, 1))
        names.add(name)


def xml_part(book, name, limit=2 * 1024 * 1024):
    # No extraction, relationship dereferencing, entity expansion or XML encoding fallback.
    require(book.getinfo(name).file_size <= limit)
    raw = book.read(name)
    text = raw.decode("utf-8-sig")
    require("<!" not in text and "\x00" not in text and text.count("<") <= 200000)
    return ET.fromstring(text)


def cell_text(cell, shared):
    require(cell.find(f"{{{MAIN}}}f") is None)
    kind = cell.get("t")
    if kind == "s":
        index = cell.findtext(f"{{{MAIN}}}v", "")
        require(re.fullmatch(r"[0-9]{1,6}", index) and int(index) < len(shared))
        container = shared[int(index)]
    else:
        require(kind == "inlineStr")
        container = cell.find(f"{{{MAIN}}}is")
    require(
        container is not None
        and len(container) == 1
        and container[0].tag == f"{{{MAIN}}}t"
    )
    return container[0].text


def verify_sheet(root, plan, shared):
    require(root.tag == f"{{{MAIN}}}worksheet")
    width = len(plan["columns"])
    header = plan["header_row"]
    for col in root.findall(f"{{{MAIN}}}cols/{{{MAIN}}}col"):
        require(col.get("hidden", "0") in ("0", "false"))
    data = root.find(f"{{{MAIN}}}sheetData")
    require(data is not None and len(data) <= MAX_ROWS + 100)
    # Merged titles above the table are discarded with the preamble.
    for merge in root.findall(f"{{{MAIN}}}mergeCells/{{{MAIN}}}mergeCell"):
        region = re.fullmatch(
            r"[A-Z]{1,3}([0-9]+):[A-Z]{1,3}([0-9]+)", merge.get("ref", "")
        )
        require(
            region and 1 <= int(region[1]) <= int(region[2]) < header,
            "Merged table cells require manual reconstruction.",
        )
    allowed = {column(j) for j in range(1, width + 1)}
    previous = 0
    matched = False
    for row in data:
        number = int(row.attrib["r"])
        require(row.tag == f"{{{MAIN}}}row" and previous < number <= MAX_ROWS + 100)
        previous = number
        if number < header:
            continue  # Preamble discarded even if it appears generic.
        if number == header:
            require(row.get("hidden", "0") in ("0", "false") and len(row) == width)
            for j, (cell, pair) in enumerate(zip(row, plan["columns"]), 1):
                require(
                    cell.tag == f"{{{MAIN}}}c"
                    and cell.get("r") == column(j) + str(header)
                )
                require(
                    cell_text(cell, shared) == pair[0],
                    "Workbook header differs from the reviewed map. Stop and review.",
                )
            matched = True
        else:
            for cell in row:
                ref = re.fullmatch(r"([A-Z]{1,3})([0-9]+)", cell.get("r", ""))
                require(ref and int(ref[2]) == number and ref[1] in allowed)
    require(matched)


def xlsx_template(source, layout):
    validate_map(layout)
    require(0 < len(source) <= MAX_BYTES and source.startswith(b"PK\x03\x04"))
    with zipfile.ZipFile(io.BytesIO(source)) as book:
        check_package(book)
        types = xml_part(book, "[Content_Types].xml")
        require(types.tag == f"{{{CONTENT}}}Types")
        require(
            any(
                t.get("PartName") == "/xl/workbook.xml"
                and t.get("ContentType") == WORKBOOK_TYPE
                for t in types
            )
        )
        workbook = xml_part(book, "xl/workbook.xml")
        require(workbook.tag == f"{{{MAIN}}}workbook")
        sheets = workbook.findall(f"{{{MAIN}}}sheets/{{{MAIN}}}sheet")
        require(1 <= len(sheets) <= 16)
        require(
            all(
                s.get("state", "visible") in ("visible", "hidden", "veryHidden")
                for s in sheets
            )
        )
        visible = [s for s in sheets if s.get("state", "visible") == "visible"]
        require(len(visible) == len(layout))
        links = xml_part(book, "xl/_rels/workbook.xml.rels")
        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = xml_part(book, "xl/sharedStrings.xml", MAX_BYTES).findall(
                f"{{{MAIN}}}si"
            )
        seen = set()
        for sheet, plan in zip(visible, layout):
            matches = [
                link for link in links if link.get("Id") == sheet.attrib[f"{{{DOC}}}id"]
            ]
            require(
                len(matches) == 1
                and matches[0].get("Type") == DOC + "/worksheet"
                and matches[0].get("TargetMode", "Internal") == "Internal"
            )
            path = matches[0].attrib["Target"]
            require(re.fullmatch(r"(?:/xl/)?worksheets/sheet[0-9]+\.xml", path))
            name = path[1:] if path.startswith("/") else "xl/" + path
            require(name not in seen)
            seen.add(name)
            verify_sheet(xml_part(book, name, MAX_BYTES), plan, shared)
    # This boundary accepts only reviewed constants. No original workbook object crosses it.
    return new_workbook(layout)


MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml."
WORKBOOK_TYPE = MIME + "sheet.main+xml"
STYLES = f"""<styleSheet xmlns="{MAIN}">
<numFmts count="2"><numFmt numFmtId="164" formatCode="0.000000"/>
<numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts>
<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>"""
NUMERIC = {
    "quantity": "1",
    "price": "1",
    "integer": "0",
    "date_cell": "2",
    "amount": "3",
}


def new_workbook(layout):
    validate_map(layout)
    target = io.BytesIO()
    add = ET.SubElement
    manifest = ET.Element("Types", xmlns=CONTENT)
    add(
        manifest,
        "Default",
        Extension="rels",
        ContentType="application/vnd.openxmlformats-package.relationships+xml",
    )
    add(manifest, "Default", Extension="xml", ContentType="application/xml")
    add(manifest, "Override", PartName="/xl/workbook.xml", ContentType=WORKBOOK_TYPE)
    add(
        manifest, "Override", PartName="/xl/styles.xml", ContentType=MIME + "styles+xml"
    )
    root_links = ET.Element("Relationships", xmlns=REL)
    add(
        root_links,
        "Relationship",
        Id="rId1",
        Type=DOC + "/officeDocument",
        Target="xl/workbook.xml",
    )
    links = ET.Element("Relationships", xmlns=REL)
    add(links, "Relationship", Id="styles", Type=DOC + "/styles", Target="styles.xml")
    workbook = ET.Element("workbook", {"xmlns": MAIN, "xmlns:r": DOC})
    sheets = add(workbook, "sheets")
    examples = list(fictional_rows())
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as out:

        def write(name, element):
            out.writestr(
                name, ET.tostring(element, encoding="utf-8", xml_declaration=True)
            )

        for n, plan in enumerate(layout, 1):
            path = f"worksheets/sheet{n}.xml"
            add(
                manifest,
                "Override",
                PartName="/xl/" + path,
                ContentType=MIME + "worksheet+xml",
            )
            add(
                links,
                "Relationship",
                Id=f"rId{n}",
                Type=DOC + "/worksheet",
                Target=path,
            )
            add(
                sheets,
                "sheet",
                {"name": f"Template {n}", "sheetId": str(n), "r:id": f"rId{n}"},
            )
            sheet = ET.Element("worksheet", xmlns=MAIN)
            data = add(sheet, "sheetData")
            for number, example in enumerate([None] + examples, plan["header_row"]):
                row = add(data, "row", r=str(number))
                for j, (label, role) in enumerate(plan["columns"], 1):
                    ref = column(j) + str(number)
                    if example and role in NUMERIC:
                        cell = add(row, "c", r=ref, t="n", s=NUMERIC[role])
                        add(cell, "v").text = example[role]
                    else:
                        cell = add(row, "c", r=ref, t="inlineStr")
                        add(add(cell, "is"), "t").text = (
                            example[role] if example else label
                        )
            write("xl/" + path, sheet)
        write("[Content_Types].xml", manifest)
        write("_rels/.rels", root_links)
        write("xl/workbook.xml", workbook)
        write("xl/_rels/workbook.xml.rels", links)
        out.writestr("xl/styles.xml", STYLES)
    return target.getvalue()


def outside_git(folder):
    resolved = folder.resolve(strict=True)
    require(
        resolved.is_dir()
        and not any((p / ".git").exists() for p in (resolved, *resolved.parents)),
        "Use a private local folder outside Git.",
    )
    return resolved


def read_local(path, limit):
    require(not path.is_symlink() and path.is_file())
    with path.open("rb") as handle:
        info = os.fstat(handle.fileno())
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= limit)
        data = handle.read(limit + 1)
        require(len(data) == info.st_size)
        return data


def unique_keys(pairs):
    require(len(dict(pairs)) == len(pairs))
    return dict(pairs)


def reconstruct(source, destination, mapping=None):
    folder = outside_git(destination)
    outside_git(source.parent)
    kind = source.suffix.lower()
    require(
        kind in (".csv", ".xlsx"), "Only reviewed CSV and XLSX layouts are supported."
    )
    if kind == ".xlsx":
        require(mapping is not None, "XLSX requires a reviewed local map.")
        outside_git(mapping.parent)
        layout = json.loads(read_local(mapping, 65536), object_pairs_hook=unique_keys)
        validate_map(layout)
        result = xlsx_template(read_local(source, MAX_BYTES), layout)
    else:
        require(mapping is None)
        result = csv_template(read_local(source, MAX_BYTES))
    output = folder / ("fictional-template" + kind)
    # Create only after all validation. No existing file or symlink may be replaced.
    fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as handle:
        handle.write(result)


def offline_guard(event, args):
    # Defense in depth. Also disconnect networking and avoid mounted/synced folders.
    if (
        event.startswith(
            ("socket.", "subprocess.", "os.exec", "os.spawn", "os.posix_spawn")
        )
        or event == "os.system"
    ):
        raise Review("External access is disabled.")


def main():
    if len(sys.argv) != 1 or not sys.stdin.isatty():
        print(
            "Run interactively without arguments. Use local, non-synced folders only."
        )
        return 2
    sys.addaudithook(offline_guard)
    try:
        print(
            "Offline template builder. Disconnect networking. Keep all files outside Git."
        )
        source = Path(getpass("Local source path (hidden, no quotes): ")).expanduser()
        require(source.suffix.lower() in (".csv", ".xlsx"))
        mapping = None
        if source.suffix.lower() == ".xlsx":
            print(
                "Review visible sheet names, header rows and every generic label in your map."
            )
            mapping = Path(getpass("Reviewed JSON map path (hidden): ")).expanduser()
            require(
                input("Type REVIEWED to approve these headings and sheet order: ")
                == "REVIEWED"
            )
        destination = getpass("Existing private output folder (hidden): ")
        require(destination)
        reconstruct(source, Path(destination).expanduser(), mapping)
        print(
            "Created a fictional template. Review all content and metadata offline before sharing."
        )
        return 0
    except Review as error:
        print(error)
    except FileExistsError:
        print("Output already exists. Choose another empty folder.")
    except (Exception, KeyboardInterrupt):
        print(
            "Stopped. Check local paths, limits and layout. Do not share incomplete output."
        )
    return 1


if __name__ == "__main__":
    sys.exit(main())
