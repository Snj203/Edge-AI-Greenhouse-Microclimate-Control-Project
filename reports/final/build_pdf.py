"""
Build report.pdf from report.md: Markdown -> HTML (with print CSS) -> PDF by headless Chrome or Edge.

    pip install markdown          # only needed for this script
    python reports/final/build_pdf.py
"""

import re
import shutil
import subprocess
import sys
from pathlib import Path

import markdown

HERE = Path(__file__).resolve().parent
BROWSERS = [r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", "chrome", "msedge", "chromium"]

CSS = """
@page { size: A4; margin: 16mm 15mm 16mm 15mm; }
body { font-family: "Segoe UI", system-ui, sans-serif; font-size: 10pt; line-height: 1.45; color: #191919; }
h1 { font-size: 21pt; margin: 0 0 4pt 0; }
h2 { font-size: 14.5pt; margin: 18pt 0 6pt 0; border-bottom: 1px solid #c2c2c2; padding-bottom: 2pt;
     page-break-after: avoid; }
h3 { font-size: 11.5pt; margin: 12pt 0 4pt 0; page-break-after: avoid; }
p, li { margin: 3pt 0; }
ul, ol { padding-left: 18pt; margin: 3pt 0; }
table { border-collapse: collapse; margin: 6pt 0 8pt 0; font-size: 8.8pt; page-break-inside: avoid; }
th, td { border: 1px solid #d0d0d0; padding: 2.5pt 5pt; vertical-align: top; }
th { background: #f3f6f9; text-align: left; }
code { font-family: Consolas, "Cascadia Mono", monospace; font-size: 8.6pt; background: #f5f5f5; padding: 0 2pt; }
pre { background: #f7f7f7; border: 1px solid #e4e4e4; padding: 5pt 7pt; font-size: 8pt; line-height: 1.3;
      white-space: pre-wrap; page-break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 8pt; }
img { display: block; margin: 8pt auto 2pt auto; max-width: 100%; page-break-inside: avoid; }
p:has(> img) { page-break-inside: avoid; }
em { color: #444; }
hr { border: none; border-top: 1px solid #c2c2c2; margin: 8pt 0; }
a { color: #1b64be; text-decoration: none; }
"""


def browser() -> str:
    for b in BROWSERS:
        if Path(b).exists() or shutil.which(b):
            return b
    raise SystemExit("Chrome or Edge not found")


# Python-Markdown needs a blank line before a list and 4-space indents for nested lists; report.md is written
# in the common (GitHub) style with 2-space indents. Outside code blocks: indents doubled, blank lines added.
def normalise(md: str) -> str:
    out, fenced, prev = [], False, ""
    for line in md.splitlines():
        if line.lstrip().startswith("```"):
            fenced = not fenced
            out.append(line)
            prev = line
            continue
        if fenced:
            out.append(line)
            continue
        stripped = line.lstrip(" ")
        indent = len(line) - len(stripped)
        line = " " * (2 * indent) + stripped
        is_item = bool(re.match(r"([-*]|\d+\.) ", stripped))
        prev_item = bool(re.match(r"\s*([-*]|\d+\.) ", prev)) or (prev.startswith(" ") and prev.strip())
        if is_item and prev.strip() and not prev_item and not prev.lstrip().startswith("|"):
            out.append("")
        out.append(line)
        prev = line
    return "\n".join(out)


def main():
    md = normalise((HERE / "report.md").read_text(encoding="utf-8"))
    body = markdown.markdown(md, extensions=["tables", "fenced_code", "sane_lists"])
    html = f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>Edge-AI Greenhouse - final report</title>" \
           f"<style>{CSS}</style></head><body>{body}</body></html>"
    html_path = HERE / "report.html"
    html_path.write_text(html, encoding="utf-8")
    pdf = HERE / "report.pdf"
    subprocess.run([browser(), "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={pdf}", html_path.as_uri()], check=True, capture_output=True)
    print(f"saved {pdf} ({pdf.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    sys.exit(main())
