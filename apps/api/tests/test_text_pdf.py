"""The mission report's PDF writer."""

import re

from utils.text_pdf import LINES_PER_PAGE, text_pdf


def test_every_object_is_where_the_cross_reference_table_says():
    pdf = text_pdf("Report", [f"line {n}" for n in range(LINES_PER_PAGE + 5)])
    assert pdf.startswith(b"%PDF-1.4") and pdf.endswith(b"%%EOF\n")
    start = int(re.search(rb"startxref\n(\d+)", pdf)[1])
    assert pdf[start:].startswith(b"xref")
    offsets = [int(o) for o in re.findall(rb"(\d{10}) 00000 n", pdf)]
    for number, offset in enumerate(offsets, start=1):
        assert pdf[offset:].startswith(b"%d 0 obj" % number)
    assert b"/Count 2" in pdf
    for match in re.finditer(rb"/Length (\d+)>>\nstream\n", pdf):
        assert pdf[match.end() + int(match[1]) :].startswith(b"\nendstream")


def test_special_characters_and_long_lines():
    pdf = text_pdf("Report", ["Prompt: a (small) drone \\ 5\N{DEGREE SIGN}", "word " * 60])
    assert b"a \\(small\\) drone \\\\ 5\xb0" in pdf
    assert max(len(line) for line in pdf.splitlines()) < 130


def test_arabic_text_is_named_as_missing_instead_of_question_marks():
    pdf = text_pdf(
        "Report", ["Prompt: \u0637\u0627\u0626\u0631\u0629 \u0631\u0628\u0627\u0639\u064a\u0629"]
    )
    assert b"Prompt: \\(text in a script" in pdf and b"???" not in pdf
