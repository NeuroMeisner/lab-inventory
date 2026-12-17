"""Извлечение текста из документов для полнотекстового поиска.

PDF — pypdf; DOCX/XLSX — стандартный zipfile (без внешних зависимостей);
MD/TXT — прямое чтение. DJVU и изображения текста не дают.
"""
import html
import re
import zipfile
from pathlib import Path

MAX_CHARS = 400_000
MAX_PAGES = 400

HEADLINE_OPTS = (
    "StartSel=⟦,StopSel=⟧,MaxWords=26,MinWords=12,"
    "MaxFragments=2,FragmentDelimiter= … ,HighlightAll=false"
)

_TERM_CLEAN = re.compile(r"[^\w\s]", re.UNICODE)
_TAG_CLEAN = re.compile(r"<[^>]+>")


def extract_text(path: Path, mime: str) -> str | None:
    """Никогда не бросает: неудачное извлечение не должно ломать загрузку."""
    try:
        if mime == "application/pdf":
            return _from_pdf(path)
        if mime.endswith("wordprocessingml.document"):
            return _from_docx(path)
        if mime.endswith("spreadsheetml.sheet"):
            return _from_xlsx(path)
        if mime.startswith("text/"):
            return path.read_text(encoding="utf-8", errors="replace")[:MAX_CHARS]
        return None
    except Exception:
        return None


def _from_pdf(path: Path) -> str | None:
    from pypdf import PdfReader

    reader = PdfReader(str(path))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception:
            return None

    parts: list[str] = []
    total = 0
    for index, page in enumerate(reader.pages):
        if index >= MAX_PAGES or total >= MAX_CHARS:
            break
        chunk = page.extract_text() or ""
        parts.append(chunk)
        total += len(chunk)
    text = "\n".join(parts).strip()
    return text[:MAX_CHARS] or None


def _from_docx(path: Path) -> str | None:
    with zipfile.ZipFile(path) as archive:
        xml = archive.read("word/document.xml").decode("utf-8", "replace")
    xml = xml.replace("</w:p>", "\n").replace("</w:tr>", "\n")
    text = html.unescape(_TAG_CLEAN.sub("", xml))
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text[:MAX_CHARS] or None


def _from_xlsx(path: Path) -> str | None:
    chunks: list[str] = []
    with zipfile.ZipFile(path) as archive:
        if "xl/sharedStrings.xml" in archive.namelist():
            xml = archive.read("xl/sharedStrings.xml").decode("utf-8", "replace")
            chunks.extend(re.findall(r"<t[^>]*>(.*?)</t>", xml, flags=re.S))
    text = html.unescape(" ".join(chunks))
    text = re.sub(r"\s+", " ", text).strip()
    return text[:MAX_CHARS] or None


def prefix_tsquery(raw: str) -> str | None:
    """'ацет про' -> 'ацет:* & про:*' — поиск по началу слова, безопасная сборка."""
    cleaned = _TERM_CLEAN.sub(" ", raw or "")
    terms = [t for t in cleaned.split() if t][:8]
    if not terms:
        return None
    return " & ".join(f"{t}:*" for t in terms)