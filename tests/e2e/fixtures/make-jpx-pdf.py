# Générateur de `jpx-cover.pdf` : `python3 tests/e2e/fixtures/make-jpx-pdf.py` (Pillow avec JPEG 2000).
# Patron inventé d'une page : quelques rangs de texte et une image JPXDecode à dominante rouge.
import io
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 600, 500
img = Image.new("RGB", (W, H), (200, 30, 40))
draw = ImageDraw.Draw(img)
draw.ellipse((180, 130, 420, 370), fill=(30, 60, 160))
for x in range(0, W, 60):
    draw.line((x, 0, x + 40, 90), fill=(240, 200, 40), width=8)
buf = io.BytesIO()
img.save(buf, "JPEG2000")
jpx = buf.getvalue()


def text(x, y, size, s):
    s = s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    return f"BT /F1 {size} Tf {x} {y} Td ({s}) Tj ET"


content = "\n".join([
    text(60, 790, 22, "Lantern Test Pullover"),
    text(60, 760, 10, "Sizes: S (M) L"),
    text(60, 735, 14, "Back panel"),
    text(60, 715, 10, "Row 1: Cast on 40 (44) 48 sts with 4 mm needles and knit to the end of the row."),
    text(60, 699, 10, "Row 2: Purl all stitches to the end of the row, then turn the work."),
    text(60, 683, 10, "Row 3: Knit all stitches. Repeat rows 2 and 3 until the work measures 40 cm."),
    "q 475 0 0 396 60 240 cm /Im1 Do Q",
]).encode("latin-1")

objs = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
    b"/Resources << /Font << /F1 5 0 R >> /XObject << /Im1 6 0 R >> >> >>",
    b"<< /Length %d >>\nstream\n%s\nendstream" % (len(content), content),
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 "
    b"/Filter /JPXDecode /Length %d >>\nstream\n%s\nendstream" % (W, H, len(jpx), jpx),
]
out = bytearray(b"%PDF-1.5\n")
offsets = []
for n, body in enumerate(objs, 1):
    offsets.append(len(out))
    out += b"%d 0 obj\n%s\nendobj\n" % (n, body)
xref = len(out)
out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
target = Path(__file__).with_name("jpx-cover.pdf")
target.write_bytes(out)
print(target, len(out))
