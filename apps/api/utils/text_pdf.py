"""A plain-text PDF, written with the standard library.

The mission report is a title and a list of lines. A PDF library for that also
installed an image library, and with it that library's security advisories.
"""

from __future__ import annotations

import textwrap

LINES_PER_PAGE = 42
MAX_CHARS = 95


def _readable(text: str) -> str:
    """The text, or a note when it is in a script the standard PDF fonts lack."""
    letters = [c for c in text if c.isalpha()]
    unknown = [c for c in letters if not c.encode("cp1252", errors="ignore")]
    if len(unknown) * 2 <= len(letters):
        return text
    label = text.split(":", 1)[0]
    note = "(text in a script this PDF cannot show; see the project page)"
    return f"{label}: {note}" if ":" in text and label.isascii() else note


def _show(text: str) -> bytes:
    encoded = text.encode("cp1252", errors="replace")
    return encoded.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def text_pdf(title: str, lines: list[str]) -> bytes:
    """Render ``title`` and ``lines`` on A4 pages, wrapping long lines."""
    wrapped = [part for line in lines for part in textwrap.wrap(_readable(line), MAX_CHARS) or [""]]
    pages = [wrapped[i : i + LINES_PER_PAGE] for i in range(0, len(wrapped), LINES_PER_PAGE)]
    pages = pages or [[]]

    # 1 catalog, 2 page tree, 3 and 4 fonts, then a page and its content for each.
    kids = " ".join(f"{5 + 2 * n} 0 R" for n in range(len(pages)))
    font = "<</Type/Font/Subtype/Type1/BaseFont/{}/Encoding/WinAnsiEncoding>>"
    objects = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        f"<</Type/Pages/Kids[{kids}]/Count {len(pages)}>>".encode(),
        font.format("Helvetica-Bold").encode(),
        font.format("Helvetica").encode(),
    ]
    for number, page in enumerate(pages):
        text = [b"BT 18 TL 50 800 Td"]
        if number == 0:
            text.append(b"/F1 14 Tf (" + _show(title) + b") Tj")
        text.append(b"/F2 10 Tf")
        text.extend(b"T* (" + _show(line) + b") Tj" for line in page)
        text.append(b"ET")
        content = b"\n".join(text)
        objects.append(
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]"
            b"/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>"
            b"/Contents " + str(6 + 2 * number).encode() + b" 0 R>>"
        )
        objects.append(
            b"<</Length " + str(len(content)).encode() + b">>\nstream\n" + content + b"\nendstream"
        )

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += str(number).encode() + b" 0 obj\n" + body + b"\nendobj\n"
    start = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    pdf += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    pdf += f"trailer\n<</Size {len(objects) + 1}/Root 1 0 R>>\nstartxref\n{start}\n%%EOF\n".encode()
    return bytes(pdf)
